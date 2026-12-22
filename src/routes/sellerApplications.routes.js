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

function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ message: "Forbidden" });
  }
  next();
}

router.get("/me", requireAuth, async (req, res) => {
  try {
    const db = await resolveDB();
    const application = await db
      .collection("sellerApplications")
      .findOne({ userId: req.user.id });
    return res.json({ application: application || null });
  } catch {
    return res.status(500).json({ message: "Failed to load application." });
  }
});

router.post("/", requireAuth, async (req, res) => {
  try {
    const {
      storeName,
      storeDescription,
      primaryCategory,
      portfolioUrl,
      payoutEmail,
    } = req.body;

    if (!storeName?.trim() || !storeDescription?.trim() || !payoutEmail?.trim()) {
      return res
        .status(400)
        .json({ message: "Store name, description, and payout email are required." });
    }

    const db = await resolveDB();
    const existing = await db
      .collection("sellerApplications")
      .findOne({ userId: req.user.id });

    if (existing && existing.status === "Pending") {
      return res
        .status(409)
        .json({ message: "You already have a pending seller application." });
    }

    const doc = {
      userId: req.user.id,
      userName: req.user.name,
      storeName: storeName.trim(),
      storeDescription: storeDescription.trim(),
      primaryCategory: primaryCategory || "UI Kits",
      portfolioUrl: portfolioUrl?.trim() || "",
      payoutEmail: payoutEmail.trim(),
      status: "Pending",
      rejectionReason: "",
      updatedAt: new Date(),
    };

    if (existing) {
      await db
        .collection("sellerApplications")
        .updateOne({ userId: req.user.id }, { $set: doc });
      return res.json({ application: { ...existing, ...doc } });
    }

    doc.createdAt = new Date();
    const result = await db.collection("sellerApplications").insertOne(doc);
    return res.status(201).json({ application: { _id: result.insertedId, ...doc } });
  } catch {
    return res.status(500).json({ message: "Could not submit seller application." });
  }
});

router.patch("/:id/review", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, rejectionReason = "" } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid application ID." });
    }

    const normalized =
      String(status || "").toLowerCase() === "approved"
        ? "Approved"
        : String(status || "").toLowerCase() === "rejected"
          ? "Rejected"
          : null;

    if (!normalized) {
      return res.status(400).json({ message: "Status must be Approved or Rejected." });
    }

    const db = await resolveDB();
    const appOid = new ObjectId(id);
    const application = await db
      .collection("sellerApplications")
      .findOne({ _id: appOid });

    if (!application) {
      return res.status(404).json({ message: "Application not found." });
    }

    const now = new Date();
    await db.collection("sellerApplications").updateOne(
      { _id: appOid },
      {
        $set: {
          status: normalized,
          rejectionReason:
            normalized === "Rejected" ? String(rejectionReason).trim() : "",
          reviewedBy: req.user.id,
          reviewedAt: now,
          updatedAt: now,
        },
      }
    );

    if (normalized === "Approved") {
      const rawUserId = application.userId;
      const userFilter = ObjectId.isValid(rawUserId)
        ? { $or: [{ _id: rawUserId }, { _id: new ObjectId(rawUserId) }] }
        : { _id: rawUserId };

      await db
        .collection("user")
        .updateOne(userFilter, { $set: { role: "seller", updatedAt: now } });
    }

    const updated = await db
      .collection("sellerApplications")
      .findOne({ _id: appOid });

    return res.json({ application: updated });
  } catch {
    return res.status(500).json({ message: "Failed to review application." });
  }
});

export default router;