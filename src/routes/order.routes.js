import { Router } from "express";
import {
  confirmCheckoutSession,
  createCheckoutSession,
  listMyOrders,
} from "../controllers/order.controller.js";
import { verifySession } from "../middlewares/auth.middleware.js";
import { checkBlocked } from "../middlewares/role.middleware.js";

const router = Router();

router.use(verifySession, checkBlocked);
router.get("/mine", listMyOrders);
router.get("/confirm", confirmCheckoutSession);
router.post("/checkout", createCheckoutSession);

export default router;