import { Router } from "express";
import {
  listProductReviews,
  upsertReview,
  updateReviewById,
  deleteReviewById,
} from "../controllers/review.controller.js";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { checkBlocked, verifyBuyer } from "../middlewares/role.middleware.js";
import { requireOwner } from "../middlewares/owner.middleware.js";

const router = Router();

router.get("/:productId", listProductReviews);
router.post("/:productId", verifyToken, checkBlocked, verifyBuyer, upsertReview);
router.patch(
  "/:reviewId",
  verifyToken,
  checkBlocked,
  verifyBuyer,
  requireOwner("reviews", "buyerId", "reviewId"),
  updateReviewById
);
router.delete(
  "/:reviewId",
  verifyToken,
  checkBlocked,
  verifyBuyer,
  requireOwner("reviews", "buyerId", "reviewId"),
  deleteReviewById
);

export default router;