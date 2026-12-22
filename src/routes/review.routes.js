import { Router } from "express";
import {
  listProductReviews,
  upsertReview,
  updateReviewById,
  deleteReviewById,
} from "../controllers/review.controller.js";
import { verifySession } from "../middlewares/auth.middleware.js";
import { checkBlocked } from "../middlewares/role.middleware.js";

const router = Router();

router.get("/:productId", listProductReviews);
router.post("/:productId", verifySession, checkBlocked, upsertReview);
router.patch("/:reviewId", verifySession, checkBlocked, updateReviewById);
router.delete("/:reviewId", verifySession, checkBlocked, deleteReviewById);

export default router;