import express from "express";
import { connectDB } from "../config/db.js";

const router = express.Router();

function buildProductContext(products = []) {
  return products.slice(0, 60).map((p) => ({
    id: String(p._id || p.id),
    title: p.title || "Untitled Asset",
    category: p.category || "General",
    price: Number(p.discountPrice ?? p.price ?? 0),
    tags: Array.isArray(p.tags) ? p.tags.slice(0, 6) : [],
    summary: String(p.shortDescription || p.description || "").slice(0, 180),
  }));
}

function fallbackRecommendations(query, products = []) {
  const terms = String(query || "")
    .toLowerCase()
    .split(/\W+/)
    .filter((t) => t.length > 2);

  const scored = products
    .map((p) => {
      const hay =
        `${p.title} ${p.category} ${(p.tags || []).join(" ")} ${p.description || ""}`.toLowerCase();
      const score = terms.reduce(
        (acc, term) => acc + (hay.includes(term) ? 1 : 0),
        0,
      );
      return { product: p, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const chosen = scored.some((s) => s.score > 0)
    ? scored.filter((s) => s.score > 0).map((s) => s.product)
    : products.slice(0, 4);

  return {
    summary: "Showing closest marketplace matches based on keyword relevance.",
    recommendations: chosen.map((p) => ({
      productId: String(p._id || p.id),
      reason: `Matches "${query}" in ${p.category || "digital assets"}.`,
    })),
  };
}

function safeParseJson(rawText) {
  const cleaned = String(rawText || "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(cleaned);
}

async function loadApprovedProducts(req) {
  const Product = req.app.get("ProductModel");
  if (Product && typeof Product.find === "function") {
    return Product.find({ status: { $in: ["Approved", "approved"] } }).lean();
  }

  const db = await connectDB();
  if (db && typeof db.collection === "function") {
    return db
      .collection("products")
      .find({ status: { $in: ["Approved", "approved"] } })
      .toArray();
  }

  return [];
}

router.post("/recommendations", async (req, res) => {
  try {
    const query = String(req.body?.query || "")
      .trim()
      .slice(0, 500);
    if (!query) {
      return res
        .status(400)
        .json({ message: "Please enter a search or project prompt." });
    }

    const products = await loadApprovedProducts(req);

    if (!products.length) {
      return res.json({
        source: "empty",
        summary: "No approved marketplace products are available right now.",
        recommendations: [],
        items: [],
      });
    }

    const productMap = new Map(products.map((p) => [String(p._id || p.id), p]));
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    const respondWith = (source, data) => {
      const validRecs = (
        Array.isArray(data?.recommendations) ? data.recommendations : []
      )
        .filter((r) => productMap.has(String(r?.productId)))
        .slice(0, 4);

      const finalData =
        validRecs.length > 0
          ? {
              summary: data?.summary || "Recommended for your query.",
              recommendations: validRecs,
            }
          : fallbackRecommendations(query, products);

      const items = finalData.recommendations.map((rec) => {
        const prod = productMap.get(String(rec.productId));
        return {
          ...prod,
          reason: rec.reason || "Recommended digital asset.",
        };
      });

      return res.json({
        source,
        summary: finalData.summary,
        recommendations: finalData.recommendations,
        items,
      });
    };

    if (!apiKey) {
      return respondWith("fallback", fallbackRecommendations(query, products));
    }

    const catalog = buildProductContext(products);
    const prompt = [
      "You are PixelMart's digital product recommendation engine.",
      "Pick up to 4 products from CATALOG that best fit USER_QUERY.",
      "Return ONLY valid JSON with this exact shape:",
      '{"summary":"short explanation","recommendations":[{"productId":"...","reason":"short reason"}]}',
      `USER_QUERY: ${JSON.stringify(query)}`,
      `CATALOG: ${JSON.stringify(catalog)}`,
    ].join("\n");

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    let aiRes;
    try {
      aiRes = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: "application/json",
          },
        }),
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!aiRes.ok) {
      const errText = await aiRes.text().catch(() => "");
      console.error("Gemini API error:", aiRes.status, errText);
      return respondWith("fallback", fallbackRecommendations(query, products));
    }

    const aiJson = await aiRes.json();
    const rawText = aiJson?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";

    let parsed;
    try {
      parsed = safeParseJson(rawText);
    } catch {
      parsed = fallbackRecommendations(query, products);
    }

    return respondWith("gemini", parsed);
  } catch (err) {
    console.error("AI recommendation error:", err);
    return res.status(500).json({
      message: "Failed to generate AI recommendations.",
    });
  }
});

export default router;
