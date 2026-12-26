import express from "express";
import { ObjectId } from "mongodb";
import { connectDB, getDB } from "../config/db.js";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { checkBlocked, verifyAdmin } from "../middlewares/role.middleware.js";

const router = express.Router();

function resolveDB() {
  try {
    return Promise.resolve(getDB());
  } catch {
    return connectDB();
  }
}

function buildUserFilter(rawId) {
  const value = String(rawId || "");
  if (ObjectId.isValid(value)) {
    return { $or: [{ _id: new ObjectId(value) }, { _id: value }, { id: value }] };
  }
  return { $or: [{ _id: value }, { id: value }] };
}

function buildIdFilter(rawId) {
  const value = String(rawId || "");
  if (ObjectId.isValid(value)) {
    return { $or: [{ _id: new ObjectId(value) }, { _id: value }, { id: value }] };
  }
  return { $or: [{ _id: value }, { id: value }] };
}

function normalizeModerationStatus(rawStatus) {
  const value = String(rawStatus || "").trim().toLowerCase();
  if (value === "approved" || value === "approve") return "Approved";
  if (value === "rejected" || value === "reject") return "Rejected";
  if (value === "archived" || value === "archive") return "Archived";
  if (value === "pending") return "Pending";
  return null;
}

async function handleModerateProduct(req, res) {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid product ID." });
    }

    const now = new Date();
    const updates = { updatedAt: now };

    if (req.body?.status !== undefined) {
      const nextStatus = normalizeModerationStatus(req.body.status);
      if (!nextStatus) {
        return res.status(400).json({ success: false, message: "Invalid status." });
      }

      updates.status = nextStatus;
      updates.moderatedAt = now;
      updates.moderatedBy = req.user.id;

      if (nextStatus === "Rejected") {
        const reason = String(
          req.body?.rejectionReason || req.body?.adminNote || req.body?.reviewNote || ""
        ).trim();
        if (!reason) {
          return res.status(400).json({
            success: false,
            message: "Rejection reason is required.",
          });
        }
        updates.rejectionReason = reason;
        updates.adminNote = reason;
      } else if (nextStatus === "Approved") {
        updates.rejectionReason = "";
        updates.adminNote = "";
      }
    }

    if (typeof req.body?.featured === "boolean") {
      updates.featured = req.body.featured;
    }

    const db = await resolveDB();
    const productId = new ObjectId(req.params.id);
    const result = await db
      .collection("products")
      .findOneAndUpdate(
        { _id: productId },
        { $set: updates },
        { returnDocument: "after" }
      );

    const updated = result?.value ?? result;
    if (!updated) {
      return res.status(404).json({ success: false, message: "Product not found." });
    }

    return res.json({
      success: true,
      message: `Product ${updated.status || "updated"}.`,
      status: updated.status,
      product: updated,
      data: updated,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Failed to update product." });
  }
}

router.use(verifyToken, checkBlocked, verifyAdmin);

router.get("/overview", async (req, res) => {
  try {
    const db = await resolveDB();
    const [totalUsers, pendingSellers, pendingProducts, orderTotals] = await Promise.all([
      db.collection("user").countDocuments(),
      db.collection("sellerApplications").countDocuments({ status: /^pending$/i }),
      db.collection("products").countDocuments({ status: /^pending$/i }),
      db
        .collection("orders")
        .aggregate([
          { $match: { paymentStatus: { $in: ["paid", "Paid", "completed", "succeeded"] } } },
          { $group: { _id: null, gmv: { $sum: { $ifNull: ["$amount", "$totalAmount"] } } } },
        ])
        .toArray(),
    ]);

    const gmv = Number(orderTotals?.[0]?.gmv || 0);
    const commission = Number((gmv * 0.1).toFixed(2));

    return res.json({ gmv, commission, totalUsers, pendingSellers, pendingProducts });
  } catch {
    return res.status(500).json({ message: "Failed to load admin overview." });
  }
});

router.get("/seller-applications", async (req, res) => {
  try {
    const db = await resolveDB();
    const applications = await db
      .collection("sellerApplications")
      .find()
      .sort({ createdAt: -1 })
      .toArray();
    return res.json({ applications });
  } catch {
    return res.status(500).json({ message: "Failed to load seller applications." });
  }
});

router.patch("/seller-applications/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: "Invalid application ID." });
    }

    const rawStatus = String(req.body?.status || "").toLowerCase();
    const status =
      rawStatus === "approved" ? "Approved" : rawStatus === "rejected" ? "Rejected" : null;

    if (!status) {
      return res.status(400).json({ message: "Invalid status." });
    }

    const db = await resolveDB();
    const appId = new ObjectId(req.params.id);
    const appDoc = await db.collection("sellerApplications").findOne({ _id: appId });
    if (!appDoc) {
      return res.status(404).json({ message: "Application not found." });
    }

    const now = new Date();
    await db.collection("sellerApplications").updateOne(
      { _id: appId },
      {
        $set: {
          status,
          rejectionReason: status === "Rejected" ? String(req.body?.rejectionReason || "").trim() : "",
          reviewedBy: req.user.id,
          reviewedAt: now,
          updatedAt: now,
        },
      }
    );

    if (status === "Approved" && appDoc.userId) {
      await db
        .collection("user")
        .updateOne(buildUserFilter(appDoc.userId), { $set: { role: "seller", updatedAt: now } });
    }

    return res.json({ message: `Application ${status}.`, status });
  } catch {
    return res.status(500).json({ message: "Failed to update application." });
  }
});

