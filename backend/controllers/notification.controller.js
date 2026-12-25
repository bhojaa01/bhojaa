const notifications = require("../services/notification.service");
const { json } = require("../utils/http");

function list(req, res) {
  json(res, 200, notifications.list(req.user));
}

function unread(req, res) {
  json(res, 200, notifications.unread(req.user));
}

function read(req, res) {
  json(res, 200, notifications.read(req.user, req.body));
}

module.exports = { list, unread, read };
