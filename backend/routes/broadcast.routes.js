const Router = require("../utils/router");
const broadcast = require("../controllers/broadcast.controller");
const { requireAuth, requirePerm } = require("../middleware/auth");

const router = new Router();
router.get("/api/admin/messages", requirePerm("messages", "read"), broadcast.list);
router.post("/api/admin/messages", requirePerm("messages", "write"), broadcast.send);
router.post("/api/push/open", broadcast.openedFromPush);
router.post("/api/notifications/open", requireAuth, broadcast.openedFromBell);

module.exports = router;
