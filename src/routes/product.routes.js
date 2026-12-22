import { Router } from "express";
import {
  createProduct,
  deleteProduct,
  getProductBySlug,
  listProducts,
  listPublicCreators,
  listSellerProducts,
  updateProduct,
} from "../controllers/product.controller.js";
import { verifySession } from "../middlewares/auth.middleware.js";
import { requireRole } from "../middlewares/role.middleware.js";
import { requireOwner } from "../middlewares/owner.middleware.js";

const router = Router();

router.get("/", listProducts);
router.get("/creators", listPublicCreators);
router.get("/seller/mine", verifySession, requireRole("seller", "admin"), listSellerProducts);
router.get("/:slug", getProductBySlug);

router.post("/", verifySession, requireRole("seller", "admin"), createProduct);
router.patch(
  "/:id",
  verifySession,
  requireRole("seller", "admin"),
  requireOwner("products", "sellerId", "id"),
  updateProduct
);
router.delete(
  "/:id",
  verifySession,
  requireRole("seller", "admin"),
  requireOwner("products", "sellerId", "id"),
  deleteProduct
);

export default router;