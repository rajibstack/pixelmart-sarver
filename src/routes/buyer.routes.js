import express from "express";
import { connectDB, getDB } from "../config/db.js";
import { getAuth } from "../config/auth.js";

const router = express.Router();

function resolveDB() {
  try {
    return Promise.resolve(getDB());
  } catch {
    return connectDB();
  }
}

async function requireAuth(req, res, next) {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    req.user = session.user;
    next();
  } catch {
    return res.status(401).json({ message: "Unauthorized" });
  }
}

router.get("/purchases", requireAuth, async (req, res) => {
  try {
    const db = await resolveDB();
    const orders = await db
      .collection("orders")
      .find({
        $or: [{ buyerId: req.user.id }, { userId: req.user.id }],
        paymentStatus: { $in: ["paid", "Paid", "completed"] },
      })
      .sort({ createdAt: -1 })
      .toArray();

    const formatted = orders.map((order) => ({
      _id: order._id,
      id: order._id,
      orderId: order.orderId || String(order._id),
      productId: order.productId,
      productTitle: order.productTitle || order.title || "Digital Asset",
      license: order.license || "Commercial",
      licenseKey: order.licenseKey || "",
      amountNumeric: Number(order.amount ?? 0),
      amount: `$${Number(order.amount ?? 0).toFixed(2)}`,
      date: order.createdAt
        ? new Date(order.createdAt).toISOString().slice(0, 10)
        : "",
    }));

    return res.json({ orders: formatted });
  } catch {
    return res.status(500).json({ message: "Failed to load purchases." });
  }
});

export default router;