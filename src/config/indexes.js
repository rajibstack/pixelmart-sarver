import { getDB } from "./db.js";

export async function ensureIndexes() {
  const db = getDB();

  await db.collection("products").createIndexes([
    { key: { slug: 1 }, unique: true },
    { key: { status: 1, createdAt: -1 } },
    { key: { status: 1, salesCount: -1, createdAt: -1 } },
    { key: { status: 1, averageRating: -1, createdAt: -1 } },
    { key: { status: 1, category: 1, fileType: 1 } },
    { key: { category: 1, status: 1 } },
    { key: { price: 1, discountPrice: 1 } },
    { key: { sellerId: 1, createdAt: -1 } },
    { key: { title: "text", description: "text", tags: "text" } },
  ]);

  await db.collection("orders").createIndexes([
    { key: { buyerId: 1, createdAt: -1 } },
    { key: { status: 1, createdAt: -1 } },
    { key: { stripeSessionId: 1 }, unique: true, sparse: true },
  ]);

  await db.collection("reviews").createIndexes([
    { key: { productId: 1, createdAt: -1 } },
    { key: { productId: 1, buyerId: 1 }, unique: true },
  ]);

  await db.collection("wishlist").createIndexes([
    { key: { userId: 1, productId: 1 }, unique: true },
  ]);

  await db.collection("cart").createIndexes([
    { key: { userId: 1 }, unique: true },
  ]);
}