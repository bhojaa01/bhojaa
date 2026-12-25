const { test } = require("node:test");
const assert = require("node:assert/strict");
const config = require("../config");

config.vapidPublic = "test-public-key";
config.vapidPrivate = "test-private-key";

const app = require("../app");
const db = require("../db");
const { Token, Admin, Broadcast, PushSub } = require("../models");
const push = require("../services/push.service");
const broadcasts = require("../services/broadcast.service");

const sent = [];
push.setSender(async (sub, payload) => {
  if (sub.endpoint.endsWith("/dead")) throw Object.assign(new Error("gone"), { statusCode: 410 });
  sent.push({ endpoint: sub.endpoint, payload });
});

function call(method, url, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const raw = body ? JSON.stringify(body) : "";
    const req = {
      method,
      url,
      headers: {
        ...(token ? { authorization: "Bearer " + token } : {}),
        ...(body ? { "content-type": "application/json" } : {})
      },
      on(ev, fn) {
        if (ev === "data" && raw) queueMicrotask(() => fn(raw));
        if (ev === "end") queueMicrotask(fn);
        return req;
      }
    };
    const res = {
      statusCode: 200,
      setHeader() {},
      writeHead(code) { this.statusCode = code; },
      end(s) {
        let data = {};
        try { data = s ? JSON.parse(s) : {}; } catch { data = { raw: s }; }
        resolve({ status: this.statusCode, data });
      }
    };
    Promise.resolve(app(req, res)).catch(reject);
  });
}

async function userAs(phone, role, name) {
  await call("POST", "/api/otp", { body: { phone } });
  const out = await call("POST", "/api/login", { body: { phone, otp: config.otp } });
  const me = await call("POST", "/api/me", { token: out.data.token, body: { role, name } });
  return me.data.token || out.data.token;
}

function adminAs(username, role, perms) {
  const row = Admin.create({ username, password: "secret1", role, perms });
  const token = Token.createAdmin(row);
  Admin.setToken(row, token);
  return token;
}

const endpoint = (name) => "https://fcm.googleapis.com/fcm/send/" + name;
const subscribe = (name, token) => call("POST", "/api/push/subscribe", { token, body: { subscription: { endpoint: endpoint(name), keys: { p256dh: "p", auth: "a" } } } });
const idOf = (token) => Token.claims(token).sub;
const seenDaysAgo = (token, days) => db.users.updateById(idOf(token), { lastSeenAt: new Date(Date.now() - days * 86400000) });
const bell = async (token) => (await call("GET", "/api/notifications", { token })).data;
const names = () => sent.map((s) => s.endpoint.split("/").pop()).sort();
const message = { title: "Food near you", body: "Neighbors shared fresh meals today. Take a look.", link: "nearby" };

let boss, active, away, longAway;

test("set up: three users and four phones", async () => {
  boss = adminAs("msgboss", "super");
  active = await userAs("9666000001", "seeker", "Active");
  away = await userAs("9666000002", "giver", "Away");
  longAway = await userAs("9666000003", "seeker", "Long away");
  seenDaysAgo(away, 10);
  seenDaysAgo(longAway, 40);
  await subscribe("active-phone", active);
  await subscribe("away-phone", away);
  await subscribe("guest-phone");
  await subscribe("dead");
});

test("only admins with access can see or send messages", async () => {
  assert.equal((await call("GET", "/api/admin/messages")).status, 401);
  assert.equal((await call("GET", "/api/admin/messages", { token: active })).status, 401);
  const none = adminAs("msgnone", "staff", {});
  const reader = adminAs("msgreader", "staff", { messages: "read" });
  assert.equal((await call("GET", "/api/admin/messages", { token: none })).status, 403);
  assert.equal((await call("GET", "/api/admin/messages", { token: reader })).status, 200);
  assert.equal((await call("POST", "/api/admin/messages", { token: reader, body: { ...message, audience: "all" } })).status, 403);
  assert.equal(Broadcast.all().length, 0);
});

test("the group sizes count people and phones", async () => {
  const s = (await call("GET", "/api/admin/messages", { token: boss })).data.stats;
  assert.deepEqual([s.users, s.active7, s.phones, s.guestPhones, s.usersWithPhones], [3, 1, 4, 2, 2]);
  assert.deepEqual(s.groups, {
    all: { people: 3, phones: 4 },
    guests: { people: 0, phones: 2 },
    inactive7: { people: 2, phones: 1 },
    inactive14: { people: 1, phones: 0 },
    inactive30: { people: 1, phones: 0 }
  });
});

test("a message needs a group, a title and some text", async () => {
  const bad = (body) => call("POST", "/api/admin/messages", { token: boss, body });
  assert.equal((await bad({ ...message })).status, 400);
  assert.equal((await bad({ ...message, audience: "everyone" })).status, 400);
  assert.equal((await bad({ ...message, audience: "inactive" })).status, 400);
  assert.equal((await bad({ ...message, audience: "inactive", days: 3 })).status, 400);
  assert.equal((await bad({ ...message, audience: "all", title: "" })).status, 400);
  assert.equal((await bad({ ...message, audience: "all", body: "x".repeat(201) })).status, 400);
  assert.equal(Broadcast.all().length, 0);
});

