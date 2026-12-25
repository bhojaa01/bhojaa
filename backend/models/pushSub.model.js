const db = require("../db");

function findByEndpoint(endpoint) {
  return db.push_subs.findOne((s) => s.endpoint === endpoint);
}

// One row per device. A device with no userId has alerts on but nobody logged in.
function upsert(data) {
  const row = findByEndpoint(data.endpoint);
  if (!row) {
    return db.push_subs.insertOne({
      endpoint: data.endpoint,
      keys: data.keys,
      userId: data.userId || null,
      lang: data.lang || "",
      createdAt: new Date(),
      updatedAt: new Date()
    });
  }
  row.keys = data.keys;
  if (data.userId) row.userId = data.userId;
  if (data.lang) row.lang = data.lang;
  row.updatedAt = new Date();
  return db.push_subs.save(row);
}

function forUser(userId) {
  const id = String(userId);
  return db.push_subs.find((s) => s.userId && String(s.userId) === id);
}

function all() {
  return db.push_subs.find();
}

function save(row) {
  return db.push_subs.save(row);
}

function remove(id) {
  return db.push_subs.deleteById(id);
}

module.exports = { findByEndpoint, upsert, forUser, all, save, remove };
