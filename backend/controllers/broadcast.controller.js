const broadcasts = require("../services/broadcast.service");
const { json } = require("../utils/http");

function wrap(fn) {
  return (req, res) => {
    try { json(res, 200, fn(req)); }
    catch (e) { json(res, e.status || 500, { error: e.message }); }
  };
}

module.exports = {
  list: wrap(() => broadcasts.list()),
  send: wrap((req) => ({ message: broadcasts.send(req.admin, req.body).message })),
  openedFromPush: wrap((req) => broadcasts.openedFromPush(req.body)),
  openedFromBell: wrap((req) => broadcasts.openedFromBell(req.user, req.body))
};
