import { Router } from "express";
import {
  getAdminStats,
  listAllProducts,
  listAllUsers,
  moderateProduct,
  toggleUserBlock,
  updateUserRole,
} from "../controllers/admin.controller.js";
import { verifySession } from "../middlewares/auth.middleware.js";
import { checkBlocked, requireRole } from "../middlewares/role.middleware.js";

const router = Router();

router.use(verifySession, checkBlocked, requireRole("admin"));

router.get("/stats", getAdminStats);
router.get("/products", listAllProducts);
router.patch("/products/:id/status", moderateProduct);
router.get("/users", listAllUsers);
router.patch("/users/:id/role", updateUserRole);
router.patch("/users/:id/block", toggleUserBlock);

export default router;