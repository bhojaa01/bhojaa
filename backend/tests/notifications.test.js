const { test } = require("node:test");
const assert = require("node:assert/strict");
const app = require("../app");
const config = require("../config");
const { Token, Admin, Notification } = require("../models");
const { seedCatalog } = require("../db/seed");
const support = require("../services/support.service");

seedCatalog();
support.ensure();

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

const bell = async (token) => (await call("GET", "/api/notifications", { token })).data;
const post = (token, body) => call("POST", "/api/listings", { token, body: { category: "rice-meals", servings: 2, address: "12, 4th Cross", ...body } });

test("notifications need login", async () => {
  assert.equal((await call("GET", "/api/notifications")).status, 401);
  assert.equal((await call("GET", "/api/notifications/unread")).status, 401);
  assert.equal((await call("POST", "/api/notifications/read", { body: {} })).status, 401);
});

test("request, accept, decline and collect each tell the right person", async () => {
  const giver = await userAs("9444000001", "giver", "Asha");
  const first = await userAs("9444000002", "seeker", "Ravi");
  const second = await userAs("9444000003", "seeker", "Meena");
  const lid = (await post(giver)).data.id;

  const order = (await call("POST", "/api/listings/" + lid + "/request", { token: first, body: {} })).data.orderId;
  await call("POST", "/api/listings/" + lid + "/request", { token: first, body: {} });
  await call("POST", "/api/listings/" + lid + "/request", { token: second, body: {} });

  let g = await bell(giver);
  assert.equal(g.unread, 2, "one per seeker, none for the repeated request");
  assert.deepEqual(g.items.map((n) => [n.type, n.name]), [["request", "Meena"], ["request", "Ravi"]]);
  assert.equal(g.items[0].food, "Rice & Meals");
  assert.equal(g.items[0].link, "listing.html?id=" + lid);
  assert.equal((await bell(first)).unread, 0);

  await call("POST", "/api/orders/" + order + "/accept", { token: giver, body: {} });
  const a = await bell(first);
  assert.deepEqual([a.items[0].type, a.items[0].name, a.items[0].link], ["accepted", "Asha", "order.html?id=" + order]);
  const d = await bell(second);
  assert.deepEqual([d.items[0].type, d.items[0].food, d.items[0].link], ["declined", "Rice & Meals", "app.html"]);

  await call("POST", "/api/orders/" + order + "/collect", { token: first, body: {} });
  g = await bell(giver);
  assert.deepEqual([g.items[0].type, g.items[0].name], ["collected", "Ravi"]);
  assert.equal((await bell(first)).items.length, 1, "the one who collected is not told about it");
});

test("reading one or all clears the unread count, only for the owner", async () => {
  const giver = await userAs("9444000011", "giver", "Asha");
  const one = await userAs("9444000012", "seeker", "Ravi");
  const two = await userAs("9444000013", "seeker", "Meena");
  const lid = (await post(giver)).data.id;
  await call("POST", "/api/listings/" + lid + "/request", { token: one, body: {} });
  await call("POST", "/api/listings/" + lid + "/request", { token: two, body: {} });
  const items = (await bell(giver)).items;
  assert.equal((await call("GET", "/api/notifications/unread", { token: giver })).data.count, 2);

  await call("POST", "/api/notifications/read", { token: one, body: { id: items[0].id } });
  assert.equal((await bell(giver)).unread, 2, "someone else cannot mark it read");

  assert.equal((await call("POST", "/api/notifications/read", { token: giver, body: { id: items[0].id } })).data.count, 1);
  assert.equal((await call("POST", "/api/notifications/read", { token: giver, body: {} })).data.count, 0);
  assert.ok((await bell(giver)).items.every((n) => n.read));
});

