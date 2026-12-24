import crypto from "crypto";
import fs from "fs";
import path from "path";
import express from "express";
import { ObjectId } from "mongodb";
import { connectDB, getDB } from "../config/db.js";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { checkBlocked } from "../middlewares/role.middleware.js";

const router = express.Router();

function resolveDB() {
  try {
    return Promise.resolve(getDB());
  } catch {
    return connectDB();
  }
}

function buildDeterministicLicenseKey(orderId, productId) {
  const salt =
    process.env.LICENSE_KEY_SALT ||
    process.env.BETTER_AUTH_SECRET ||
    "pixelmart-license-salt";
  const hash = crypto
    .createHash("sha256")
    .update(`${salt}:${String(orderId)}:${String(productId || "")}`)
    .digest("hex")
    .slice(0, 12)
    .toUpperCase();
  return `PM-${hash}`;
}

function isPaidOrder(order) {
  const status = String(order?.status || "").toLowerCase();
  const paymentStatus = String(order?.paymentStatus || "").toLowerCase();
  return (
    status === "paid" ||
    status === "completed" ||
    paymentStatus === "paid" ||
    paymentStatus === "completed"
  );
}

router.use(verifyToken, checkBlocked);

router.get("/purchases", async (req, res) => {
  try {
    const db = await resolveDB();
    const orders = await db
      .collection("orders")
      .find({
        $and: [
          { $or: [{ buyerId: req.user.id }, { userId: req.user.id }] },
          {
            $or: [
              { status: { $in: ["paid", "Paid", "completed"] } },
              { paymentStatus: { $in: ["paid", "Paid", "completed"] } },
            ],
          },
        ],
      })
      .sort({ createdAt: -1 })
      .toArray();

    const orderIds = orders.map((o) => o._id);
    const purchases =
      orderIds.length > 0
        ? await db
            .collection("purchases")
            .find({
              buyerId: req.user.id,
              orderId: { $in: orderIds },
            })
            .toArray()
        : [];

    const purchaseKeyMap = new Map(
      purchases.map((p) => [
        `${String(p.orderId)}:${String(p.productId)}`,
        p.licenseKey,
      ]),
    );

    const productIds = new Set();
    for (const order of orders) {
      if (Array.isArray(order.items) && order.items.length > 0) {
        for (const item of order.items) {
          if (item?.productId) productIds.add(String(item.productId));
        }
      } else if (order?.productId) {
        productIds.add(String(order.productId));
      }
    }

    const oidList = [...productIds]
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));

    const productDocs =
      productIds.size > 0
        ? await db
            .collection("products")
            .find({
              $or: [
                { id: { $in: [...productIds] } },
                ...(oidList.length > 0 ? [{ _id: { $in: oidList } }] : []),
              ],
            })
            .project({
              _id: 1,
              id: 1,
              currentVersion: 1,
              updates: 1,
              updatedAt: 1,
            })
            .toArray()
        : [];

    const productMetaMap = new Map();
    for (const prod of productDocs) {
      const meta = {
        currentVersion: prod?.currentVersion || "1.0.0",
        updatesCount: Array.isArray(prod?.updates) ? prod.updates.length : 0,
        latestUpdate:
          Array.isArray(prod?.updates) && prod.updates.length > 0
            ? prod.updates[prod.updates.length - 1]
            : null,
        updatedAt: prod?.updatedAt || null,
      };
      if (prod?._id) productMetaMap.set(String(prod._id), meta);
      if (prod?.id) productMetaMap.set(String(prod.id), meta);
    }

    const formatted = [];
    for (const order of orders) {
      const orderIdStr = order.orderId || String(order._id);
      const dateStr = order.createdAt
        ? new Date(order.createdAt).toISOString().slice(0, 10)
        : "";

      if (Array.isArray(order.items) && order.items.length > 0) {
        for (const item of order.items) {
          const pid = String(item.productId || "");
          const amountNum = Number(item.price ?? order.totalAmount ?? 0);
          const resolvedKey =
            item.licenseKey ||
            purchaseKeyMap.get(`${String(order._id)}:${pid}`) ||
            order.licenseKey ||
            buildDeterministicLicenseKey(order._id, pid);
          const pMeta = productMetaMap.get(pid);

          formatted.push({
            _id: `${order._id}_${pid}`,
            id: `${order._id}_${pid}`,
            orderId: orderIdStr,
            productId: item.productId,
            productTitle: item.title || "Digital Asset",
            license: item.license || order.license || "Commercial",
            licenseKey: resolvedKey,
            amountNumeric: amountNum,
            amount: `$${amountNum.toFixed(2)}`,
            date: dateStr,
            currentVersion: pMeta?.currentVersion || "1.0.0",
            updatesCount: pMeta?.updatesCount || 0,
            latestUpdate: pMeta?.latestUpdate || null,
            updatedAt: pMeta?.updatedAt || null,
          });
        }
      } else {
        const pid = String(order.productId || "");
        const amountNum = Number(order.amount ?? order.totalAmount ?? 0);
        const resolvedKey =
          order.licenseKey ||
          purchaseKeyMap.get(`${String(order._id)}:${pid}`) ||
          buildDeterministicLicenseKey(order._id, pid);
        const pMeta = productMetaMap.get(pid);

        formatted.push({
          _id: order._id,
          id: order._id,
          orderId: orderIdStr,
          productId: order.productId,
          productTitle: order.productTitle || order.title || "Digital Asset",
          license: order.license || "Commercial",
          licenseKey: resolvedKey,
          amountNumeric: amountNum,
          amount: `$${amountNum.toFixed(2)}`,
          date: dateStr,
          currentVersion: pMeta?.currentVersion || "1.0.0",
          updatesCount: pMeta?.updatesCount || 0,
          latestUpdate: pMeta?.latestUpdate || null,
          updatedAt: pMeta?.updatedAt || null,
        });
      }
    }

    return res.json({ success: true, data: formatted, orders: formatted });
  } catch {
    return res.status(500).json({ message: "Failed to load purchases." });
  }
});

