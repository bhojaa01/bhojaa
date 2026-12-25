const db = require("../db");

// A message sent from admin to a group of people.
function create(data) {
  return db.broadcasts.insertOne({
    title: data.title,
    body: data.body,
    link: data.link,
    audience: data.audience,
    days: data.days || 0,
    by: data.by || "",
    reach: data.reach || 0,
    people: data.people || 0,
    devices: data.devices || 0,
    delivered: 0,
    opened: [],
    status: "sending",
    createdAt: new Date()
  });
}

function findById(id) {
  return db.broadcasts.findById(id);
}

function all() {
  return db.broadcasts.find().reverse().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function save(row) {
  return db.broadcasts.save(row);
}

module.exports = { create, findById, all, save };
