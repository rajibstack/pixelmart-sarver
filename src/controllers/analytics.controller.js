import { getDB } from "../config/db.js";

export async function getDashboardAnalytics(req, res, next) {
  try {
    const db = getDB();
    const productsCol = db.collection("products");
    const ordersCol = db.collection("orders");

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

    const [productStats] = await productsCol
      .aggregate([
        { $match: { status: { $regex: /^approved$/i } } },
        {
          $addFields: {
            effectivePrice: effectivePriceExpr,
            salesNum: { $ifNull: ["$salesCount", { $ifNull: ["$totalSales", 0] }] },
            ratingNum: { $ifNull: ["$averageRating", { $ifNull: ["$rating", 0] }] },
          },
        },
        {
          $facet: {
            overview: [
              {
                $group: {
                  _id: null,
                  totalProducts: { $sum: 1 },
                  totalSales: { $sum: "$salesNum" },
                  estimatedRevenue: {
                    $sum: { $multiply: ["$salesNum", "$effectivePrice"] },
                  },
                  avgRating: { $avg: "$ratingNum" },
                },
              },
            ],
            topProducts: [
              { $sort: { salesNum: -1, ratingNum: -1 } },
              { $limit: 5 },
              {
                $project: {
                  _id: 1,
                  title: 1,
                  slug: 1,
                  category: 1,
                  sellerName: 1,
                  salesCount: "$salesNum",
                  averageRating: { $round: ["$ratingNum", 2] },
                  effectivePrice: { $round: ["$effectivePrice", 2] },
                  revenue: {
                    $round: [{ $multiply: ["$salesNum", "$effectivePrice"] }, 2],
                  },
                },
              },
            ],
            byCategory: [
              {
                $group: {
                  _id: "$category",
                  productsCount: { $sum: 1 },
                  totalSales: { $sum: "$salesNum" },
                  revenue: { $sum: { $multiply: ["$salesNum", "$effectivePrice"] } },
                  avgRating: { $avg: "$ratingNum" },
                },
              },
              { $sort: { revenue: -1 } },
              {
                $project: {
                  _id: 0,
                  category: { $ifNull: ["$_id", "Uncategorized"] },
                  productsCount: 1,
                  totalSales: 1,
                  revenue: { $round: ["$revenue", 2] },
                  avgRating: { $round: ["$avgRating", 2] },
                },
              },
            ],
          },
        },
      ])
      .toArray();

    // Optional orders collection aggregation if paid/completed orders exist
    const [orderSummary] = await ordersCol
      .aggregate([
        {
          $match: {
            status: { $in: ["paid", "completed", "Paid", "Completed"] },
          },
        },
        {
          $group: {
            _id: null,
            orderCount: { $sum: 1 },
            orderRevenue: {
              $sum: { $ifNull: ["$totalAmount", { $ifNull: ["$amount", 0] }] },
            },
          },
        },
      ])
      .toArray()
      .catch(() => []);

    const overview = productStats?.overview?.[0] || {
      totalProducts: 0,
      totalSales: 0,
      estimatedRevenue: 0,
      avgRating: 0,
    };

    const revenue =
      orderSummary && orderSummary.orderRevenue > 0
        ? Number(orderSummary.orderRevenue.toFixed(2))
        : Number((overview.estimatedRevenue || 0).toFixed(2));

    res.set("Cache-Control", "no-store");
    res.status(200).json({
      success: true,
      overview: {
        totalProducts: overview.totalProducts,
        totalSales: overview.totalSales,
        revenue,
        orderCount: orderSummary?.orderCount || 0,
        averageRating: Number((overview.avgRating || 0).toFixed(2)),
      },
      topProducts: productStats?.topProducts || [],
      byCategory: productStats?.byCategory || [],
    });
  } catch (error) {
    next(error);
  }
}