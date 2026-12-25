const crypto = require("crypto");
const config = require("../config");
const db = require("../db");
const { PushSub, User } = require("../models");
const { langOf } = require("../utils/lang");

// Push services run by the browser makers. Anything else is refused, so the
// server can never be made to call an address of someone's choosing.
const HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

let lib = null;
let sender = async (sub, payload, options) => {
  if (!lib) {
    lib = await import("web-push");
    lib.setVapidDetails(config.vapidSubject, config.vapidPublic, config.vapidPrivate);
  }
  return lib.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), options);
};

// When no keys were given in the environment, the server makes a pair once and
// keeps it in the database, so every restart uses the same pair and phones that
// already turned alerts on stay reachable. Call only after the database has loaded.
function ensureKeys() {
  if (enabled()) return "env";
  const row = db.settings.findById("vapid");
  if (row && row.publicKey && row.privateKey) {
    config.vapidPublic = row.publicKey;
    config.vapidPrivate = row.privateKey;
    return "saved";
  }
  const pair = crypto.createECDH("prime256v1");
  pair.generateKeys();
  config.vapidPublic = pair.getPublicKey().toString("base64url");
  config.vapidPrivate = pair.getPrivateKey().toString("base64url");
  db.settings.insertOne({ _id: "vapid", publicKey: config.vapidPublic, privateKey: config.vapidPrivate, createdAt: new Date() });
  return "new";
}

// Push is off until both VAPID keys are set.
function enabled() {
  return !!(config.vapidPublic && config.vapidPrivate);
}

function key() {
  return { key: enabled() ? config.vapidPublic : "" };
}

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function endpointOk(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

// Saves this device's subscription. `user` is null on pages shown before login.
function subscribe(user, body) {
  if (!enabled()) throw fail(503, "Alerts are not set up");
  const s = (body && body.subscription) || {};
  const keys = s.keys || {};
  const endpoint = String(s.endpoint || "");
  if (!endpointOk(endpoint) || !keys.p256dh || !keys.auth) throw fail(400, "Could not turn on alerts on this device");
  const lang = config.langs.includes(body.lang) ? body.lang : "";
  PushSub.upsert({ endpoint, keys: { p256dh: String(keys.p256dh), auth: String(keys.auth) }, userId: user ? user._id : null, lang });
  return { ok: true };
}

// On logout the device stops getting that account's alerts but stays reachable for general messages.
function detach(body) {
  const row = PushSub.findByEndpoint(String((body && body.endpoint) || ""));
  if (row && row.userId) {
    row.userId = null;
    PushSub.save(row);
  }
  return { ok: true };
}

// Sends to one device. A subscription the push service says is gone is removed.
async function deliver(sub, payload, options) {
  try {
    await sender(sub, payload, options);
    return true;
  } catch (e) {
    if (e && (e.statusCode === 404 || e.statusCode === 410)) PushSub.remove(sub._id);
    else console.log("push", e && (e.statusCode || e.message));
    return false;
  }
}

// Sends to every device a user is logged in on, unless they turned pickup alerts off.
// `build(lang, user)` returns { title, body, url, tag }.
async function toUser(userId, build) {
  if (!enabled()) return 0;
  const subs = PushSub.forUser(userId);
  const user = subs.length ? User.findById(userId) : null;
  const prefs = User.notifyOf(user);
  if (!user || !prefs.activity) return 0;
  const payload = { ...build(langOf(user), user), silent: prefs.silent };
  const done = await Promise.all(subs.map((s) => deliver(s, payload, { TTL: 3600, urgency: "high" })));
  return done.filter(Boolean).length;
}

// Tests replace the network call.
function setSender(fn) {
  sender = fn;
}

module.exports = { enabled, ensureKeys, key, subscribe, detach, deliver, toUser, setSender };
