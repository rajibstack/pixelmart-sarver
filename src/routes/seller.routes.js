import express from "express";
import { ObjectId } from "mongodb";
import { connectDB, getDB } from "../config/db.js";
import { verifyToken } from "../middlewares/auth.middleware.js";
import { checkBlocked, verifySeller } from "../middlewares/role.middleware.js";
import { requireOwner } from "../middlewares/owner.middleware.js";
import { updateProduct } from "../controllers/product.controller.js";

const router = express.Router();

function resolveDB() {
  try {
    return Promise.resolve(getDB());
  } catch {
    return connectDB();
  }
}

function isPaidOrderDoc(order) {
  const status = String(order?.status || "").toLowerCase();
  const paymentStatus = String(order?.paymentStatus || "").toLowerCase();
  return (
    status === "paid" ||
    status === "completed" ||
    paymentStatus === "paid" ||
    paymentStatus === "completed"
  );
}

router.use(verifyToken, checkBlocked, verifySeller);

router.get("/dashboard", async (req, res) => {
  try {
    const db = await resolveDB();
    const sellerId = String(req.user.id);

    const products = await db
      .collection("products")
      .find({ sellerId })
      .toArray();

    const totalProducts = products.length;
    const approvedProducts = products.filter((p) => p.status === "Approved").length;
    const pendingProducts = products.filter((p) => p.status === "Pending").length;
    const rejectedProducts = products.filter((p) => p.status === "Rejected").length;

    const orders = await db
      .collection("orders")
      .find({
        $and: [
          { $or: [{ sellerId }, { "items.sellerId": sellerId }] },
          {
            $or: [
              { status: { $in: ["paid", "Paid", "completed"] } },
              { paymentStatus: { $in: ["paid", "Paid", "completed"] } },
            ],
          },
        ],
      })
      .toArray();

    let totalSales = 0;
    let grossRevenue = 0;
    let estimatedEarnings = 0;
    const monthlyMap = new Map();

    for (const order of orders) {
      if (!isPaidOrderDoc(order)) continue;
      const dateRef = order.paidAt || order.createdAt;
      const monthKey = dateRef
        ? new Date(dateRef).toISOString().slice(0, 7)
        : "unknown";

      if (Array.isArray(order.items) && order.items.length > 0) {
        for (const item of order.items) {
          if (String(item.sellerId) !== sellerId) continue;
          const price = Number(item.price || 0);
          const fee =
            typeof item.platformFee === "number"
              ? item.platformFee
              : Number((price * 0.1).toFixed(2));
          const share =
            typeof item.sellerShare === "number"
              ? item.sellerShare
              : Number((price - fee).toFixed(2));

          totalSales += 1;
          grossRevenue += price;
          estimatedEarnings += share;

          if (monthKey !== "unknown") {
            monthlyMap.set(
              monthKey,
              Number(((monthlyMap.get(monthKey) || 0) + share).toFixed(2))
            );
          }
        }
      } else if (String(order.sellerId) === sellerId) {
        const price = Number(order.amount ?? order.totalAmount ?? 0);
        const share = Number((price * 0.9).toFixed(2));

        totalSales += 1;
        grossRevenue += price;
        estimatedEarnings += share;

        if (monthKey !== "unknown") {
          monthlyMap.set(
            monthKey,
            Number(((monthlyMap.get(monthKey) || 0) + share).toFixed(2))
          );
        }
      }
    }

    const rated = products.filter((p) => Number(p.rating || 0) > 0);
    const averageRating =
      rated.length > 0
        ? rated.reduce((sum, p) => sum + Number(p.rating || 0), 0) / rated.length
        : 0;

    const topProducts = [...products]
      .sort((a, b) => Number(b.totalSales || 0) - Number(a.totalSales || 0))
      .slice(0, 5);

    const monthlySeries = [...monthlyMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-6)
      .map(([month, earnings]) => ({ month, earnings }));

    return res.json({
      stats: {
        totalProducts,
        approvedProducts,
        pendingProducts,
        rejectedProducts,
        totalSales,
        grossRevenue: Number(grossRevenue.toFixed(2)),
        estimatedEarnings: Number(estimatedEarnings.toFixed(2)),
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

router.patch(
  "/products/:id",
  requireOwner("products", "sellerId", "id"),
  updateProduct
);

router.patch(
  "/products/:id/archive",
  requireOwner("products", "sellerId", "id"),
  async (req, res) => {
    try {
      const { id } = req.params;
      if (!ObjectId.isValid(id)) {
        return res.status(400).json({ message: "Invalid product ID." });
      }

      const db = await resolveDB();
      const filter =
        req.user.role === "admin"
          ? { _id: new ObjectId(id) }
          : { _id: new ObjectId(id), sellerId: req.user.id };

      const result = await db.collection("products").findOneAndUpdate(
        filter,
        {
          $set: {
            status: "Archived",
            archivedAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { returnDocument: "after" }
      );

      const updated = result?.value ?? result;
      if (!updated) {
        return res.status(404).json({ message: "Product not found." });
      }

      return res.json({ success: true, product: updated, message: "Product archived." });
    } catch {
      return res.status(500).json({ message: "Failed to archive product." });
    }
  }
);

router.delete(
  "/products/:id",
  requireOwner("products", "sellerId", "id"),
  async (req, res) => {
    try {
      const db = await resolveDB();
      const filter =
        req.user.role === "admin"
          ? { _id: new ObjectId(req.params.id) }
          : { _id: new ObjectId(req.params.id), sellerId: req.user.id };

      const result = await db.collection("products").deleteOne(filter);
      if (!result.deletedCount) {
        return res.status(404).json({ message: "Product not found." });
      }
      return res.json({ message: "Product deleted." });
    } catch {
      return res.status(500).json({ message: "Failed to delete product." });
    }
  }
);

router.get("/sales", async (req, res) => {
  try {
    const db = await resolveDB();
    const sellerId = String(req.user.id);

    const orders = await db
      .collection("orders")
      .find({
        $and: [
          { $or: [{ sellerId }, { "items.sellerId": sellerId }] },
          {
            $or: [
              { status: { $in: ["paid", "Paid", "completed"] } },
              { paymentStatus: { $in: ["paid", "Paid", "completed"] } },
            ],
          },
        ],
      })
      .sort({ createdAt: -1 })
      .toArray();

    const sales = [];
    let gmv = 0;
    let platformFeeTotal = 0;
    let netEarnings = 0;

    for (const order of orders) {
      if (!isPaidOrderDoc(order)) continue;
      const orderIdStr = order.orderId || String(order._id);
      const paymentStatus = order.paymentStatus || order.status || "paid";
      const date = order.paidAt || order.createdAt || null;

      if (Array.isArray(order.items) && order.items.length > 0) {
        for (const item of order.items) {
          if (String(item.sellerId) !== sellerId) continue;
          const price = Number(item.price || 0);
          const fee =
            typeof item.platformFee === "number"
              ? item.platformFee
              : Number((price * 0.1).toFixed(2));
          const share =
            typeof item.sellerShare === "number"
              ? item.sellerShare
              : Number((price - fee).toFixed(2));

          gmv += price;
          platformFeeTotal += fee;
          netEarnings += share;

          sales.push({
            _id: `${order._id}_${item.productId}`,
            orderId: orderIdStr,
            productId: String(item.productId || ""),
            productTitle: item.title || "Digital Asset",
            title: item.title || "Digital Asset",
            buyerEmail: order.buyerEmail || "",
            price,
            amount: price,
            platformFee: fee,
            sellerShare: share,
            paymentStatus,
            date,
          });
        }
      } else if (String(order.sellerId) === sellerId) {
        const price = Number(order.amount ?? order.totalAmount ?? 0);
        const fee = Number((price * 0.1).toFixed(2));
        const share = Number((price - fee).toFixed(2));

        gmv += price;
        platformFeeTotal += fee;
        netEarnings += share;

        sales.push({
          _id: String(order._id),
          orderId: orderIdStr,
          productId: String(order.productId || ""),
          productTitle: order.productTitle || order.title || "Digital Asset",
          title: order.productTitle || order.title || "Digital Asset",
          buyerEmail: order.buyerEmail || "",
          price,
          amount: price,
          platformFee: fee,
          sellerShare: share,
          paymentStatus,
          date,
        });
      }
    }

    return res.json({
      summary: {
        totalOrders: sales.length,
        gmv: Number(gmv.toFixed(2)),
        platformFeeTotal: Number(platformFeeTotal.toFixed(2)),
        netEarnings: Number(netEarnings.toFixed(2)),
      },
      sales,
    });
  } catch {
    return res.status(500).json({ message: "Failed to load sales records." });
  }
});

export default router;