import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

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
      return res.status(400).json({ success: false, message: "Invalid product ID" });
    }

    const product = await db.collection("products").findOne({
      _id: new ObjectId(productId),
      status: { $regex: /^approved$/i },
    });

    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found" });
    }

    const existingCart = await db.collection("cart").findOne({ userId: req.user.id });
    const alreadyInCart = existingCart?.items?.some(
      (item) => String(item.productId) === String(product._id)
    );

    if (alreadyInCart) {
      return res.status(200).json({
        success: true,
        data: existingCart,
      });
    }

    const effectivePrice =
      typeof product.discountPrice === "number" && product.discountPrice > 0
        ? product.discountPrice
        : product.price;

    const newItem = {
      productId: product._id,
      title: product.title,
      slug: product.slug,
      price: effectivePrice,
      thumbnail: product.thumbnail || "",
      sellerId: product.sellerId,
    };

    const result = await db.collection("cart").findOneAndUpdate(
      { userId: req.user.id },
      {
        $setOnInsert: { userId: req.user.id, createdAt: new Date() },
        $push: { items: newItem },
        $set: { updatedAt: new Date() },
      },
      { upsert: true, returnDocument: "after" }
    );

    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
}

export async function removeFromCart(req, res, next) {
  try {
    const db = getDB();
    const { productId } = req.params;

    if (!ObjectId.isValid(productId)) {
      return res.status(400).json({ success: false, message: "Invalid product ID" });
    }

    const result = await db.collection("cart").findOneAndUpdate(
      { userId: req.user.id },
      {
        $pull: { items: { productId: new ObjectId(productId) } },
        $set: { updatedAt: new Date() },
      },
      { returnDocument: "after" }
    );

    res.status(200).json({
      success: true,
      data: result || { userId: req.user.id, items: [] },
    });
  } catch (error) {
    next(error);
  }
}