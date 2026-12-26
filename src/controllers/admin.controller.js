import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

function buildUserQuery(id) {
  return ObjectId.isValid(id)
    ? { $or: [{ _id: new ObjectId(id) }, { id }] }
    : { id };
}

export async function getAdminStats(req, res, next) {
  try {
    const db = getDB();

    const [
      totalUsers,
      totalProducts,
      pendingProducts,
      totalOrders,
      revenueResult,
    ] = await Promise.all([
      db.collection("user").countDocuments(),
      db.collection("products").countDocuments(),
      db.collection("products").countDocuments({ status: /^pending$/i }),
      db.collection("orders").countDocuments({
        $or: [
          { status: { $in: ["paid", "Paid", "completed", "succeeded"] } },
          { paymentStatus: { $in: ["paid", "Paid", "completed", "succeeded"] } },
        ],
      }),
      db
        .collection("orders")
        .aggregate([
          {
            $match: {
              $or: [
                { status: { $in: ["paid", "Paid", "completed", "succeeded"] } },
                { paymentStatus: { $in: ["paid", "Paid", "completed", "succeeded"] } },
              ],
            },
          },
          {
            $group: {
              _id: null,
              totalRevenue: {
                $sum: { $ifNull: ["$totalAmount", "$amount", 0] },
              },
            },
          },
        ])
        .toArray(),
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalUsers,
        totalProducts,
        pendingProducts,
        totalOrders,
        totalRevenue: Number(revenueResult[0]?.totalRevenue || 0),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function listAllProducts(req, res, next) {
  try {
    const db = getDB();
    const { status } = req.query;
    const filter =
      status && String(status).toLowerCase() !== "all"
        ? { status: new RegExp(`^${String(status).trim()}$`, "i") }
        : {};

    const products = await db
      .collection("products")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({ success: true, products, data: products });
  } catch (error) {
    next(error);
  }
}

export async function moderateProduct(req, res, next) {
  try {
    const db = getDB();
    const { id } = req.params;
    const rawStatus = String(req.body?.status || "").toLowerCase();

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid product ID" });
    }

    const statusMap = {
      approved: "Approved",
      approve: "Approved",
      rejected: "Rejected",
      reject: "Rejected",
      pending: "Pending",
      archived: "Archived",
    };
    const nextStatus = statusMap[rawStatus];

    if (!nextStatus) {
      return res.status(400).json({ success: false, message: "Invalid status" });
    }

    const now = new Date();
    const reason = String(
      req.body?.rejectionReason || req.body?.adminNote || req.body?.reviewNote || ""
    ).trim();

    const setFields = {
      status: nextStatus,
      updatedAt: now,
      moderatedAt: now,
      moderatedBy: String(req.user?.id || ""),
    };

    if (nextStatus === "Rejected") {
      setFields.rejectionReason = reason || "Does not meet marketplace guidelines.";
      setFields.adminNote = setFields.rejectionReason;
    } else if (nextStatus === "Approved") {
      setFields.rejectionReason = "";
      setFields.adminNote = "";
    }

    const result = await db
      .collection("products")
      .findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: setFields },
        { returnDocument: "after" }
      );

    const updated = result?.value ?? result;
    if (!updated) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    res.status(200).json({
      success: true,
      product: updated,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function listAllUsers(req, res, next) {
  try {
    const db = getDB();
    const users = await db
      .collection("user")
      .find({}, { projection: { password: 0 } })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({ success: true, users, data: users });
  } catch (error) {
    next(error);
  }
}

export async function updateUserRole(req, res, next) {
  try {
    const db = getDB();
    const { id } = req.params;
    const { role } = req.body;

    const allowedRoles = ["buyer", "seller", "admin"];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({ success: false, message: "Invalid role" });
    }

    const result = await db
      .collection("user")
      .findOneAndUpdate(
        buildUserQuery(id),
        { $set: { role, updatedAt: new Date() } },
        { returnDocument: "after", projection: { password: 0 } }
      );

    const updated = result?.value ?? result;
    if (!updated) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.status(200).json({ success: true, user: updated, data: updated });
  } catch (error) {
    next(error);
  }
}

export async function toggleUserBlock(req, res, next) {
  try {
    const db = getDB();
    const { id } = req.params;
    const { isBlocked } = req.body;

    if (typeof isBlocked !== "boolean") {
      return res.status(400).json({ success: false, message: "isBlocked must be boolean" });
    }

    const result = await db
      .collection("user")
      .findOneAndUpdate(
        buildUserQuery(id),
        {
          $set: {
            isBlocked,
            status: isBlocked ? "blocked" : "active",
            updatedAt: new Date(),
          },
        },
        { returnDocument: "after", projection: { password: 0 } }
      );

    const updated = result?.value ?? result;
    if (!updated) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.status(200).json({ success: true, user: updated, data: updated });
  } catch (error) {
    next(error);
  }
}