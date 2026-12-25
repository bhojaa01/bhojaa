const { test } = require("node:test");
const assert = require("node:assert/strict");
const config = require("../config");

config.vapidPublic = "test-public-key";
config.vapidPrivate = "test-private-key";

const app = require("../app");
const { PushSub } = require("../models");
const { seedCatalog } = require("../db/seed");
const push = require("../services/push.service");
const notifications = require("../services/notification.service");
const text = require("../utils/text");

seedCatalog();

// Stands in for the push service: records what would be sent, or fails with the given status.
const sent = [];
let failWith = 0;
push.setSender(async (sub, payload) => {
  if (failWith) throw Object.assign(new Error("gone"), { statusCode: failWith });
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

const device = (name) => ({ endpoint: "https://fcm.googleapis.com/fcm/send/" + name, keys: { p256dh: "p-" + name, auth: "a-" + name } });
const subscribe = (name, token, lang) => call("POST", "/api/push/subscribe", { token, body: { subscription: device(name), lang } });
const tick = () => new Promise((r) => setTimeout(r, 20));

test("the public key is given to anyone; subscriptions must point at a real push service", async () => {
  assert.equal((await call("GET", "/api/push/key")).data.key, "test-public-key");
  const bad = (subscription) => call("POST", "/api/push/subscribe", { body: { subscription } });
  assert.equal((await bad({ endpoint: "https://evil.example.com/x", keys: { p256dh: "p", auth: "a" } })).status, 400);
  assert.equal((await bad({ endpoint: "http://fcm.googleapis.com/x", keys: { p256dh: "p", auth: "a" } })).status, 400);
  assert.equal((await bad({ endpoint: "https://fcm.googleapis.com.evil.example/x", keys: { p256dh: "p", auth: "a" } })).status, 400);
  assert.equal((await bad({ endpoint: "https://fcm.googleapis.com/x" })).status, 400);
  assert.equal((await bad(device("ok-host"))).status, 200);
  assert.equal((await bad({ endpoint: "https://web.push.apple.com/abc", keys: { p256dh: "p", auth: "a" } })).status, 200);
});

test("a device can subscribe before login, then belongs to whoever logs in, and is freed on logout", async () => {
  assert.equal((await subscribe("phone-a", null, "hi")).status, 200);
  let row = PushSub.findByEndpoint(device("phone-a").endpoint);
  assert.deepEqual([row.userId, row.lang], [null, "hi"]);

  const user = await userAs("9555000001", "giver", "Asha");
  await subscribe("phone-a", user, "kn");
  row = PushSub.findByEndpoint(device("phone-a").endpoint);
  assert.ok(row.userId);
  assert.equal(row.lang, "kn");
  assert.equal(PushSub.all().filter((s) => s.endpoint === row.endpoint).length, 1, "same device is stored once");

  await subscribe("phone-a", null);
  assert.ok(PushSub.findByEndpoint(row.endpoint).userId, "a request without login does not log the device out");

  await call("POST", "/api/push/detach", { body: { endpoint: row.endpoint } });
  assert.equal(PushSub.findByEndpoint(row.endpoint).userId, null);
});

test("a notification is pushed to every device of that user, in their language", async () => {
  const giver = await userAs("9555000011", "giver", "Asha");
  const seeker = await userAs("9555000012", "seeker", "Ravi");
  await call("POST", "/api/me", { token: giver, body: { lang: "hi" } });
  await subscribe("giver-phone", giver);
  await subscribe("giver-laptop", giver);
  await subscribe("seeker-phone", seeker);
  sent.length = 0;

  const lid = (await call("POST", "/api/listings", { token: giver, body: { category: "rice-meals", servings: 2, address: "12, 4th Cross" } })).data.id;
  const order = (await call("POST", "/api/listings/" + lid + "/request", { token: seeker, body: {} })).data.orderId;
  await tick();
  assert.deepEqual(sent.map((s) => s.endpoint.split("/").pop()).sort(), ["giver-laptop", "giver-phone"]);
  assert.equal(sent[0].payload.title, "Bhojaa");
  assert.equal(sent[0].payload.body, "Ravi ने आपका चावल और भोजन माँगा है");
  assert.equal(sent[0].payload.url, "listing.html?id=" + lid);

  sent.length = 0;
  await call("POST", "/api/orders/" + order + "/accept", { token: giver, body: {} });
  await tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].endpoint, device("seeker-phone").endpoint);
  assert.equal(sent[0].payload.body, "Asha accepted your request for Rice & Meals. The pickup address is ready.");
  assert.equal(sent[0].payload.url, "order.html?id=" + order);
});

