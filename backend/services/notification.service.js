const config = require("../config");
const { Notification, Listing, NeedRequest, User } = require("../models");
const geo = require("./geo.service");

// What each notification opens when tapped.
function linkOf(n) {
  const d = n.data || {};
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
    link: linkOf(n)
  };
}

// Saves a notification for one user. Never throws: a failed notification must not undo the action that caused it.
function send(userId, type, data) {
  if (!userId) return null;
  try {
    return Notification.create({ userId, type, data });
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

module.exports = { send, newListing, nameOf, list, unread, read };
