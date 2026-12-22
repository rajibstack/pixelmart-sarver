import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

function buildProductIdMatch(productId) {
  const raw = String(productId || "");
  if (ObjectId.isValid(raw)) {
    return { $in: [new ObjectId(raw), raw] };
  }
  return raw;
}

export async function getCart(req, res, next) {
  try {
    const db = getDB();
    const cart = await db.collection("cart").findOne({ userId: req.user.id });

    res.status(200).json({
      success: true,
      data: cart || { userId: req.user.id, items: [] },
    });
  } catch (error) {
    next(error);
  }
}

export async function addToCart(req, res, next) {
  try {
    const db = getDB();
    const { productId } = req.body;

    if (!ObjectId.isValid(productId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid product ID" });
    }

    const product = await db.collection("products").findOne({
      _id: new ObjectId(productId),
      status: { $regex: /^approved$/i },
    });

    if (!product) {
      return res
        .status(404)
        .json({ success: false, message: "Product not found" });
    }

    const existingCart = await db
      .collection("cart")
      .findOne({ userId: req.user.id });
    const alreadyInCart = existingCart?.items?.some(
      (item) => String(item.productId) === String(product._id),
    );

    if (alreadyInCart) {
      return res.status(200).json({
        success: true,
        data: existingCart,
      });
    }

    const effectivePrice =
      typeof product.discountPrice === "number" &&
      product.discountPrice > 0 &&
      product.discountPrice < Number(product.price || 0)
        ? product.discountPrice
        : Number(product.price || 0);

    const newItem = {
      productId: product._id,
      title: product.title,
      slug: product.slug,
      price: effectivePrice,
      thumbnail: product.thumbnail || "",
      sellerId: product.sellerId,
    };

    const now = new Date();
    const result = await db.collection("cart").findOneAndUpdate(
      { userId: req.user.id },
      {
        $setOnInsert: { userId: req.user.id, createdAt: now },
        $push: { items: newItem },
        $set: { updatedAt: now },
      },
      { upsert: true, returnDocument: "after" },
    );

    const updatedCart = result?.value ?? result;

    res.status(200).json({ success: true, data: updatedCart });
  } catch (error) {
    next(error);
  }
}

export async function removeFromCart(req, res, next) {
  try {
    const db = getDB();
    const { productId } = req.params;

    if (!ObjectId.isValid(productId)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid product ID" });
    }

    const result = await db.collection("cart").findOneAndUpdate(
      { userId: req.user.id },
      {
        $pull: { items: { productId: buildProductIdMatch(productId) } },
        $set: { updatedAt: new Date() },
      },
      { returnDocument: "after" },
    );

    const updatedCart = result?.value ?? result;

    res.status(200).json({
      success: true,
      data: updatedCart || { userId: req.user.id, items: [] },
    });
  } catch (error) {
    next(error);
  }
}