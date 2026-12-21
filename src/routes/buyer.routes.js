import express from "express";
import { ObjectId } from "mongodb";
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
        $and: [
          { $or: [{ buyerId: req.user.id }, { userId: req.user.id }] },
          {
            $or: [
              { status: "paid" },
              { paymentStatus: { $in: ["paid", "Paid", "completed"] } },
            ],
          },
        ],
      })
      .sort({ createdAt: -1 })
      .toArray();

    const formatted = [];
    for (const order of orders) {
      const dateStr = order.createdAt
        ? new Date(order.createdAt).toISOString().slice(0, 10)
        : "";

      if (Array.isArray(order.items) && order.items.length > 0) {
        for (const item of order.items) {
          const amountNum = Number(item.price ?? order.totalAmount ?? 0);
          formatted.push({
            _id: `${order._id}_${item.productId}`,
            id: `${order._id}_${item.productId}`,
            orderId: order.orderId || String(order._id),
            productId: item.productId,
            productTitle: item.title || "Digital Asset",
            license: order.license || "Commercial",
            licenseKey: order.licenseKey || "",
            amountNumeric: amountNum,
            amount: `$${amountNum.toFixed(2)}`,
            date: dateStr,
          });
        }
      } else {
        const amountNum = Number(order.amount ?? order.totalAmount ?? 0);
        formatted.push({
          _id: order._id,
          id: order._id,
          orderId: order.orderId || String(order._id),
          productId: order.productId,
          productTitle: order.productTitle || order.title || "Digital Asset",
          license: order.license || "Commercial",
          licenseKey: order.licenseKey || "",
          amountNumeric: amountNum,
          amount: `$${amountNum.toFixed(2)}`,
          date: dateStr,
        });
      }
    }

    return res.json({ orders: formatted });
  } catch {
    return res.status(500).json({ message: "Failed to load purchases." });
  }
});

router.get("/downloads/:orderId", requireAuth, async (req, res) => {
  try {
    const db = await resolveDB();
    const { orderId } = req.params;
    const baseOrderId = String(orderId).split("_")[0];

    const idClauses = [{ orderId }, { orderId: baseOrderId }];
    if (ObjectId.isValid(baseOrderId)) {
      idClauses.push({ _id: new ObjectId(baseOrderId) });
    }

    const order = await db.collection("orders").findOne({
      $and: [
        { $or: idClauses },
        { $or: [{ buyerId: req.user.id }, { userId: req.user.id }] },
        {
          $or: [
            { status: "paid" },
            { paymentStatus: { $in: ["paid", "Paid", "completed"] } },
          ],
        },
      ],
    });

    if (!order) {
      return res.status(403).json({ message: "Verified purchase not found." });
    }

    const targetProductId =
      req.query?.productId ||
      (Array.isArray(order.items) && order.items[0]?.productId) ||
      order.productId;

    const productFilter = ObjectId.isValid(String(targetProductId))
      ? { _id: new ObjectId(String(targetProductId)) }
      : { id: targetProductId };

    const product = await db.collection("products").findOne(productFilter);
    if (!product?.fileStorageKey && !product?.fileUrl) {
      return res.status(404).json({ message: "Digital asset file key unavailable." });
    }

    return res.json({
      orderId: order.orderId || String(order._id),
      licenseKey: order.licenseKey || "",
      fileType: product.fileType || "ZIP",
      fileSizeMb: Number(product.fileSizeMb || 0),
      storageKey: product.fileStorageKey || "",
      fileUrl: product.fileUrl || "",
    });
  } catch {
    return res.status(500).json({ message: "Failed to authorize asset download." });
  }
});

export default router;