test("people away 7 days or more get it in the bell and on their phones; active people do not", async () => {
  sent.length = 0;
  const out = broadcasts.send({ username: "msgboss" }, { ...message, audience: "inactive", days: 7 });
  await out.done;
  const m = (await call("GET", "/api/admin/messages", { token: boss })).data.messages[0];
  assert.deepEqual([m.status, m.audience, m.days, m.reach, m.people, m.devices, m.delivered, m.opened], ["sent", "inactive", 7, 2, 2, 1, 1, 0]);
  assert.deepEqual(names(), ["away-phone"]);
  assert.deepEqual(sent[0].payload, { title: message.title, body: message.body, url: "login.html?want=seeker", tag: m.id, b: m.id, silent: false });
  const n = (await bell(away)).items[0];
  assert.deepEqual([n.type, n.title, n.body, n.link], ["admin", message.title, message.body, "login.html?want=seeker"]);
  assert.equal((await bell(longAway)).items.length, 1);
  assert.equal((await bell(active)).items.length, 0);
});

test("opens are counted once per person, from the phone alert or the bell", async () => {
  const id = Broadcast.all()[0]._id;
  const opened = async () => (await call("GET", "/api/admin/messages", { token: boss })).data.messages.find((m) => m.id === id).opened;
  await call("POST", "/api/push/open", { body: { id, endpoint: endpoint("away-phone") } });
  await call("POST", "/api/push/open", { body: { id, endpoint: endpoint("away-phone") } });
  assert.equal(await opened(), 1);
  const note = (await bell(away)).items[0];
  await call("POST", "/api/notifications/open", { token: away, body: { id: note.id } });
  assert.equal(await opened(), 1, "same person through the bell is not counted again");

  await call("POST", "/api/push/open", { body: { id, endpoint: endpoint("nobody") } });
  await call("POST", "/api/notifications/open", { token: active, body: { id: note.id } });
  assert.equal(await opened(), 1, "unknown phones and other people's notifications do not count");

  const other = (await bell(longAway)).items[0];
  await call("POST", "/api/notifications/open", { token: longAway, body: { id: other.id } });
  assert.equal(await opened(), 2);
  assert.equal((await call("POST", "/api/notifications/open", { body: { id: other.id } })).status, 401);
});

test("phones with nobody logged in get the alert only; a dead phone is dropped", async () => {
  sent.length = 0;
  const out = broadcasts.send({ username: "msgboss" }, { title: "Come back to Bhojaa", body: "Log in to see free food near you.", audience: "guests" });
  await out.done;
  const m = (await call("GET", "/api/admin/messages", { token: boss })).data.messages[0];
  assert.deepEqual([m.reach, m.people, m.devices, m.delivered, m.link], [2, 0, 2, 1, "app"]);
  assert.deepEqual(names(), ["guest-phone"]);
  assert.equal(sent[0].payload.url, "login.html");
  assert.equal(PushSub.findByEndpoint(endpoint("dead")), null);
  await call("POST", "/api/push/open", { body: { id: m.id, endpoint: endpoint("guest-phone") } });
  assert.equal((await call("GET", "/api/admin/messages", { token: boss })).data.messages[0].opened, 1);
});

test("everyone gets it, and sending the same thing twice in a minute is refused", async () => {
  sent.length = 0;
  const body = { title: "Thank you", body: "Bhojaa shared 100 meals this month.", audience: "all", link: "give" };
  const first = await call("POST", "/api/admin/messages", { token: boss, body });
  assert.equal(first.status, 200);
  assert.deepEqual([first.data.message.reach, first.data.message.people, first.data.message.devices], [4, 3, 3]);
  assert.equal((await call("POST", "/api/admin/messages", { token: boss, body })).status, 400);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(names(), ["active-phone", "away-phone", "guest-phone"]);
  assert.equal((await bell(active)).items[0].link, "login.html?want=giver");
});

test("someone who turned off team messages gets none, and is left out of the counts", async () => {
  assert.deepEqual((await call("GET", "/api/me", { token: active })).data.notify, { activity: true, news: true, silent: false });
  const me = await call("POST", "/api/me", { token: active, body: { notify: { news: false, silent: "yes", other: true } } });
  assert.deepEqual(me.data.notify, { activity: true, news: false, silent: false });
  const before = (await bell(active)).items.length;
  const s = (await call("GET", "/api/admin/messages", { token: boss })).data.stats;
  assert.equal(s.newsOff, 1);
  assert.deepEqual(s.groups.all, { people: 2, phones: 2 });

  sent.length = 0;
  const out = broadcasts.send({ username: "msgboss" }, { title: "Weekend update", body: "More neighbors joined Bhojaa this week.", audience: "all" });
  await out.done;
  assert.deepEqual(names(), ["away-phone", "guest-phone"]);
  assert.equal((await bell(active)).items.length, before);
  await call("POST", "/api/me", { token: active, body: { notify: { news: true } } });
});

test("a silent choice travels with the alert, per person", async () => {
  await call("POST", "/api/me", { token: away, body: { notify: { silent: true } } });
  sent.length = 0;
  const out = broadcasts.send({ username: "msgboss" }, { title: "Quiet check", body: "This one should not make a sound for some.", audience: "all" });
  await out.done;
  const quiet = Object.fromEntries(sent.map((s) => [s.endpoint.split("/").pop(), s.payload.silent]));
  assert.deepEqual(quiet, { "active-phone": false, "away-phone": true, "guest-phone": false });
  await call("POST", "/api/me", { token: away, body: { notify: { silent: false } } });
});

test("using the app records when the person was last seen", async () => {
  const fresh = await userAs("9666000009", "seeker", "Fresh");
  seenDaysAgo(fresh, 20);
  await call("GET", "/api/notifications/unread", { token: fresh });
  assert.ok(Date.now() - new Date(db.users.findById(idOf(fresh)).lastSeenAt) < 5000);
});
