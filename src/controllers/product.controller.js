import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import { toSlug } from "../utils/slug.js";

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildUserMatch(rawId) {
  const value = String(rawId || "");
  if (!value) return null;
  if (ObjectId.isValid(value)) {
    return { $or: [{ _id: new ObjectId(value) }, { _id: value }, { id: value }] };
  }
  return { $or: [{ _id: value }, { id: value }] };
}

function bumpSemver(currentVersion = "1.0.0") {
  const parts = String(currentVersion || "1.0.0")
    .split(".")
    .map((n) => Number.parseInt(n, 10));
  const major = Number.isFinite(parts[0]) ? parts[0] : 1;
  const minor = Number.isFinite(parts[1]) ? parts[1] : 0;
  const patch = Number.isFinite(parts[2]) ? parts[2] : 0;
  return `${major}.${minor}.${patch + 1}`;
}

async function createBuyerUpdateNotifications(db, product, updateEntry) {
  const productIdStr = String(product._id);
  const candidateProductIds = ObjectId.isValid(productIdStr)
    ? [productIdStr, new ObjectId(productIdStr)]
    : [productIdStr];

  const paidValues = [
    "paid",
    "completed",
    "succeeded",
    "Paid",
    "Completed",
    "PAID",
    "COMPLETED",
  ];

  const orders = await db
    .collection("orders")
    .find({
      $and: [
        {
          $or: [
            { status: { $in: paidValues } },
            { paymentStatus: { $in: paidValues } },
          ],
        },
        {
          $or: [
            { productId: { $in: candidateProductIds } },
            { "items.productId": { $in: candidateProductIds } },
          ],
        },
      ],
    })
    .project({ buyerId: 1, userId: 1, customerId: 1 })
    .toArray()
    .catch(() => []);

  const buyerIds = [
    ...new Set(
      orders
        .map((o) => String(o?.buyerId || o?.userId || o?.customerId || "").trim())
        .filter(Boolean)
    ),
  ];

  if (buyerIds.length === 0) return 0;

  const now = new Date();
  const docs = buyerIds.map((buyerId) => ({
    buyerId,
    productId: productIdStr,
    productTitle: product.title || "Purchased Product",
    productSlug: product.slug || productIdStr,
    thumbnail: product.thumbnail || "",
    version: updateEntry.version,
    summary: updateEntry.summary,
    fileUrl: updateEntry.fileUrl || product.fileUrl || "",
    fileStorageKey: updateEntry.fileStorageKey || product.fileStorageKey || "",
    isRead: false,
    createdAt: now,
    readAt: null,
  }));

  await db.collection("product_update_notifications").insertMany(docs);
  return docs.length;
}

async function attachSellerImages(db, products) {
  if (!Array.isArray(products) || products.length === 0) return products;

  const sellerIds = [
    ...new Set(
      products
        .map((p) => String(p?.sellerId || p?.seller?._id || p?.seller?.id || ""))
        .filter(Boolean)
    ),
  ];

  if (sellerIds.length === 0) return products;

  const oidList = sellerIds
    .filter((id) => ObjectId.isValid(id))
    .map((id) => new ObjectId(id));

  const users = await db
    .collection("user")
    .find(
      {
        $or: [
          { id: { $in: sellerIds } },
          { _id: { $in: sellerIds } },
          ...(oidList.length > 0 ? [{ _id: { $in: oidList } }] : []),
        ],
      },
      {
        projection: {
          _id: 1,
          id: 1,
          name: 1,
          image: 1,
          avatar: 1,
          isVerifiedSeller: 1,
          sellerVerificationStatus: 1,
        },
      }
    )
    .toArray();

  const metaBySellerId = new Map();
  for (const u of users) {
    const meta = {
      image: u?.image || u?.avatar || "",
      isVerifiedSeller: Boolean(
        u?.isVerifiedSeller || u?.sellerVerificationStatus === "verified"
      ),
      sellerVerificationStatus: u?.sellerVerificationStatus || "unverified",
    };
    if (u.id) metaBySellerId.set(String(u.id), meta);
    if (u._id) metaBySellerId.set(String(u._id), meta);
  }

  return products.map((product) => {
    const sid = String(
      product?.sellerId || product?.seller?._id || product?.seller?.id || ""
    );
    const meta = metaBySellerId.get(sid);
    const latestImage =
      meta?.image || product?.sellerImage || product?.seller?.image || "";
    const isVerifiedSeller = Boolean(
      meta?.isVerifiedSeller ??
        product?.isVerifiedSeller ??
        product?.seller?.isVerifiedSeller
    );

    return {
      ...product,
      sellerImage: latestImage,
      isVerifiedSeller,
      sellerVerificationStatus:
        meta?.sellerVerificationStatus ||
        product?.sellerVerificationStatus ||
        (isVerifiedSeller ? "verified" : "unverified"),
      seller: {
        ...(product.seller || {}),
        id: product?.seller?.id || product?.sellerId || "",
        name: product?.seller?.name || product?.sellerName || "Verified Creator",
        image: latestImage,
        isVerifiedSeller,
      },
    };
  });
}

