import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

export async function listBuyerProductUpdates(req, res, next) {
  try {
    const db = getDB();
    const buyerId = String(req.user.id);

    const notifications = await db
      .collection("product_update_notifications")
      .find({ buyerId })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();

    const unreadCount = notifications.filter((n) => !n.isRead).length;

    res.set("Cache-Control", "no-store");
    res.status(200).json({
      success: true,
      unreadCount,
      updates: notifications,
      data: notifications,
    });
  } catch (error) {
    next(error);
  }
}

export async function markBuyerUpdateRead(req, res, next) {
  try {
    const db = getDB();
    const { notificationId } = req.params;
    const buyerId = String(req.user.id);

    if (!ObjectId.isValid(notificationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notification ID",
      });
    }

    const result = await db
      .collection("product_update_notifications")
      .findOneAndUpdate(
        { _id: new ObjectId(notificationId), buyerId },
        { $set: { isRead: true, readAt: new Date() } },
        { returnDocument: "after" }
      );

    const updated = result?.value ?? result;
    if (!updated) {
      return res.status(404).json({
        success: false,
        message: "Notification not found",
      });
    }

    res.status(200).json({
      success: true,
      notification: updated,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

export async function markAllBuyerUpdatesRead(req, res, next) {
  try {
    const db = getDB();
    const buyerId = String(req.user.id);

    await db
      .collection("product_update_notifications")
      .updateMany(
        { buyerId, isRead: false },
        { $set: { isRead: true, readAt: new Date() } }
      );

    res.status(200).json({
      success: true,
      message: "All update notifications marked as read",
    });
  } catch (error) {
    next(error);
  }
}