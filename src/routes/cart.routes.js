import { Router } from "express";
import { addToCart, getCart, removeFromCart } from "../controllers/cart.controller.js";
import { verifySession } from "../middlewares/auth.middleware.js";
import { checkBlocked } from "../middlewares/role.middleware.js";

const router = Router();

router.use(verifySession, checkBlocked);
router.get("/", getCart);
router.post("/", addToCart);
router.delete("/:productId", removeFromCart);

export default router;