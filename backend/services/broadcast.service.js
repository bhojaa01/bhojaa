const { Broadcast, Notification, PushSub, User } = require("../models");
const push = require("./push.service");

const DAY = 24 * 60 * 60 * 1000;
const INACTIVE_DAYS = [7, 14, 30];
// What a message opens. login.html sends a logged-in person straight to their home page.
const LINKS = { app: "login.html", nearby: "login.html?want=seeker", give: "login.html?want=giver" };
const BATCH = 25;

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

// Accounts from before last-seen was recorded fall back to their last profile change.
function lastSeen(u) {
  return new Date(u.lastSeenAt || u.updatedAt || u.createdAt || 0).getTime() || 0;
}

// Who a message goes to: `users` get it in their bell, `devices` get a phone alert.
// People who turned off "Messages from Bhojaa" are left out of both.
function recipients(audience, days) {
  const subs = PushSub.all();
  const guests = subs.filter((s) => !s.userId);
  if (audience === "guests") return { users: [], devices: guests };
  const before = Date.now() - days * DAY;
  const users = User.all().filter((u) => User.notifyOf(u).news && (audience !== "inactive" || lastSeen(u) <= before));
  const ids = new Set(users.map((u) => String(u._id)));
  const theirs = subs.filter((s) => s.userId && ids.has(String(s.userId)));
  return { users, devices: audience === "inactive" ? theirs : theirs.concat(guests) };
}

function sizeOf(audience, days) {
  const { users, devices } = recipients(audience, days);
  return { people: users.length, phones: devices.length };
}

// The numbers shown above the form: how many people are in each group and how many can get a phone alert.
function stats() {
  const users = User.all();
  const subs = PushSub.all();
  const week = Date.now() - 7 * DAY;
  const groups = { all: sizeOf("all"), guests: sizeOf("guests") };
  INACTIVE_DAYS.forEach((d) => { groups["inactive" + d] = sizeOf("inactive", d); });
  return {
    users: users.length,
    active7: users.filter((u) => lastSeen(u) > week).length,
    phones: subs.length,
    guestPhones: subs.filter((s) => !s.userId).length,
    usersWithPhones: new Set(subs.filter((s) => s.userId).map((s) => String(s.userId))).size,
    newsOff: users.filter((u) => !User.notifyOf(u).news).length,
    groups
  };
}

function view(b) {
  return {
    id: b._id,
    title: b.title,
    body: b.body,
    link: b.link,
    audience: b.audience,
    days: b.days || 0,
    by: b.by || "",
    at: b.createdAt,
    status: b.status,
    reach: b.reach || 0,
    people: b.people || 0,
    devices: b.devices || 0,
    delivered: b.delivered || 0,
    opened: (b.opened || []).length
  };
}

function list() {
  return { pushOn: push.enabled(), stats: stats(), messages: Broadcast.all().map(view) };
}

// Phone alerts go out a few at a time so a large group does not swamp the server.
async function deliverAll(row, devices) {
  try {
    const payload = { title: row.title, body: row.body, url: LINKS[row.link], tag: row._id, b: row._id };
    // Each person's own choice decides whether their phone makes a sound.
    const quiet = (s) => !!s.userId && User.notifyOf(User.findById(s.userId)).silent;
    for (let i = 0; i < devices.length; i += BATCH) {
      const done = await Promise.all(devices.slice(i, i + BATCH).map((s) => push.deliver(s, { ...payload, silent: quiet(s) }, { TTL: DAY / 1000 })));
      row.delivered += done.filter(Boolean).length;
      Broadcast.save(row);
    }
  } catch (e) {
    console.log("broadcast", e.message);
  }
  row.status = "sent";
  Broadcast.save(row);
}

function send(admin, body) {
  const b = body || {};
  const title = String(b.title || "").trim();
  const text = String(b.body || "").trim();
  const audience = ["all", "guests", "inactive"].includes(b.audience) ? b.audience : "";
  const days = Number(b.days);
  const link = LINKS[b.link] ? b.link : "app";
  if (!audience) throw fail(400, "Choose who to send to");
  if (audience === "inactive" && !INACTIVE_DAYS.includes(days)) throw fail(400, "Choose how long they have been away");
  if (title.length < 3 || title.length > 60) throw fail(400, "Title must be 3 to 60 characters");
  if (text.length < 5 || text.length > 200) throw fail(400, "Message must be 5 to 200 characters");
  const by = (admin && admin.username) || "";
  const twin = Broadcast.all().find((x) => x.by === by && x.title === title && x.body === text && Date.now() - new Date(x.createdAt) < 60000);
  if (twin) throw fail(400, "This message was just sent. Wait a minute to send it again.");

  const { users, devices } = recipients(audience, days);
  const phones = push.enabled() ? devices : [];
  const guests = phones.filter((s) => !s.userId).length;
  if (!users.length && !phones.length) throw fail(400, "There is nobody in this group to send to yet");
  const row = Broadcast.create({ title, body: text, link, audience, days: audience === "inactive" ? days : 0, by, reach: users.length + guests, people: users.length, devices: phones.length });
  users.forEach((u) => Notification.create({ userId: u._id, type: "admin", data: { title, body: text, link: LINKS[link], b: row._id } }));
  const done = deliverAll(row, phones);
  return { message: view(row), done };
}

// Counts each person once, whether they tapped the phone alert or the bell.
function opened(id, key) {
  const row = id ? Broadcast.findById(id) : null;
  if (!row || !key) return { ok: true };
  if (!Array.isArray(row.opened)) row.opened = [];
  if (!row.opened.includes(key)) {
    row.opened.push(key);
    Broadcast.save(row);
  }
  return { ok: true };
}

// A phone alert was tapped. The device is known by its subscription address.
function openedFromPush(body) {
  const sub = PushSub.findByEndpoint(String((body && body.endpoint) || ""));
  if (!sub) return { ok: true };
  return opened(body.id, sub.userId ? "u:" + sub.userId : "d:" + sub._id);
}

// A message was tapped in the bell.
function openedFromBell(who, body) {
  const n = Notification.forUser(who._id).find((x) => String(x._id) === String(body && body.id));
  if (!n || n.type !== "admin") return { ok: true };
  return opened(n.data && n.data.b, "u:" + who._id);
}

module.exports = { INACTIVE_DAYS, list, send, openedFromPush, openedFromBell };
