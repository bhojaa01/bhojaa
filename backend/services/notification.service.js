const config = require("../config");
const { Notification, Listing, NeedRequest, User } = require("../models");
const geo = require("./geo.service");
const push = require("./push.service");
const { tr } = require("../utils/text");

// English wording per type; also the translation keys. web/client.js shows the same sentences in the bell.
const TEXT = {
  request: "{name} requested your {food}",
  accepted: "{name} accepted your request for {food}. The pickup address is ready.",
  declined: "Your request for {food} was not accepted. It went to someone else.",
  collected: "{name} marked {food} as collected",
  offer: "{name} has food for your request: {food}. The pickup address is ready.",
  nearby: "{name} posted {food} near you",
  support: "Support replied to your question"
};

// What each notification opens when tapped.
function linkOf(n) {
  const d = n.data || {};
  if (n.type === "admin") return d.link || "login.html";
  if (n.type === "support") return "help.html?view=mine";
  if (n.type === "declined") return "app.html";
  if ((n.type === "request" || n.type === "nearby") && d.listingId) return "listing.html?id=" + d.listingId;
  if (d.orderId) return "order.html?id=" + d.orderId;
  return "mine.html";
}

function nameOf(user) {
  return (user && user.profile && user.profile.name) || "";
}

// The food is named in the reader's language while its listing still exists.
function foodOf(n, who) {
  const d = n.data || {};
  const listing = d.listingId ? Listing.findById(d.listingId) : null;
  return listing ? require("./listing.service").nameOf(listing, who) : d.food || "";
}

function view(n, who) {
  return {
    id: n._id,
    type: n.type,
    read: !!n.read,
    at: n.createdAt,
    name: (n.data && n.data.name) || "",
    food: foodOf(n, who),
    title: n.type === "admin" ? n.data.title || "" : "",
    body: n.type === "admin" ? n.data.body || "" : "",
    link: linkOf(n)
  };
}

// The notification as one sentence in `lang`, for a push message.
function textOf(n, who, lang) {
  const key = TEXT[n.type];
  if (!key) return "";
  return tr(key, lang, { name: (n.data && n.data.name) || tr("Neighbor", lang), food: foodOf(n, who) });
}

// Saves a notification for one user and pushes it to their devices.
// Never throws: a failed notification must not undo the action that caused it.
function send(userId, type, data) {
  if (!userId) return null;
  try {
    const row = Notification.create({ userId, type, data });
    push.toUser(userId, (lang, user) => ({ title: "Bhojaa", body: textOf(row, user, lang), url: linkOf(row), tag: row._id })).catch(() => {});
    return row;
  } catch (e) {
    console.log("notify", type, e.message);
    return null;
  }
}

// Tells seekers with an open need close to a new listing that food was posted.
function newListing(listing, giver) {
  try {
    const p = geo.latLng(listing.location);
    const seen = new Set([String(giver._id)]);
    NeedRequest.open(Date.now()).forEach((need) => {
      const id = String(need.seekerId);
      if (seen.has(id) || !User.findById(id)) return;
      if (geo.distanceKm(need.location, p.lng, p.lat) > config.notifyKm) return;
      seen.add(id);
      send(id, "nearby", { listingId: listing._id, food: listing.name, name: nameOf(giver) });
    });
  } catch (e) {
    console.log("notify nearby", e.message);
  }
}

function list(who) {
  const rows = Notification.forUser(who._id);
  return { items: rows.map((n) => view(n, who)), unread: rows.filter((n) => !n.read).length };
}

function unread(who) {
  return { count: Notification.unreadCount(who._id) };
}

function read(who, body) {
  Notification.markRead(who._id, body && body.id);
  return unread(who);
}

module.exports = { TEXT, send, newListing, nameOf, list, unread, read };