test("turning pickup alerts off stops the phone alert but keeps the bell; silent is passed on", async () => {
  const giver = await userAs("9555000031", "giver", "Asha");
  const seeker = await userAs("9555000032", "seeker", "Ravi");
  await subscribe("quiet-giver", giver);
  const post = async () => (await call("POST", "/api/listings", { token: giver, body: { category: "rice-meals", servings: 1, address: "12, 4th Cross" } })).data.id;
  const request = async (lid) => { await call("POST", "/api/listings/" + lid + "/request", { token: seeker, body: {} }); await tick(); };
  const unread = async () => (await call("GET", "/api/notifications/unread", { token: giver })).data.count;

  await call("POST", "/api/me", { token: giver, body: { notify: { silent: true } } });
  sent.length = 0;
  await request(await post());
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.silent, true);

  await call("POST", "/api/me", { token: giver, body: { notify: { activity: false } } });
  sent.length = 0;
  await request(await post());
  assert.equal(sent.length, 0);
  assert.equal(await unread(), 2, "the bell still records it");

  const me = await call("POST", "/api/me", { token: giver, body: { notify: { activity: true, silent: false } } });
  assert.deepEqual(me.data.notify, { activity: true, news: true, silent: false });
  sent.length = 0;
  await request(await post());
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload.silent, false);
});

test("a subscription the push service reports as gone is removed; other failures keep it", async () => {
  const user = await userAs("9555000021", "seeker", "Ravi");
  await subscribe("old-phone", user);
  const id = PushSub.findByEndpoint(device("old-phone").endpoint).userId;
  failWith = 500;
  notifications.send(id, "support", {});
  await tick();
  assert.ok(PushSub.findByEndpoint(device("old-phone").endpoint));
  failWith = 410;
  notifications.send(id, "support", {});
  await tick();
  failWith = 0;
  assert.equal(PushSub.findByEndpoint(device("old-phone").endpoint), null);
});

test("every push sentence has a translation", () => {
  Object.values(notifications.TEXT).forEach((key) => assert.ok(text.has(key), key));
  assert.ok(text.has("Neighbor"));
  assert.equal(text.tr("{name} requested your {food}", "xx", { name: "A", food: "B" }), "A requested your B");
});

test("the server makes its own alert keys once and keeps using them", async () => {
  const db = require("../db");
  const saved = [config.vapidPublic, config.vapidPrivate];
  try {
    assert.equal(push.ensureKeys(), "env");
    assert.equal(db.settings.findById("vapid"), null);

    config.vapidPublic = "";
    config.vapidPrivate = "";
    assert.equal(push.ensureKeys(), "new");
    const row = db.settings.findById("vapid");
    assert.equal(config.vapidPublic, row.publicKey);
    assert.equal(config.vapidPrivate, row.privateKey);
    // The real library accepts the pair (it throws on a badly formed key).
    const lib = await import("web-push");
    lib.setVapidDetails(config.vapidSubject, row.publicKey, row.privateKey);

    config.vapidPublic = "";
    config.vapidPrivate = "";
    assert.equal(push.ensureKeys(), "saved");
    assert.equal(config.vapidPublic, row.publicKey);
    assert.equal(config.vapidPrivate, row.privateKey);
  } finally {
    db.settings.deleteById("vapid");
    [config.vapidPublic, config.vapidPrivate] = saved;
  }
});
