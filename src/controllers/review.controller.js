import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

export async function listProductReviews(req, res, next) {
  try {
    const db = getDB();
    const { productId } = req.params;

    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product ID" });
    }

    const reviews = await db
      .collection("reviews")
      .find({ productId: new ObjectId(productId) })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({ success: true, data: reviews });
  } catch (error) {
    next(error);
  }
}

export async function upsertReview(req, res, next) {
  try {
    const db = getDB();
    const { productId } = req.params;
    const { rating, comment = "" } = req.body;

    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product ID" });
    }

    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ success: false, message: "Rating must be 1 to 5" });
    }

    const productOid = new ObjectId(productId);
    const hasPurchased = await db.collection("orders").findOne({
      buyerId: req.user.id,
      status: "paid",
      "items.productId": productOid,
    });

    if (!hasPurchased) {
      return res.status(403).json({
        success: false,
        message: "Only buyers who purchased this product can review",
      });
    }

    const now = new Date();
    await db.collection("reviews").updateOne(
      { productId: productOid, buyerId: req.user.id },
      {
        $set: {
          rating: numericRating,
          comment: String(comment).trim(),
          buyerName: req.user.name,
          updatedAt: now,
        },
        $setOnInsert: {
          productId: productOid,
          buyerId: req.user.id,
          createdAt: now,
        },
      },
      { upsert: true }
    );

    const stats = await db
      .collection("reviews")
      .aggregate([
        { $match: { productId: productOid } },
        {
          $group: {
            _id: "$productId",
            avgRating: { $avg: "$rating" },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray();

    const averageRating = stats[0] ? Number(stats[0].avgRating.toFixed(1)) : 0;
    const reviewCount = stats[0]?.count || 0;

    await db
      .collection("products")
      .updateOne(
        { _id: productOid },
        { $set: { averageRating, reviewCount, updatedAt: now } }
      );

    res.status(200).json({
      success: true,
      data: { averageRating, reviewCount },
    });
  } catch (error) {
    next(error);
  }
}