import { Router } from "express";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { checkBlocked, requireRole } from "../middlewares/role.middleware.js";
import {
  getMyVerificationStatus,
  submitSellerVerification,
  listSellerVerificationsAdmin,
  reviewSellerVerificationAdmin,
} from "../controllers/sellerVerification.controller.js";

const router = Router();

router.get(
  "/me",
  verifyToken,
  checkBlocked,
  requireRole("seller", "admin"),
  getMyVerificationStatus
);

router.post(
  "/submit",
  verifyToken,
  checkBlocked,
  requireRole("seller", "admin"),
  submitSellerVerification
);

router.get(
  "/admin",
  verifyToken,
  checkBlocked,
  requireRole("admin"),
  listSellerVerificationsAdmin
);

router.patch(
  "/admin/:sellerId/review",
  verifyToken,
  checkBlocked,
  requireRole("admin"),
  reviewSellerVerificationAdmin
);

export default router;