export async function listProducts(req, res, next) {
  try {
    const db = getDB();
    const {
      q,
      category,
      fileType,
      rating,
      minPrice,
      maxPrice,
      sort = "newest",
      page = 1,
      limit = 6,
    } = req.query;

    const andConditions = [{ status: { $regex: /^approved$/i } }];

    if (category && String(category).toLowerCase() !== "all") {
      andConditions.push({
        category: {
          $regex: new RegExp(`^${escapeRegex(String(category).trim())}$`, "i"),
        },
      });
    }

    if (fileType && String(fileType).toLowerCase() !== "all") {
      andConditions.push({
        fileType: {
          $regex: new RegExp(`^${escapeRegex(String(fileType).trim())}$`, "i"),
        },
      });
    }

    if (rating !== undefined && rating !== "") {
      const numericRating = Number(rating);
      if (!Number.isNaN(numericRating)) {
        andConditions.push({
          $or: [
            { averageRating: { $gte: numericRating } },
            { rating: { $gte: numericRating } },
          ],
        });
      }
    }

    const effectivePriceExpr = {
      $cond: [
        {
          $and: [
            { $ne: ["$discountPrice", null] },
            { $gt: ["$discountPrice", 0] },
          ],
        },
        "$discountPrice",
        "$price",
      ],
    };

    const hasMin =
      minPrice !== undefined && minPrice !== "" && !Number.isNaN(Number(minPrice));
    const hasMax =
      maxPrice !== undefined && maxPrice !== "" && !Number.isNaN(Number(maxPrice));

    if (hasMin || hasMax) {
      const priceExprConditions = [];
      if (hasMin) {
        priceExprConditions.push({ $gte: [effectivePriceExpr, Number(minPrice)] });
      }
      if (hasMax) {
        priceExprConditions.push({ $lte: [effectivePriceExpr, Number(maxPrice)] });
      }
      andConditions.push({
        $expr: { $and: priceExprConditions },
      });
    }

    if (q && String(q).trim()) {
      const term = escapeRegex(String(q).trim());
      const regex = new RegExp(term, "i");
      andConditions.push({
        $or: [
          { title: regex },
          { shortDescription: regex },
          { description: regex },
          { sellerName: regex },
          { category: regex },
          { tags: { $elemMatch: { $regex: regex } } },
        ],
      });
    }

    const sortMap = {
      popular: { salesCount: -1, totalSales: -1, createdAt: -1, _id: -1 },
      "best-selling": { salesCount: -1, totalSales: -1, createdAt: -1, _id: -1 },
      newest: { createdAt: -1, _id: -1 },
      price_asc: { effectivePrice: 1, _id: 1 },
      "price-asc": { effectivePrice: 1, _id: 1 },
      price_desc: { effectivePrice: -1, _id: -1 },
      "price-desc": { effectivePrice: -1, _id: -1 },
      rating: { averageRating: -1, rating: -1, createdAt: -1, _id: -1 },
    };

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(limit, 10) || 6));
    const skip = (pageNum - 1) * pageSize;

    const collection = db.collection("products");
    const pipeline = [
      { $match: { $and: andConditions } },
      { $addFields: { effectivePrice: effectivePriceExpr } },
      {
        $facet: {
          products: [
            { $sort: sortMap[sort] || sortMap.newest },
            { $skip: skip },
            { $limit: pageSize },
            { $project: { effectivePrice: 0 } },
          ],
          totalCount: [{ $count: "count" }],
        },
      },
    ];

    const [facetResult] = await collection.aggregate(pipeline).toArray();
    const rawItems = facetResult?.products || [];
    const total = facetResult?.totalCount?.[0]?.count || 0;

    const items = await attachSellerImages(db, rawItems);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));

    res.set("Cache-Control", "no-store");
    res.status(200).json({
      success: true,
      products: items,
      data: items,
      total,
      page: pageNum,
      pageSize,
      totalPages,
      pagination: {
        total,
        page: pageNum,
        pageSize,
        limit: pageSize,
        totalPages,
      },
    });
  } catch (error) {
    next(error);
  }
}