test("a new listing reaches seekers with an open need nearby, not far away and not the poster", async () => {
  const near = await userAs("9444000021", "seeker", "Near");
  const far = await userAs("9444000022", "seeker", "Far");
  const idle = await userAs("9444000023", "seeker", "Idle");
  const giver = await userAs("9444000024", "giver", "Asha");
  const at = config.defaultLocation;
  await call("POST", "/api/needs", { token: near, body: { what: "Dinner for two", servings: 2 } });
  await call("POST", "/api/needs", { token: near, body: { what: "Breakfast", servings: 1 } });
  await call("POST", "/api/me", { token: far, body: { lat: at.lat + 0.5, lng: at.lng, city: "Far town" } });
  await call("POST", "/api/needs", { token: far, body: { what: "Lunch", servings: 1 } });

  const lid = (await post(giver)).data.id;
  const n = await bell(near);
  assert.equal(n.items.filter((x) => x.type === "nearby").length, 1, "once, even with two open needs");
  assert.deepEqual([n.items[0].name, n.items[0].food, n.items[0].link], ["Asha", "Rice & Meals", "listing.html?id=" + lid]);
  assert.equal((await bell(far)).items.length, 0);
  assert.equal((await bell(idle)).items.length, 0);
  assert.equal((await bell(giver)).items.length, 0);
});

test("offering food for a need tells the seeker", async () => {
  const seeker = await userAs("9444000031", "seeker", "Ravi");
  const giver = await userAs("9444000032", "giver", "Asha");
  const need = (await call("POST", "/api/needs", { token: seeker, body: { what: "Chapati", servings: 2 } })).data.id;
  const out = await call("POST", "/api/needs/" + need + "/offer", { token: giver, body: { address: "12, 4th Cross" } });
  const n = (await bell(seeker)).items[0];
  assert.deepEqual([n.type, n.name, n.food, n.link], ["offer", "Asha", "Chapati", "order.html?id=" + out.data.orderId]);
});

test("food is named in the reader's language", async () => {
  const giver = await userAs("9444000041", "giver", "Asha");
  const seeker = await userAs("9444000042", "seeker", "Ravi");
  await call("POST", "/api/me", { token: giver, body: { lang: "kn" } });
  const lid = (await post(giver)).data.id;
  await call("POST", "/api/listings/" + lid + "/request", { token: seeker, body: {} });
  assert.equal((await bell(giver)).items[0].food, "ಅನ್ನ ಮತ್ತು ಊಟ");
});

test("a support reply shows in the bell", async () => {
  const user = await userAs("9444000051", "seeker", "Ravi");
  const ready = await call("GET", "/api/admin/ready");
  let admin;
  if (ready.data.setup) admin = (await call("POST", "/api/admin/setup", { body: { username: "belladmin", password: "secret1" } })).data.token;
  else {
    const row = Admin.all()[0];
    admin = Token.createAdmin(row);
    Admin.setToken(row, admin);
  }
  const ticket = (await call("POST", "/api/support/tickets", { token: user, body: { message: "Where is my pickup?" } })).data;
  const id = ticket.id || (ticket.ticket && ticket.ticket.id);
  assert.equal((await call("POST", "/api/admin/support/tickets/" + id + "/reply", { token: admin, body: { message: "Checking now" } })).status, 200);
  const n = (await bell(user)).items[0];
  assert.deepEqual([n.type, n.link], ["support", "help.html?view=mine"]);
});

test("only the newest notifications are kept, and deleting the account removes them", async () => {
  const user = await userAs("9444000061", "seeker", "Ravi");
  const id = Token.claims(user).sub;
  for (let i = 0; i < Notification.KEEP + 5; i++) Notification.create({ userId: id, type: "support", data: { i } });
  assert.equal(Notification.forUser(id).length, Notification.KEEP);
  assert.equal(Notification.forUser(id)[0].data.i, Notification.KEEP + 4);
  await call("POST", "/api/me/delete", { token: user, body: { confirm: true } });
  assert.equal(Notification.forUser(id).length, 0);
});