router.get("/products", async (req, res) => {
  try {
    const db = await resolveDB();
    const products = await db
      .collection("products")
      .find()
      .sort({ createdAt: -1 })
      .toArray();
    return res.json({ products, data: products });
  } catch {
    return res.status(500).json({ message: "Failed to load products." });
  }
});

router.patch("/products/:id", handleModerateProduct);
router.patch("/products/:id/status", handleModerateProduct);

router.delete("/products/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid product ID." });
    }

    const db = await resolveDB();
    const result = await db
      .collection("products")
      .deleteOne({ _id: new ObjectId(req.params.id) });

    if (!result.deletedCount) {
      return res.status(404).json({ success: false, message: "Product not found." });
    }
    return res.json({ success: true, message: "Product deleted." });
  } catch {
    return res.status(500).json({ success: false, message: "Failed to delete product." });
  }
});

router.get("/orders", async (req, res) => {
  try {
    const db = await resolveDB();
    const orders = await db
      .collection("orders")
      .find()
      .sort({ createdAt: -1 })
      .toArray();
    return res.json({ success: true, orders, data: orders });
  } catch {
    return res.status(500).json({ success: false, message: "Failed to load orders." });
  }
});

router.get("/payments", async (req, res) => {
  try {
    const db = await resolveDB();
    const collections = await db.listCollections({ name: "payments" }).toArray();
    let payments = [];

    if (collections.length > 0) {
      payments = await db
        .collection("payments")
        .find()
        .sort({ createdAt: -1 })
        .toArray();
    }

    if (payments.length === 0) {
      const orders = await db
        .collection("orders")
        .find()
        .sort({ createdAt: -1 })
        .toArray();

      payments = orders
        .filter((o) => o.transactionId || o.stripeSessionId || o.paymentStatus || o.status)
        .map((o) => ({
          _id: o._id,
          transactionId: o.transactionId || o.stripeSessionId || o.orderId || String(o._id),
          orderId: o.orderId || String(o._id),
          buyerEmail: o.buyerEmail || o.email || o.buyerName || "—",
          gateway: o.gateway || "Stripe",
          amount: Number(o.totalAmount ?? o.amount ?? 0),
          status: o.paymentStatus || o.status || "pending",
          validatedAt: o.paidAt || o.updatedAt || o.createdAt || null,
          createdAt: o.createdAt || null,
        }));
    }

    return res.json({ success: true, payments, data: payments });
  } catch {
    return res.status(500).json({ success: false, message: "Failed to load payments." });
  }
});

router.get("/reviews", async (req, res) => {
  try {
    const db = await resolveDB();
    const collections = await db.listCollections({ name: "reviews" }).toArray();
    if (collections.length === 0) {
      return res.json({ success: true, reviews: [], data: [] });
    }

    const reviews = await db
      .collection("reviews")
      .find()
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({ success: true, reviews, data: reviews });
  } catch {
    return res.status(500).json({ success: false, message: "Failed to load reviews." });
  }
});

router.delete("/reviews/:id", async (req, res) => {
  try {
    const reason = String(req.body?.reason || "").trim();
    if (!reason) {
      return res.status(400).json({
        success: false,
        message: "Moderation reason is required.",
      });
    }

    const db = await resolveDB();
    const collections = await db.listCollections({ name: "reviews" }).toArray();
    if (collections.length === 0) {
      return res.status(404).json({ success: false, message: "Review not found." });
    }

    const filter = buildIdFilter(req.params.id);
    const existing = await db.collection("reviews").findOne(filter);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Review not found." });
    }

    await db.collection("reviews").deleteOne({ _id: existing._id });

    return res.json({
      success: true,
      message: "Review removed.",
      removedId: String(existing._id),
      reason,
    });
  } catch {
    return res.status(500).json({ success: false, message: "Failed to remove review." });
  }
});

router.get("/users", async (req, res) => {
  try {
    const db = await resolveDB();
    const users = await db
      .collection("user")
      .find({}, { projection: { password: 0 } })
      .toArray();
    return res.json({ users });
  } catch {
    return res.status(500).json({ message: "Failed to load users." });
  }
});

router.patch("/users/:id/role", async (req, res) => {
  try {
    const { role } = req.body;
    if (!["buyer", "seller", "admin"].includes(role)) {
      return res.status(400).json({ message: "Invalid role." });
    }

    const db = await resolveDB();
    const result = await db
      .collection("user")
      .updateOne(buildUserFilter(req.params.id), { $set: { role, updatedAt: new Date() } });

    if (!result.matchedCount) {
      return res.status(404).json({ message: "User not found." });
    }
    return res.json({ message: "Role updated." });
  } catch {
    return res.status(500).json({ message: "Failed to update user role." });
  }
});

export default router;