const Router = require("../utils/router");
const notification = require("../controllers/notification.controller");
const { requireAuth } = require("../middleware/auth");

const router = new Router();
router.get("/api/notifications", requireAuth, notification.list);
router.get("/api/notifications/unread", requireAuth, notification.unread);
router.post("/api/notifications/read", requireAuth, notification.read);

module.exports = router;