router.get("/product-updates", async (req, res) => {
  try {
    const db = await resolveDB();
    const buyerId = String(req.user.id);

    const notifications = await db
      .collection("product_update_notifications")
      .find({ buyerId })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();

    const unreadCount = notifications.filter((n) => !n.isRead).length;

    res.set("Cache-Control", "no-store");
    return res.json({
      success: true,
      unreadCount,
      updates: notifications,
      data: notifications,
    });
  } catch {
    return res
      .status(500)
      .json({ message: "Failed to load product updates." });
  }
});

router.patch("/product-updates/read-all", async (req, res) => {
  try {
    const db = await resolveDB();
    const buyerId = String(req.user.id);

    await db
      .collection("product_update_notifications")
      .updateMany(
        { buyerId, isRead: false },
        { $set: { isRead: true, readAt: new Date() } },
      );

    return res.json({
      success: true,
      message: "All product updates marked as read.",
    });
  } catch {
    return res
      .status(500)
      .json({ message: "Failed to update notifications." });
  }
});

router.patch("/product-updates/:notificationId/read", async (req, res) => {
  try {
    const db = await resolveDB();
    const { notificationId } = req.params;
    const buyerId = String(req.user.id);

    if (!ObjectId.isValid(notificationId)) {
      return res.status(400).json({ message: "Invalid notification ID." });
    }

    const result = await db
      .collection("product_update_notifications")
      .findOneAndUpdate(
        { _id: new ObjectId(notificationId), buyerId },
        { $set: { isRead: true, readAt: new Date() } },
        { returnDocument: "after" },
      );

    const updated = result?.value ?? result;
    if (!updated) {
      return res.status(404).json({ message: "Notification not found." });
    }

    return res.json({
      success: true,
      notification: updated,
      data: updated,
    });
  } catch {
    return res
      .status(500)
      .json({ message: "Failed to mark notification as read." });
  }
});

router.get("/downloads/:orderId", async (req, res) => {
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
      ],
    });

    if (!order || !isPaidOrder(order)) {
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
    const matchedItem = Array.isArray(order.items)
      ? order.items.find((i) => String(i.productId) === String(targetProductId))
      : null;

    const purchaseDoc = ObjectId.isValid(String(targetProductId))
      ? await db.collection("purchases").findOne({
          buyerId: req.user.id,
          orderId: order._id,
          productId: new ObjectId(String(targetProductId)),
        })
      : null;

    const licenseKey =
      matchedItem?.licenseKey ||
      purchaseDoc?.licenseKey ||
      order.licenseKey ||
      buildDeterministicLicenseKey(order._id, targetProductId);

    if (req.query?.raw === "1" && product?.fileStorageKey) {
      const safeKey = path.basename(String(product.fileStorageKey));
      const storageRoot = path.resolve(process.cwd(), "uploads");
      const fullPath = path.resolve(storageRoot, safeKey);
      if (
        fullPath.startsWith(storageRoot + path.sep) &&
        fs.existsSync(fullPath)
      ) {
        return res.download(fullPath);
      }
    }

    return res.json({
      orderId: order.orderId || String(order._id),
      productId: targetProductId ? String(targetProductId) : "",
      productTitle:
        matchedItem?.title ||
        product?.title ||
        order.productTitle ||
        "Digital Asset",
      licenseKey,
      currentVersion: product?.currentVersion || "1.0.0",
      updates: Array.isArray(product?.updates) ? product.updates : [],
      fileType: product?.fileType || "ZIP",
      fileSizeMb: Number(product?.fileSizeMb || 0),
      storageKey: product?.fileStorageKey || "",
      fileUrl: product?.fileUrl || "",
    });
  } catch {
    return res
      .status(500)
      .json({ message: "Failed to authorize asset download." });
  }
});

export default router;