const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const app = require("../app");
const config = require("../config");
const { Token, Admin, Category } = require("../models");
const { seedCatalog } = require("../db/seed");

seedCatalog();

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

async function userAs(phone, role) {
  await call("POST", "/api/otp", { body: { phone } });
  const out = await call("POST", "/api/login", { body: { phone, otp: config.otp } });
  const me = await call("POST", "/api/me", { token: out.data.token, body: { role } });
  return me.data.token || out.data.token;
}

async function adminToken() {
  const ready = await call("GET", "/api/admin/ready");
  if (ready.data.setup) {
    const setup = await call("POST", "/api/admin/setup", { body: { username: "supportadmin", password: "secret1" } });
    return setup.data.token;
  }
  const row = Admin.all()[0];
  const token = Token.createAdmin(row);
  Admin.setToken(row, token);
  return token;
}

function loadDict() {
  const box = { localStorage: { getItem: () => null, setItem() {} }, document: null };
  const code = fs.readFileSync(path.join(__dirname, "../../web/i18n.js"), "utf8").replace(/\(function trPage[\s\S]*$/, "");
  vm.runInNewContext(code + "\nthis.TR_LANGS = TR_LANGS; this.TR_TEXT = TR_TEXT;", box);
  return box;
}

test("every app language has a translation for every string, with the same {placeholders}", () => {
  const { TR_LANGS, TR_TEXT } = loadDict();
  assert.deepEqual(JSON.parse(JSON.stringify(TR_LANGS.map(([c]) => c))), config.langs);
  const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join(",");
  Object.entries(TR_TEXT).forEach(([en, row]) => {
    assert.equal(row.length, TR_LANGS.length - 1, en);
    row.forEach((t) => {
      assert.ok(String(t || "").trim(), "empty translation: " + en);
      assert.equal(vars(t), vars(en), "placeholders differ: " + en);
    });
  });
});

test("every tr() string in client.js is in the dictionary", () => {
  const { TR_TEXT } = loadDict();
  const js = fs.readFileSync(path.join(__dirname, "../../web/client.js"), "utf8");
  const missing = [];
  for (const m of js.matchAll(/\btr\("((?:[^"\\]|\\.)*)"/g)) if (!TR_TEXT[m[1]]) missing.push(m[1]);
  assert.deepEqual(missing, []);
});

test("categories come back in the user's language, English when unset", async () => {
  await call("POST", "/api/otp", { body: { phone: "9333000001" } });
  const token = (await call("POST", "/api/login", { body: { phone: "9333000001", otp: config.otp } })).data.token;
  assert.equal((await call("GET", "/api/me", { token })).data.lang, "");
  const rice = (r) => r.data.categories.find((c) => c.slug === "rice-meals");
  const en = rice(await call("GET", "/api/categories", { token }));
  assert.equal(en.name, "Rice & Meals");
  const me = await call("POST", "/api/me", { token, body: { lang: "kn" } });
  assert.equal(me.data.lang, "kn");
  const kn = rice(await call("GET", "/api/categories", { token }));
  assert.equal(kn.name, "ಅನ್ನ ಮತ್ತು ಊಟ");
  assert.equal(kn.en, "Rice & Meals");
  assert.equal((await call("POST", "/api/me", { token, body: { lang: "xx" } })).data.lang, "kn");
  assert.equal((await call("GET", "/api/me", { token })).data.lang, "kn");
});

test("admin edits a category's translations; seeding keeps them", async () => {
  const boss = await adminToken();
  const row = Category.findBySlug("fruits");
  const out = await call("POST", "/api/admin/categories/" + row._id, { token: boss, body: { name: "Fruits", diet: "veg", names: { hi: "ताज़े फल", kn: "", xx: "nope" } } });
  assert.equal(out.status, 200);
  assert.deepEqual(Category.findBySlug("fruits").names, { hi: "ताज़े फल" });
  seedCatalog();
  assert.equal(Category.findBySlug("fruits").names.hi, "ताज़े फल");
  assert.equal(Category.findBySlug("fruits").names.kn, "ಹಣ್ಣುಗಳು");
  assert.equal(Category.findBySlug("fruits").slug, "fruits");
});
