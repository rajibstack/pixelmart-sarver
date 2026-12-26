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
import { moderateProduct } from "../controllers/admin.controller.js";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { checkBlocked, verifySeller } from "../middlewares/role.middleware.js";
import { requireOwner } from "../middlewares/owner.middleware.js";

const router = Router();

function verifyAdminRole(req, res, next) {
  if (String(req.user?.role || "").toLowerCase() !== "admin") {
    return res.status(403).json({ success: false, message: "Admin access required" });
  }
  return next();
}

router.get("/", listProducts);
router.get("/creators", listPublicCreators);
router.get("/seller/mine", verifyToken, checkBlocked, verifySeller, listSellerProducts);
router.get("/:slug", getProductBySlug);

router.post("/", verifyToken, checkBlocked, verifySeller, createProduct);
router.patch(
  "/:id",
  verifyToken,
  checkBlocked,
  verifySeller,
  requireOwner("products", "sellerId", "id"),
  updateProduct
);
router.patch(
  "/:id/status",
  verifyToken,
  checkBlocked,
  verifyAdminRole,
  moderateProduct
);
router.delete(
  "/:id",
  verifyToken,
  checkBlocked,
  verifySeller,
  requireOwner("products", "sellerId", "id"),
  deleteProduct
);

export default router;
