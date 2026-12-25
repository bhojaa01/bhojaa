const push = require("../services/push.service");
const { json } = require("../utils/http");

function wrap(fn) {
  return (req, res) => {
    try { json(res, 200, fn(req)); }
    catch (e) { json(res, e.status || 500, { error: e.message }); }
  };
}

module.exports = {
  key: wrap(() => push.key()),
  subscribe: wrap((req) => push.subscribe(req.user || null, req.body)),
  detach: wrap((req) => push.detach(req.body))
};