export async function listPublicCreators(req, res, next) {
  try {
    const db = getDB();
    const limit = Math.min(20, Math.max(1, Number(req.query?.limit) || 8));

    const approvedProducts = await db
      .collection("products")
      .find({ status: { $regex: /^approved$/i } })
      .project({ sellerId: 1, sellerName: 1, sellerImage: 1 })
      .toArray();

    const grouped = new Map();
    for (const prod of approvedProducts) {
      const sellerId = String(prod?.sellerId || "");
      const name = String(prod?.sellerName || "Verified Creator").trim();
      const key = sellerId || name.toLowerCase();
      const prev = grouped.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        grouped.set(key, {
          sellerId,
          name,
          image: prod?.sellerImage || "",
          count: 1,
          isVerifiedSeller: false,
        });
      }
    }

    const creatorsList = [...grouped.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);

    const sellerIds = creatorsList.map((c) => c.sellerId).filter(Boolean);
    const oidList = sellerIds
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));

    if (sellerIds.length > 0) {
      const users = await db
        .collection("user")
        .find(
          {
            $or: [
              { id: { $in: sellerIds } },
              { _id: { $in: sellerIds } },
              ...(oidList.length > 0 ? [{ _id: { $in: oidList } }] : []),
            ],
          },
          {
            projection: {
              _id: 1,
              id: 1,
              name: 1,
              image: 1,
              avatar: 1,
              isVerifiedSeller: 1,
              sellerVerificationStatus: 1,
            },
          }
        )
        .toArray();

      const userMap = new Map();
      for (const u of users) {
        if (u.id) userMap.set(String(u.id), u);
        if (u._id) userMap.set(String(u._id), u);
      }

      for (const creator of creatorsList) {
        const u = userMap.get(creator.sellerId);
        if (u) {
          creator.name = u.name || creator.name;
          creator.image = u.image || u.avatar || creator.image || "";
          creator.isVerifiedSeller = Boolean(
            u.isVerifiedSeller || u.sellerVerificationStatus === "verified"
          );
        }
      }
    }

    res.set("Cache-Control", "no-store");
    res.status(200).json({
      success: true,
      creators: creatorsList,
      data: creatorsList,
    });
  } catch (error) {
    next(error);
  }
}

