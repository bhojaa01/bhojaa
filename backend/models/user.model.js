const db = require("../db");
const { point, latLng } = require("../db/geo");
const config = require("../config");
const geo = require("../services/geo.service");

function create(data) {
  const lng = data.lng ?? config.defaultLocation.lng;
  const lat = data.lat ?? config.defaultLocation.lat;
  return db.users.insertOne({
    phone: data.phone || "",
    email: data.email || "",
    googleId: data.googleId || "",
    profile: { name: data.name || "Neighbor" },
    location: data.location || point(lng, lat),
    address: data.address || "",
    city: data.city || "",
    state: data.state || "",
    country: data.country || "",
    role: data.role || "user",
    roles: data.role && data.role !== "user" ? [data.role] : [],
    createdAt: new Date(),
    updatedAt: new Date()
  });
}

function findById(id) {
  return db.users.findById(id);
}

function findByPhone(phone) {
  if (!phone) return null;
  return db.users.findOne({ phone }) || null;
}

function findByGoogle(googleId) {
  if (!googleId) return null;
  return db.users.findOne({ googleId }) || null;
}

function findByEmail(email) {
  if (!email) return null;
  return db.users.findOne({ email }) || null;
}

function ensure(phone) {
  return findByPhone(phone) || create({ phone });
}

function thinAddress(s) {
  const t = String(s || "").trim().toLowerCase();
  return !t || t === "koramangala, bengaluru";
}

function applyPlace(user, place) {
  if (!place) return;
  if (place.city) user.city = String(place.city).trim();
  if (place.state) user.state = String(place.state).trim();
  if (place.country) user.country = String(place.country).trim();
  if (place.address && thinAddress(user.address)) user.address = String(place.address).trim();
}

async function setLocation(user, lng, lat, given) {
  const prev = latLng(user.location);
  const same = Math.abs(prev.lat - lat) < 0.0005 && Math.abs(prev.lng - lng) < 0.0005;
  user.location = point(lng, lat);
  if (given && (given.city || given.state || given.country)) {
    applyPlace(user, given);
  } else if (!(same && user.city && user.state && user.country && !thinAddress(user.address))) {
    applyPlace(user, await geo.reverse(lat, lng));
  }
  user.updatedAt = new Date();
  db.users.updateById(user._id, {
    location: user.location,
    address: user.address || "",
    city: user.city || "",
    state: user.state || "",
    country: user.country || "",
    updatedAt: user.updatedAt
  });
  return user;
}

function coords(user) {
  const p = latLng(user.location);
  return { lat: p.lat, lng: p.lng, phone: user.phone };
}

function dump(u) {
  const p = latLng(u.location);
  return {
    id: u._id,
    phone: u.phone,
    email: u.email || "",
    contactPhone: u.contactPhone || "",
    profile: u.profile,
    role: u.role,
    roles: u.roles || [],
    lang: u.lang || "",
    address: u.address,
    city: u.city || "",
    state: u.state || "",
    country: u.country || "",
    location: u.location,
    lat: p.lat,
    lng: p.lng,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt || u.createdAt,
    lastSeenAt: u.lastSeenAt || null
  };
}

// Every login (each phone, app or browser) gets its own JWT, and all of them stay valid until
// that device logs out or the JWT expires. Older user documents kept a single `token` plus one
// per mode in `tokens`; those still count until the user's next login, mode pick or logout.
const MAX_SESSIONS = 10;

function sessionsOf(user) {
  const Token = require("./token.model");
  if (!user) return [];
  const legacy = user.tokens && typeof user.tokens === "object" ? Object.values(user.tokens) : [];
  const all = [...(Array.isArray(user.sessions) ? user.sessions : []), user.token, ...legacy];
  const out = [];
  all.forEach((t) => {
    if (typeof t === "string" && t && !out.includes(t) && Token.claims(t)) out.push(t);
  });
  return out;
}

function writeSessions(user, list) {
  const sessions = list.slice(-MAX_SESSIONS);
  user.sessions = sessions;
  user.token = "";
  user.tokens = {};
  db.users.updateById(user._id, { sessions, token: "", tokens: {} });
  return user;
}

function addSession(user, token) {
  const keep = sessionsOf(user).filter((t) => t !== token);
  return writeSessions(user, token ? keep.concat(token) : keep);
}

function removeSession(user, token) {
  return writeSessions(user, sessionsOf(user).filter((t) => t !== token));
}

// Replaces the JWT one device is using (for example when it picks a mode) without touching other devices.
function swapSession(user, oldToken, newToken) {
  const keep = sessionsOf(user).filter((t) => t !== oldToken && t !== newToken);
  return writeSessions(user, newToken ? keep.concat(newToken) : keep);
}

function hasToken(user, t) {
  const Token = require("./token.model");
  if (!Token.claims(t)) return false;
  return sessionsOf(user).some((s) => Token.same(s, t));
}

// Deletes the account and everything tied to it: listings, requests, orders,
// reviews, reports, support chats, notifications, alert subscriptions and OTPs. Used for user-initiated account deletion.
function remove(user) {
  const id = String(user._id);
  const drop = (c, test) => c.find(test).forEach((d) => c.deleteById(d._id));
  const orders = db.orders.find((o) => String(o.seekerId) === id || String(o.providerId) === id);
  const orderIds = new Set(orders.map((o) => String(o._id)));
  drop(db.reviews, (r) => String(r.fromUserId) === id || String(r.toUserId) === id || orderIds.has(String(r.orderId)));
  orders.forEach((o) => db.orders.deleteById(o._id));
  drop(db.listings, (l) => String(l.providerId) === id);
  drop(db.need_requests, (n) => String(n.seekerId) === id);
  drop(db.reports, (r) => String(r.reporterId) === id);
  drop(db.support_tickets, (t) => String(t.userId) === id);
  drop(db.notifications, (n) => String(n.userId) === id);
  drop(db.push_subs, (s) => String(s.userId) === id);
  if (user.phone) drop(db.otps, (o) => o.phone === user.phone);
  db.users.deleteById(id);
}

function all() {
  return db.users.find();
}

function size() {
  return db.users.size();
}

// Notification choices from the Account page. Alerts and team messages are on, and sound is on, until changed.
function notifyOf(user) {
  const n = (user && user.notify) || {};
  return { activity: n.activity !== false, news: n.news !== false, silent: n.silent === true };
}

// Notes that the user is using the app, at most once an hour, without counting as a profile change.
function touch(user) {
  const last = new Date(user.lastSeenAt || 0).getTime() || 0;
  if (Date.now() - last > 60 * 60 * 1000) db.users.updateById(user._id, { lastSeenAt: new Date() });
}

function save(user) {
  user.updatedAt = new Date();
  return db.users.save(user);
}

module.exports = { create, remove, findById, findByPhone, findByGoogle, findByEmail, ensure, setLocation, coords, dump, all, size, save, touch, notifyOf, sessionsOf, addSession, removeSession, swapSession, hasToken };
