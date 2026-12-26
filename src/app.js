import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { toNodeHandler } from "better-auth/node";
import { connectDB } from "./config/db.js";
import { getAuth } from "./config/auth.js";
import productRoutes from "./routes/product.routes.js";
import { listPublicCreators } from "./controllers/product.controller.js";
import cartRoutes from "./routes/cart.routes.js";
import wishlistRoutes from "./routes/wishlist.routes.js";
import reviewRoutes from "./routes/review.routes.js";
import orderRoutes from "./routes/order.routes.js";
import couponRoutes from "./routes/coupon.routes.js";
import sellerVerificationRoutes from "./routes/sellerVerification.routes.js";
import { handleStripeWebhook } from "./controllers/order.controller.js";
import adminRoutes from "./routes/admin.routes.js";
import buyerRoutes from "./routes/buyer.routes.js";
import sellerApplicationsRoutes from "./routes/sellerApplications.routes.js";
import sellerRoutes from "./routes/seller.routes.js";
import aiRoutes from "./routes/ai.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import { renderStatusPage } from "./views/statusPage.js";
import { renderHealthPage } from "./views/healthPage.js";

const app = express();
app.set("trust proxy", 1);

function buildHealthPayload() {
  const mem = process.memoryUsage().heapUsed / (1024 * 1024);
  return {
    success: true,
    message: "PixelMart server is running",
    environment: process.env.NODE_ENV || "development",
    uptime: Number(process.uptime().toFixed(1)),
    memoryMB: Number(mem.toFixed(1)),
    timestamp: new Date().toISOString(),
  };
}

const allowedOrigins = [
  "http://localhost:3000",
  "https://pixelmart-client-olive.vercel.app",
  ...(process.env.CLIENT_URL
    ? process.env.CLIENT_URL.split(",")
        .map((url) => url.trim().replace(/\/+$/, ""))
        .filter(Boolean)
    : []),
];

app.use(helmet({ contentSecurityPolicy: false }));
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const cleanOrigin = origin.replace(/\/+$/, "");
      const isAllowed =
        allowedOrigins.includes(cleanOrigin) ||
        /^https:\/\/pixelmart-client.*\.vercel\.app$/.test(cleanOrigin);
      return callback(null, isAllowed);
    },
    credentials: true,
  })
);

app.use(async (req, res, next) => {
  if (req.path === "/" || req.path === "/health" || req.path === "/api/health") {
    return next();
  }
  try {
    await connectDB();
    next();
  } catch (err) {
    console.error("MongoDB connection error:", err.message);
    res.status(500).json({
      success: false,
      message: "Database connection failed",
    });
  }
});

app.post(
  "/api/orders/webhook",
  express.raw({ type: "application/json" }),
  handleStripeWebhook
);

let authHandler;
app.all("/api/auth/*splat", (req, res) => {
  if (!authHandler) {
    authHandler = toNodeHandler(getAuth());
  }
  return authHandler(req, res);
});

app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use(limiter);

app.get("/", (req, res) => {
  res.status(200).type("html").send(renderStatusPage());
});

app.get("/health", (req, res) => {
  res.status(200).type("html").send(renderHealthPage(buildHealthPayload()));
});

app.get("/api/health", (req, res) => {
  res.status(200).json(buildHealthPayload());
});

app.get("/api/creators", listPublicCreators);

app.use("/api/products", productRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/coupons", couponRoutes);
app.use("/api/seller-verifications", sellerVerificationRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/buyer", buyerRoutes);
app.use("/api/seller-applications", sellerApplicationsRoutes);
app.use("/api/seller", sellerRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/analytics", analyticsRoutes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  console.error("Unhandled error:", err.message);
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    success: false,
    message: err.message || "Internal server error",
  });
});

export default app;