export async function getProductBySlug(req, res, next) {
  try {
    const db = getDB();
    const { slug } = req.params;

    const query = ObjectId.isValid(slug)
      ? { $or: [{ slug }, { _id: new ObjectId(slug) }] }
      : { slug };

    const product = await db.collection("products").findOne(query);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    const [enriched] = await attachSellerImages(db, [product]);

    const reviews = await db
      .collection("reviews")
      .find({
        productId: {
          $in: [String(product._id), product._id],
        },
      })
      .sort({ createdAt: -1 })
      .toArray()
      .catch(() => []);

    const enrichedProduct = {
      ...enriched,
      reviews: reviews.length > 0 ? reviews : product.reviews || [],
    };

    res.set("Cache-Control", "no-store");
    res.status(200).json({
      success: true,
      product: enrichedProduct,
      data: enrichedProduct,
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
      shortDescription,
      description,
      category,
      price,
      discountPrice,
      thumbnail,
      previewImages = [],
      tags = [],
      fileUrl,
      fileStorageKey,
      fileType,
      fileSizeMb,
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

    const numericDiscount =
      discountPrice !== undefined && discountPrice !== null && discountPrice !== ""
        ? Number(discountPrice)
        : null;

    const baseSlug = toSlug(title);
    const existing = await db.collection("products").findOne({ slug: baseSlug });
    const slug = existing ? `${baseSlug}-${Date.now().toString(36)}` : baseSlug;

    const userFilter = buildUserMatch(req.user.id);
    const sellerDoc = userFilter
      ? await db
          .collection("user")
          .findOne(userFilter, { projection: { image: 1, name: 1 } })
      : null;

    const now = new Date();
    const doc = {
      title: String(title).trim(),
      slug,
      shortDescription: String(shortDescription || "").trim(),
      description: String(description || "").trim(),
      category: String(category).trim(),
      price: numericPrice,
      discountPrice:
        numericDiscount !== null && !Number.isNaN(numericDiscount)
          ? numericDiscount
          : null,
      thumbnail: thumbnail || "",
      previewImages: Array.isArray(previewImages) ? previewImages : [],
      tags: Array.isArray(tags) ? tags : [],
      fileUrl: fileUrl || "",
      fileStorageKey: fileStorageKey || "",
      fileType: fileType || "ZIP",
      fileSizeMb: fileSizeMb !== undefined ? Number(fileSizeMb) : 0,
      currentVersion: "1.0.0",
      updates: [],
      sellerId: req.user.id,
      sellerName: sellerDoc?.name || req.user.name,
      sellerImage: sellerDoc?.image || req.user.image || "",
      status: "Pending",
      featured: false,
      averageRating: 0,
      reviewCount: 0,
      salesCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    const result = await db.collection("products").insertOne(doc);

    res.status(201).json({
      success: true,
      product: { _id: result.insertedId, ...doc },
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

    const existing = await db.collection("products").findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    if (req.user.role !== "admin" && String(existing.sellerId) !== String(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden",
      });
    }

    const allowedFields = [
      "title",
      "shortDescription",
      "description",
      "category",
      "price",
      "discountPrice",
      "thumbnail",
      "previewImages",
      "tags",
      "fileUrl",
      "fileStorageKey",
      "fileType",
      "fileSizeMb",
    ];

    const updates = {};
    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        updates[key] =
          key === "price" || key === "discountPrice" || key === "fileSizeMb"
            ? Number(req.body[key])
            : req.body[key];
      }
    }

    if (updates.price !== undefined && (Number.isNaN(updates.price) || updates.price < 0)) {
      return res.status(400).json({
        success: false,
        message: "Invalid price",
      });
    }

    const releaseNote = String(req.body?.releaseNote || "").trim();
    const requestedVersion = String(req.body?.version || "").trim();
    const isMeaningfulUpdate = Boolean(
      req.body?.isMeaningfulUpdate ??
        (releaseNote ||
          (updates.fileUrl && updates.fileUrl !== existing.fileUrl) ||
          (updates.fileStorageKey &&
            updates.fileStorageKey !== existing.fileStorageKey))
    );

    const now = new Date();
    let updateEntry = null;

    if (isMeaningfulUpdate) {
      const nextVersion = requestedVersion || bumpSemver(existing.currentVersion || "1.0.0");
      updateEntry = {
        version: nextVersion,
        summary: releaseNote || `Updated asset package to v${nextVersion}`,
        fileUrl: updates.fileUrl ?? existing.fileUrl ?? "",
        fileStorageKey: updates.fileStorageKey ?? existing.fileStorageKey ?? "",
        createdAt: now,
        createdBy: String(req.user.id),
      };
      updates.currentVersion = nextVersion;
    }

    if (req.user.role !== "admin") {
      updates.status = "Pending";
    }
    updates.updatedAt = now;

    const mongoOps = { $set: updates };
    if (updateEntry) {
      mongoOps.$push = {
        updates: { $each: [updateEntry], $slice: -25 },
      };
    }

    const result = await db
      .collection("products")
      .findOneAndUpdate(
        { _id: new ObjectId(id) },
        mongoOps,
        { returnDocument: "after" }
      );

    const updated = result?.value ?? result;

    let notifiedBuyers = 0;
    if (updateEntry && updated) {
      notifiedBuyers = await createBuyerUpdateNotifications(db, updated, updateEntry);
    }

    res.status(200).json({
      success: true,
      product: updated,
      data: updated,
      updateEntry,
      notifiedBuyers,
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

    const existing = await db.collection("products").findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    if (req.user.role !== "admin" && String(existing.sellerId) !== String(req.user.id)) {
      return res.status(403).json({
        success: false,
        message: "Forbidden",
      });
    }

    await db.collection("products").deleteOne({ _id: new ObjectId(id) });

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
      products: items,
      data: items,
    });
  } catch (error) {
    next(error);
  }
}