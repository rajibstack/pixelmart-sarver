import express from "express";
import { ObjectId } from "mongodb";
import { connectDB, getDB } from "../config/db.js";
import { getAuth } from "../config/auth.js";

const router = express.Router();

function resolveDB() {
  try {
    return Promise.resolve(getDB());
  } catch {
    return connectDB();
  }
}

async function requireSeller(req, res, next) {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({ headers: req.headers });
    if (!session?.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    if (session.user.role !== "seller") {
      return res.status(403).json({ message: "Forbidden: Seller access required" });
    }
    req.user = session.user;
    next();
  } catch {
    return res.status(401).json({ message: "Unauthorized" });
  }
}

router.use(requireSeller);

router.get("/dashboard", async (req, res) => {
  try {
    const db = await resolveDB();
    const products = await db
      .collection("products")
      .find({ sellerId: req.user.id })
      .toArray();

    const totalProducts = products.length;
    const approvedProducts = products.filter((p) => p.status === "Approved").length;
    const pendingProducts = products.filter((p) => p.status === "Pending").length;
    const rejectedProducts = products.filter((p) => p.status === "Rejected").length;

    const totalSales = products.reduce((sum, p) => sum + Number(p.totalSales || 0), 0);
    const grossRevenue = products.reduce(
      (sum, p) => sum + Number(p.discountPrice ?? p.price ?? 0) * Number(p.totalSales || 0),
      0
    );
    const estimatedEarnings = grossRevenue * 0.9;

    const rated = products.filter((p) => Number(p.rating || 0) > 0);
    const averageRating =
      rated.length > 0
        ? rated.reduce((sum, p) => sum + Number(p.rating || 0), 0) / rated.length
        : 0;

    const topProducts = [...products]
      .sort((a, b) => Number(b.totalSales || 0) - Number(a.totalSales || 0))
      .slice(0, 5);

    const monthlySeries = await db
      .collection("orders")
      .aggregate([
        { $match: { sellerId: req.user.id, paymentStatus: "paid" } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
            earnings: { $sum: { $multiply: ["$amount", 0.9] } },
          },
        },
        { $sort: { _id: 1 } },
        { $limit: 6 },
        { $project: { _id: 0, month: "$_id", earnings: { $round: ["$earnings", 2] } } },
      ])
      .toArray();

    return res.json({
      stats: {
        totalProducts,
        approvedProducts,
        pendingProducts,
        rejectedProducts,
        totalSales,
        estimatedEarnings,
        averageRating,
      },
      monthlySeries,
      topProducts,
    });
  } catch {
    return res.status(500).json({ message: "Failed to load seller dashboard." });
  }
});

router.get("/products", async (req, res) => {
  try {
    const db = await resolveDB();
    const products = await db
      .collection("products")
      .find({ sellerId: req.user.id })
      .sort({ createdAt: -1 })
      .toArray();
    return res.json({ products });
  } catch {
    return res.status(500).json({ message: "Failed to load seller products." });
  }
});

router.post("/products", async (req, res) => {
  try {
    const {
      title,
      category,
      shortDescription,
      description,
      thumbnail,
      previewImages,
      fileStorageKey,
      fileType,
      fileSizeMb,
      price,
      discountPrice,
      tags,
    } = req.body;

    if (
      !title?.trim() ||
      !shortDescription?.trim() ||
      !description?.trim() ||
      !thumbnail?.trim() ||
      !fileStorageKey?.trim()
    ) {
      return res.status(400).json({ message: "Required product fields are missing." });
    }

    const doc = {
      sellerId: req.user.id,
      sellerName: req.user.name || "Seller",
      title: title.trim(),
      category: category || "UI Kits",
      shortDescription: shortDescription.trim(),
      description: description.trim(),
      thumbnail: thumbnail.trim(),
      previewImages: Array.isArray(previewImages) ? previewImages : [],
      fileStorageKey: fileStorageKey.trim(),
      fileType: fileType || "ZIP",
      fileSizeMb: Number(fileSizeMb || 0),
      price: Number(price),
      discountPrice: discountPrice ? Number(discountPrice) : null,
      tags: Array.isArray(tags) ? tags : [],
      status: "Pending",
      featured: false,
      totalSales: 0,
      rating: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const db = await resolveDB();
    const result = await db.collection("products").insertOne(doc);
    return res.status(201).json({ product: { _id: result.insertedId, ...doc } });
  } catch {
    return res.status(500).json({ message: "Failed to submit product." });
  }
});

router.delete("/products/:id", async (req, res) => {
  try {
    const db = await resolveDB();
    const filter = {
      _id: new ObjectId(req.params.id),
      sellerId: req.user.id,
    };
    const result = await db.collection("products").deleteOne(filter);
    if (!result.deletedCount) {
      return res.status(404).json({ message: "Product not found." });
    }
    return res.json({ message: "Product deleted." });
  } catch {
    return res.status(500).json({ message: "Failed to delete product." });
  }
});

router.get("/sales", async (req, res) => {
  try {
    const db = await resolveDB();
    const sales = await db
      .collection("orders")
      .find({
        sellerId: req.user.id,
        paymentStatus: { $in: ["paid", "Paid", "completed"] },
      })
      .sort({ createdAt: -1 })
      .toArray();

    return res.json({ sales });
  } catch {
    return res.status(500).json({ message: "Failed to load sales records." });
  }
});

export default router;