const db = require("../db");

// Each user keeps only their most recent notifications.
const KEEP = 50;

function forUser(userId) {
  const id = String(userId);
  return db.notifications
    .find((n) => String(n.userId) === id)
    .reverse()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function create(data) {
  const row = db.notifications.insertOne({
    userId: data.userId,
    type: data.type,
    data: data.data || {},
    read: false,
    createdAt: new Date()
  });
  forUser(data.userId).slice(KEEP).forEach((old) => db.notifications.deleteById(old._id));
  return row;
}

function unreadCount(userId) {
  return forUser(userId).filter((n) => !n.read).length;
}

// Marks one notification read, or all of the user's when no id is given.
function markRead(userId, id) {
  forUser(userId).forEach((n) => {
    if (n.read || (id && String(n._id) !== String(id))) return;
    n.read = true;
    db.notifications.save(n);
  });
}

function removeForUser(userId) {
  forUser(userId).forEach((n) => db.notifications.deleteById(n._id));
}

module.exports = { KEEP, create, forUser, unreadCount, markRead, removeForUser };
