import { Router } from "express";
import {
  listCoupons,
  createCoupon,
  previewCoupon,
} from "../controllers/coupon.controller.js";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { checkBlocked, requireRole } from "../middlewares/role.middleware.js";

const router = Router();

router.post("/preview", verifyToken, checkBlocked, previewCoupon);
router.get("/", verifyToken, checkBlocked, requireRole("admin"), listCoupons);
router.post("/", verifyToken, checkBlocked, requireRole("admin"), createCoupon);

export default router;