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
    updatedAt: u.updatedAt || u.createdAt
  };
}

function tokensOf(user) {
  const t = user && user.tokens && typeof user.tokens === "object" ? user.tokens : {};
  return { seeker: t.seeker || "", giver: t.giver || "" };
}

function setToken(user, token) {
  user.token = token;
  db.users.updateById(user._id, { token });
  return user;
}

function setRoleToken(user, role, token) {
  const tokens = tokensOf(user);
  if (role === "seeker" || role === "giver") tokens[role] = token || "";
  user.tokens = tokens;
  db.users.updateById(user._id, { tokens });
  return user;
}

function clearToken(user) {
  user.token = "";
  db.users.updateById(user._id, { token: "" });
  return user;
}

function clearRoleToken(user, role) {
  return setRoleToken(user, role, "");
}

function hasToken(user, t) {
  const Token = require("./token.model");
  const p = Token.claims(t);
  if (!p) return false;
  if (p.role === "seeker" || p.role === "giver") {
    if (Token.same(tokensOf(user)[p.role], t)) return true;
  }
  return Token.same(user.token, t);
}

// Deletes the account and everything tied to it: listings, requests, orders,
// reviews, reports, support chats and OTPs. Used for user-initiated account deletion.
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
  if (user.phone) drop(db.otps, (o) => o.phone === user.phone);
  db.users.deleteById(id);
}

function all() {
  return db.users.find();
}

function size() {
  return db.users.size();
}

function save(user) {
  user.updatedAt = new Date();
  return db.users.save(user);
}

module.exports = { create, remove, findById, findByPhone, findByGoogle, findByEmail, ensure, setLocation, coords, dump, all, size, save, setToken, setRoleToken, clearToken, clearRoleToken, hasToken, tokensOf };
