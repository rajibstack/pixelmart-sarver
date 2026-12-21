import express from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../lib/db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = express.Router();

router.use(requireAuth, requireRole(["admin"]));

router.get("/overview", async (req, res) => {
  try {
    const db = getDb();
    const [totalUsers, pendingSellers, pendingProducts, orderTotals] = await Promise.all([
      db.collection("user").countDocuments(),
      db.collection("sellerApplications").countDocuments({ status: "Pending" }),
      db.collection("products").countDocuments({ status: "Pending" }),
      db
        .collection("orders")
        .aggregate([
          { $match: { paymentStatus: "paid" } },
          { $group: { _id: null, gmv: { $sum: "$amount" } } },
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
    const db = getDb();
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
    const { status, rejectionReason } = req.body;
    if (!["Approved", "Rejected"].includes(status)) {
      return res.status(400).json({ message: "Invalid status." });
    }

    const db = getDb();
    const appId = new ObjectId(req.params.id);
    const appDoc = await db.collection("sellerApplications").findOne({ _id: appId });
    if (!appDoc) {
      return res.status(404).json({ message: "Application not found." });
    }

    await db.collection("sellerApplications").updateOne(
      { _id: appId },
      {
        $set: {
          status,
          rejectionReason: status === "Rejected" ? rejectionReason || "" : "",
          updatedAt: new Date(),
        },
      }
    );

    if (status === "Approved" && appDoc.userId) {
      await db
        .collection("user")
        .updateOne({ id: appDoc.userId }, { $set: { role: "seller" } });
    }

    return res.json({ message: `Application ${status}.` });
  } catch {
    return res.status(500).json({ message: "Failed to update application." });
  }
});

router.get("/products", async (req, res) => {
  try {
    const db = getDb();
    const products = await db
      .collection("products")
      .find()
      .sort({ createdAt: -1 })
      .toArray();
    return res.json({ products });
  } catch {
    return res.status(500).json({ message: "Failed to load products." });
  }
});

router.patch("/products/:id", async (req, res) => {
  try {
    const updates = { updatedAt: new Date() };
    if (["Approved", "Rejected", "Pending"].includes(req.body.status)) {
      updates.status = req.body.status;
    }
    if (typeof req.body.featured === "boolean") {
      updates.featured = req.body.featured;
    }

    const db = getDb();
    const result = await db
      .collection("products")
      .updateOne({ _id: new ObjectId(req.params.id) }, { $set: updates });

    if (!result.matchedCount) {
      return res.status(404).json({ message: "Product not found." });
    }
    return res.json({ message: "Product updated." });
  } catch {
    return res.status(500).json({ message: "Failed to update product." });
  }
});

router.get("/users", async (req, res) => {
  try {
    const db = getDb();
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

    const db = getDb();
    const filter = ObjectId.isValid(req.params.id)
      ? { _id: new ObjectId(req.params.id) }
      : { id: req.params.id };

    const result = await db.collection("user").updateOne(filter, { $set: { role } });
    if (!result.matchedCount) {
      return res.status(404).json({ message: "User not found." });
    }
    return res.json({ message: "Role updated." });
  } catch {
    return res.status(500).json({ message: "Failed to update user role." });
  }
});

export default router;