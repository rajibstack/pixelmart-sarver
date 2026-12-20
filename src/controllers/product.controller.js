import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import { toSlug } from "../utils/slug.js";

export async function listProducts(req, res, next) {
  try {
    const db = getDB();
    const {
      q,
      category,
      minPrice,
      maxPrice,
      sort = "newest",
      page = 1,
      limit = 12,
    } = req.query;

    const filter = { status: "approved" };

    if (category && category !== "all") {
      filter.category = category;
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.price = {};
      if (minPrice !== undefined && minPrice !== "") {
        filter.price.$gte = Number(minPrice);
      }
      if (maxPrice !== undefined && maxPrice !== "") {
        filter.price.$lte = Number(maxPrice);
      }
    }

    if (q && String(q).trim()) {
      filter.$text = { $search: String(q).trim() };
    }

    const sortMap = {
      newest: { createdAt: -1 },
      price_asc: { price: 1 },
      price_desc: { price: -1 },
      rating: { averageRating: -1, createdAt: -1 },
    };

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(1, Number(limit) || 12));
    const skip = (pageNum - 1) * limitNum;

    const collection = db.collection("products");
    const [items, total] = await Promise.all([
      collection
        .find(filter)
        .sort(sortMap[sort] || sortMap.newest)
        .skip(skip)
        .limit(limitNum)
        .toArray(),
      collection.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      data: items,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function getProductBySlug(req, res, next) {
  try {
    const db = getDB();
    const { slug } = req.params;

    const product = await db.collection("products").findOne({ slug });

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      data: product,
    });
  } catch (error) {
    next(error);
  }
}

export async function createProduct(req, res, next) {
  try {
    const db = getDB();
    const {
      title,
      description,
      category,
      price,
      thumbnail,
      previewImages = [],
      tags = [],
      fileUrl,
    } = req.body;

    if (!title || !category || price === undefined) {
      return res.status(400).json({
        success: false,
        message: "Title, category, and price are required",
      });
    }

    const numericPrice = Number(price);
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid price",
      });
    }

    const baseSlug = toSlug(title);
    const existing = await db.collection("products").findOne({ slug: baseSlug });
    const slug = existing ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;

    const now = new Date();
    const doc = {
      title: String(title).trim(),
      slug,
      description: String(description || "").trim(),
      category: String(category).trim(),
      price: numericPrice,
      thumbnail: thumbnail || "",
      previewImages: Array.isArray(previewImages) ? previewImages : [],
      tags: Array.isArray(tags) ? tags : [],
      fileUrl: fileUrl || "",
      sellerId: req.user.id,
      sellerName: req.user.name,
      status: "pending",
      averageRating: 0,
      reviewCount: 0,
      salesCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const result = await db.collection("products").insertOne(doc);

    res.status(201).json({
      success: true,
      data: { _id: result.insertedId, ...doc },
    });
  } catch (error) {
    next(error);
  }
}

export async function updateProduct(req, res, next) {
  try {
    const db = getDB();
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const allowedFields = [
      "title",
      "description",
      "category",
      "price",
      "thumbnail",
      "previewImages",
      "tags",
      "fileUrl",
    ];

    const updates = {};
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        updates[key] = key === "price" ? Number(req.body[key]) : req.body[key];
      }
    }

    if (updates.price !== undefined && (Number.isNaN(updates.price) || updates.price < 0)) {
      return res.status(400).json({
        success: false,
        message: "Invalid price",
      });
    }

    if (req.user.role !== "admin") {
      updates.status = "pending";
    }
    updates.updatedAt = new Date();

    const result = await db
      .collection("products")
      .findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: updates },
        { returnDocument: "after" }
      );

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    next(error);
  }
}

export async function deleteProduct(req, res, next) {
  try {
    const db = getDB();
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid product ID",
      });
    }

    const result = await db
      .collection("products")
      .deleteOne({ _id: new ObjectId(id) });

    if (result.deletedCount === 0) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Product deleted",
    });
  } catch (error) {
    next(error);
  }
}

export async function listSellerProducts(req, res, next) {
  try {
    const db = getDB();
    const items = await db
      .collection("products")
      .find({ sellerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({
      success: true,
      data: items,
    });
  } catch (error) {
    next(error);
  }
}