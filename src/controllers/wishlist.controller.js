import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

export async function getWishlist(req, res, next) {
  try {
    const db = getDB();
    const items = await db
      .collection("wishlist")
      .aggregate([
        { $match: { userId: req.user.id } },
        {
          $lookup: {
            from: "products",
            localField: "productId",
            foreignField: "_id",
            as: "product",
          },
        },
        { $unwind: "$product" },
        {
          $match: {
            "product.status": { $regex: /^approved$/i },
          },
        },
        { $sort: { createdAt: -1 } },
      ])
      .toArray();

    res.status(200).json({ success: true, data: items });
  } catch (error) {
    next(error);
  }
}

export async function toggleWishlist(req, res, next) {
  try {
    const db = getDB();
    const { productId } = req.body;

    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product ID" });
    }

    const oid = new ObjectId(productId);
    const existing = await db
      .collection("wishlist")
      .findOne({ userId: req.user.id, productId: oid });

    if (existing) {
      await db.collection("wishlist").deleteOne({ _id: existing._id });
      return res.status(200).json({ success: true, wishlisted: false });
    }

    const product = await db.collection("products").findOne({
      _id: oid,
      status: { $regex: /^approved$/i },
    });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Approved product not found",
      });
    }

    await db.collection("wishlist").updateOne(
      { userId: req.user.id, productId: oid },
      {
        $setOnInsert: {
          userId: req.user.id,
          productId: oid,
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );

    res.status(201).json({ success: true, wishlisted: true });
  } catch (error) {
    next(error);
  }
}