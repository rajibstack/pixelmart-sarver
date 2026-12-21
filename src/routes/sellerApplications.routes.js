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
    const { storeName, storeDescription, primaryCategory, portfolioUrl, payoutEmail } =
      req.body;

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

export default router;