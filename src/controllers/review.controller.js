import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

async function recalculateProductRating(db, productId, productOid) {
  const matchFilter = productOid
    ? { productId: { $in: [String(productId), productOid] } }
    : { productId: String(productId) };

  const stats = await db
    .collection("reviews")
    .aggregate([
      { $match: matchFilter },
      {
        $group: {
          _id: null,
          avgRating: { $avg: "$rating" },
          count: { $sum: 1 },
        },
      },
    ])
    .toArray();

  const averageRating = stats[0] ? Number(stats[0].avgRating.toFixed(1)) : 0;
  const reviewCount = stats[0]?.count || 0;

  if (productOid) {
    await db
      .collection("products")
      .updateOne(
        { _id: productOid },
        { $set: { averageRating, reviewCount, updatedAt: new Date() } }
      );
  }

  return { averageRating, reviewCount };
}

export async function listProductReviews(req, res, next) {
  try {
    const db = getDB();
    const { productId } = req.params;

    const filter = ObjectId.isValid(productId)
      ? { productId: { $in: [String(productId), new ObjectId(productId)] } }
      : { productId: String(productId) };

    const reviews = await db
      .collection("reviews")
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({ success: true, data: reviews, reviews });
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
    const product = await db.collection("products").findOne({ _id: productOid });

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    if (String(product.sellerId || "") === String(req.user.id || "")) {
      return res.status(403).json({
        success: false,
        message: "Sellers cannot review their own products",
      });
    }

    const hasPurchased = await db.collection("orders").findOne({
      $and: [
        { $or: [{ buyerId: req.user.id }, { userId: req.user.id }] },
        {
          $or: [
            { status: { $in: ["paid", "Paid", "completed"] } },
            { paymentStatus: { $in: ["paid", "Paid", "completed"] } },
          ],
        },
        {
          $or: [
            { "items.productId": productOid },
            { "items.productId": String(productId) },
          ],
        },
      ],
    });

    if (!hasPurchased) {
      return res.status(403).json({
        success: false,
        message: "Only buyers who purchased this product can review",
      });
    }

    const now = new Date();
    const reviewFilter = {
      productId: { $in: [String(productId), productOid] },
      $or: [{ buyerId: req.user.id }, { userId: req.user.id }],
    };

    const existing = await db.collection("reviews").findOne(reviewFilter);
    const trimmedComment = String(comment).trim();
    const authorName = req.user.name || "Verified Buyer";

    if (existing) {
      await db.collection("reviews").updateOne(
        { _id: existing._id },
        {
          $set: {
            rating: numericRating,
            comment: trimmedComment,
            buyerName: authorName,
            author: authorName,
            updatedAt: now,
          },
        }
      );
    } else {
      await db.collection("reviews").insertOne({
        productId: productOid,
        buyerId: req.user.id,
        userId: req.user.id,
        buyerName: authorName,
        author: authorName,
        rating: numericRating,
        comment: trimmedComment,
        createdAt: now,
        updatedAt: now,
      });
    }

    const savedReview = await db.collection("reviews").findOne(reviewFilter);
    const stats = await recalculateProductRating(db, productId, productOid);

    res.status(200).json({
      success: true,
      review: savedReview,
      data: { ...stats, review: savedReview },
    });
  } catch (error) {
    next(error);
  }
}

export async function updateReviewById(req, res, next) {
  try {
    const db = getDB();
    const { reviewId } = req.params;
    const { rating, comment } = req.body;

    if (!ObjectId.isValid(reviewId)) {
      return res.status(400).json({ success: false, message: "Invalid review ID" });
    }

    const review = await db
      .collection("reviews")
      .findOne({ _id: new ObjectId(reviewId) });

    if (!review) {
      return res.status(404).json({ success: false, message: "Review not found" });
    }

    const ownerId = review.buyerId || review.userId;
    if (String(ownerId) !== String(req.user.id) && req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }

    const updates = { updatedAt: new Date() };
    if (rating !== undefined) {
      const numericRating = Number(rating);
      if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
        return res.status(400).json({ success: false, message: "Rating must be 1 to 5" });
      }
      updates.rating = numericRating;
    }
    if (comment !== undefined) {
      updates.comment = String(comment).trim();
    }

    await db
      .collection("reviews")
      .updateOne({ _id: review._id }, { $set: updates });

    const updatedReview = await db.collection("reviews").findOne({ _id: review._id });
    const productIdStr = String(review.productId);
    const productOid = ObjectId.isValid(productIdStr) ? new ObjectId(productIdStr) : null;
    await recalculateProductRating(db, productIdStr, productOid);

    res.status(200).json({ success: true, review: updatedReview, data: updatedReview });
  } catch (error) {
    next(error);
  }
}

export async function deleteReviewById(req, res, next) {
  try {
    const db = getDB();
    const { reviewId } = req.params;

    if (!ObjectId.isValid(reviewId)) {
      return res.status(400).json({ success: false, message: "Invalid review ID" });
    }

    const review = await db
      .collection("reviews")
      .findOne({ _id: new ObjectId(reviewId) });

    if (!review) {
      return res.status(404).json({ success: false, message: "Review not found" });
    }

    const ownerId = review.buyerId || review.userId;
    if (String(ownerId) !== String(req.user.id) && req.user.role !== "admin") {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }

    await db.collection("reviews").deleteOne({ _id: review._id });

    const productIdStr = String(review.productId);
    const productOid = ObjectId.isValid(productIdStr) ? new ObjectId(productIdStr) : null;
    await recalculateProductRating(db, productIdStr, productOid);

    res.status(200).json({ success: true, message: "Review deleted" });
  } catch (error) {
    next(error);
  }
}