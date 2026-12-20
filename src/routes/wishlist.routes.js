import { Router } from "express";
import { getWishlist, toggleWishlist } from "../controllers/wishlist.controller.js";
import { verifySession } from "../middlewares/auth.middleware.js";
import { checkBlocked } from "../middlewares/role.middleware.js";

const router = Router();

router.use(verifySession, checkBlocked);
router.get("/", getWishlist);
router.post("/toggle", toggleWishlist);

export default router;