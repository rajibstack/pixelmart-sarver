import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

function normalizeStatus(status) {
  const value = String(status || "").toLowerCase();
  if (value === "approved") return "Approved";
  if (value === "rejected") return "Rejected";
  return "Pending";
}

export async function getMySellerApplication(req, res, next) {
  try {
    const db = getDB();
    const application = await db
      .collection("sellerApplications")
      .findOne({ userId: String(req.user.id) });

    res.status(200).json({
      success: true,
      application: application || null,
      data: application || null,
    });
  } catch (error) {
    next(error);
  }
}

export async function submitSellerApplication(req, res, next) {
  try {
    const db = getDB();
    const {
      storeName,
      storeDescription,
      primaryCategory = "UI Kits",
      portfolioUrl = "",
      payoutEmail,
    } = req.body;

    if (!storeName || !storeDescription || !payoutEmail) {
      return res.status(400).json({
        success: false,
        message: "Store name, store description, and payout email are required",
      });
    }

    const now = new Date();
    const userId = String(req.user.id);
    const doc = {
      userId,
      applicantName: req.user.name || "",
      applicantEmail: req.user.email || "",
      storeName: String(storeName).trim(),
      storeDescription: String(storeDescription).trim(),
      primaryCategory: String(primaryCategory).trim(),
      portfolioUrl: String(portfolioUrl || "").trim(),
      payoutEmail: String(payoutEmail).trim(),
      status: "Pending",
      rejectionReason: "",
      updatedAt: now,
    };

    const existing = await db.collection("sellerApplications").findOne({ userId });
    if (existing) {
      await db
        .collection("sellerApplications")
        .updateOne({ _id: existing._id }, { $set: doc });
    } else {
      doc.createdAt = now;
      await db.collection("sellerApplications").insertOne(doc);
    }

    const saved = await db.collection("sellerApplications").findOne({ userId });
    res.status(201).json({ success: true, application: saved, data: saved });
  } catch (error) {
    next(error);
  }
}

export async function reviewSellerApplication(req, res, next) {
  try {
    const db = getDB();
    const { id } = req.params;
    const { status, rejectionReason = "" } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid application ID" });
    }

    const normalized = normalizeStatus(status);
    if (!["Approved", "Rejected"].includes(normalized)) {
      return res.status(400).json({ success: false, message: "Invalid status" });
    }

    const appOid = new ObjectId(id);
    const application = await db
      .collection("sellerApplications")
      .findOne({ _id: appOid });

    if (!application) {
      return res.status(404).json({ success: false, message: "Application not found" });
    }

    const now = new Date();
    await db.collection("sellerApplications").updateOne(
      { _id: appOid },
      {
        $set: {
          status: normalized,
          rejectionReason: normalized === "Rejected" ? String(rejectionReason).trim() : "",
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

    const updated = await db.collection("sellerApplications").findOne({ _id: appOid });
    res.status(200).json({ success: true, application: updated, data: updated });
  } catch (error) {
    next(error);
  }
}