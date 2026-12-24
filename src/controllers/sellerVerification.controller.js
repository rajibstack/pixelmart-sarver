import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

function sanitizeString(val, max = 300) {
  return String(val || "").trim().slice(0, max);
}

function buildUserFilter(userId) {
  const idStr = String(userId);
  const conditions = [{ id: idStr }];
  if (ObjectId.isValid(idStr)) {
    conditions.push({ _id: new ObjectId(idStr) });
  }
  return { $or: conditions };
}

export async function getMyVerificationStatus(req, res, next) {
  try {
    const db = getDB();
    const userDoc = await db.collection("user").findOne(buildUserFilter(req.user.id), {
      projection: { isVerifiedSeller: 1, sellerVerificationStatus: 1, verification: 1 },
    });

    const verification = userDoc?.verification || null;
    const status = userDoc?.sellerVerificationStatus || verification?.status || "unverified";

    res.status(200).json({
      success: true,
      data: {
        verification,
        isVerifiedSeller: Boolean(userDoc?.isVerifiedSeller || status === "verified"),
        status,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function submitSellerVerification(req, res, next) {
  try {
    const db = getDB();
    const legalName = sanitizeString(req.body?.legalName, 120);
    const storeName = sanitizeString(req.body?.storeName, 120);
    const portfolioUrl = sanitizeString(req.body?.portfolioUrl, 250);
    const documentRef = sanitizeString(req.body?.documentRef, 120);
    const notes = sanitizeString(req.body?.notes, 600);

    if (!legalName || !storeName || !documentRef) {
      return res.status(400).json({
        success: false,
        message: "legalName, storeName, and documentRef are required.",
      });
    }

    const now = new Date();
    const verification = {
      legalName,
      storeName,
      portfolioUrl,
      documentRef,
      notes,
      status: "pending",
      rejectionReason: "",
      submittedAt: now,
      updatedAt: now,
      reviewedAt: null,
      reviewedBy: null,
    };

    const result = await db.collection("user").findOneAndUpdate(
      buildUserFilter(req.user.id),
      {
        $set: {
          verification,
          sellerVerificationStatus: "pending",
          isVerifiedSeller: false,
          updatedAt: now,
        },
      },
      {
        returnDocument: "after",
        projection: {
          _id: 1,
          id: 1,
          email: 1,
          name: 1,
          verification: 1,
          sellerVerificationStatus: 1,
        },
      }
    );

    const updatedUser = result?.value ?? result;
    if (!updatedUser) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    res.status(200).json({
      success: true,
      message: "Verification request submitted for admin review.",
      data: {
        sellerId: String(updatedUser.id || updatedUser._id),
        email: updatedUser.email,
        name: updatedUser.name,
        verification: updatedUser.verification,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function listSellerVerificationsAdmin(req, res, next) {
  try {
    const db = getDB();
    const statusFilter = String(req.query?.status || "").trim().toLowerCase();

    const query = {
      $or: [
        { role: "seller" },
        { verification: { $exists: true, $ne: null } },
      ],
    };

    if (statusFilter && ["pending", "verified", "rejected"].includes(statusFilter)) {
      query.sellerVerificationStatus = statusFilter;
    }

    const users = await db
      .collection("user")
      .find(query, {
        projection: {
          _id: 1,
          id: 1,
          name: 1,
          email: 1,
          role: 1,
          isVerifiedSeller: 1,
          sellerVerificationStatus: 1,
          verification: 1,
          verifiedAt: 1,
        },
      })
      .sort({ "verification.updatedAt": -1 })
      .toArray();

    const items = users.map((u) => ({
      sellerId: String(u.id || u._id),
      name: u.name || "",
      email: u.email || "",
      role: u.role || "seller",
      isVerifiedSeller: Boolean(u.isVerifiedSeller),
      status: u.sellerVerificationStatus || u.verification?.status || "unverified",
      verification: u.verification || null,
      verifiedAt: u.verifiedAt || null,
    }));

    res.status(200).json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
}

export async function reviewSellerVerificationAdmin(req, res, next) {
  try {
    const db = getDB();
    const { sellerId } = req.params;
    const decision = String(req.body?.decision || "").trim().toLowerCase();
    const rejectionReason = sanitizeString(req.body?.rejectionReason, 400);

    if (!["approve", "reject"].includes(decision)) {
      return res.status(400).json({
        success: false,
        message: "decision must be 'approve' or 'reject'.",
      });
    }

    if (decision === "reject" && !rejectionReason) {
      return res.status(400).json({
        success: false,
        message: "rejectionReason is required when rejecting a request.",
      });
    }

    const now = new Date();
    const nextStatus = decision === "approve" ? "verified" : "rejected";
    const isVerified = decision === "approve";

    const updateRes = await db.collection("user").findOneAndUpdate(
      {
        ...buildUserFilter(sellerId),
        verification: { $exists: true, $ne: null },
      },
      {
        $set: {
          "verification.status": nextStatus,
          "verification.rejectionReason": isVerified ? "" : rejectionReason,
          "verification.reviewedAt": now,
          "verification.reviewedBy": String(req.user.id),
          "verification.updatedAt": now,
          sellerVerificationStatus: nextStatus,
          isVerifiedSeller: isVerified,
          verifiedAt: isVerified ? now : null,
          updatedAt: now,
        },
      },
      {
        returnDocument: "after",
        projection: {
          _id: 1,
          id: 1,
          name: 1,
          email: 1,
          isVerifiedSeller: 1,
          sellerVerificationStatus: 1,
          verification: 1,
          verifiedAt: 1,
        },
      }
    );

    const updated = updateRes?.value ?? updateRes;
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Verification request not found.",
      });
    }

    res.status(200).json({
      success: true,
      message: `Seller verification ${nextStatus}.`,
      data: {
        sellerId: String(updated.id || updated._id),
        name: updated.name || "",
        email: updated.email || "",
        isVerifiedSeller: Boolean(updated.isVerifiedSeller),
        status: updated.sellerVerificationStatus,
        verification: updated.verification,
        verifiedAt: updated.verifiedAt,
      },
    });
  } catch (err) {
    next(err);
  }
}