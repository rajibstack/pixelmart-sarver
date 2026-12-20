import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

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
      db.collection("products").countDocuments({ status: "pending" }),
      db.collection("orders").countDocuments({ status: "paid" }),
      db
        .collection("orders")
        .aggregate([
          { $match: { status: "paid" } },
          { $group: { _id: null, totalRevenue: { $sum: "$totalAmount" } } },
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
        totalRevenue: revenueResult[0]?.totalRevenue || 0,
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
    const filter = status && status !== "all" ? { status } : {};

    const products = await db
      .collection("products")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({ success: true, data: products });
  } catch (error) {
    next(error);
  }
}

export async function moderateProduct(req, res, next) {
  try {
    const db = getDB();
    const { id } = req.params;
    const { status } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid product ID" });
    }

    const allowedStatuses = ["approved", "rejected", "pending"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid status" });
    }

    const result = await db
      .collection("products")
      .findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: { status, updatedAt: new Date() } },
        { returnDocument: "after" }
      );

    if (!result) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function listAllUsers(req, res, next) {
  try {
    const db = getDB();
    const users = await db
      .collection("user")
      .find(
        {},
        {
          projection: {
            password: 0,
          },
        }
      )
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({ success: true, data: users });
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

    const query = ObjectId.isValid(id)
      ? { $or: [{ _id: new ObjectId(id) }, { id }] }
      : { id };

    const result = await db
      .collection("user")
      .findOneAndUpdate(
        query,
        { $set: { role, updatedAt: new Date() } },
        { returnDocument: "after", projection: { password: 0 } }
      );

    if (!result) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.status(200).json({ success: true, data: result });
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

    const query = ObjectId.isValid(id)
      ? { $or: [{ _id: new ObjectId(id) }, { id }] }
      : { id };

    const result = await db
      .collection("user")
      .findOneAndUpdate(
        query,
        { $set: { isBlocked, updatedAt: new Date() } },
        { returnDocument: "after", projection: { password: 0 } }
      );

    if (!result) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}