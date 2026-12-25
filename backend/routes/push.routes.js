const Router = require("../utils/router");
const push = require("../controllers/push.controller");
const { optionalAuth } = require("../middleware/auth");

const router = new Router();
router.get("/api/push/key", push.key);
router.post("/api/push/subscribe", optionalAuth, push.subscribe);
router.post("/api/push/detach", push.detach);

module.exports = router;
