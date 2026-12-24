import { Router } from "express";
import {
  confirmCheckoutSession,
  createCheckoutSession,
  listMyOrders,
} from "../controllers/order.controller.js";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { checkBlocked, verifyBuyer } from "../middlewares/role.middleware.js";

const router = Router();

router.use(verifyToken, checkBlocked, verifyBuyer);
router.get("/mine", listMyOrders);
router.get("/confirm", confirmCheckoutSession);
router.post("/checkout", createCheckoutSession);

export default router;