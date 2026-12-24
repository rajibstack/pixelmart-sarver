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
import { verifyToken } from "../middlewares/auth.middleware.js";
import { verifySeller } from "../middlewares/role.middleware.js";
import { requireOwner } from "../middlewares/owner.middleware.js";

const router = Router();

router.get("/", listProducts);
router.get("/creators", listPublicCreators);
router.get("/seller/mine", verifyToken, verifySeller, listSellerProducts);
router.get("/:slug", getProductBySlug);

router.post("/", verifyToken, verifySeller, createProduct);
router.patch(
  "/:id",
  verifyToken,
  verifySeller,
  requireOwner("products", "sellerId", "id"),
  updateProduct
);
router.delete(
  "/:id",
  verifyToken,
  verifySeller,
  requireOwner("products", "sellerId", "id"),
  deleteProduct
);

export default router;