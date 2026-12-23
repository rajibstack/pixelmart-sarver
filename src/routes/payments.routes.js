import express from "express";
import crypto from "crypto";
import Stripe from "stripe";

const router = express.Router();

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;

const PLATFORM_FEE_RATE = 0.1;

function computeSplit(items) {
  const grossAmount = Number(
    items.reduce((sum, item) => sum + Number(item.price || 0) * Math.max(1, Number(item.quantity || 1)), 0).toFixed(2)
  );
  const platformFee = Number((grossAmount * PLATFORM_FEE_RATE).toFixed(2));
  const sellerShare = Number((grossAmount - platformFee).toFixed(2));
  return { grossAmount, platformFee, sellerShare };
}

// 1) Initiate Payment (Stripe Checkout Session OR SSLCommerz Session)
router.post("/initiate", async (req, res) => {
  try {
    const user = req.user; // auth middleware
    if (!user || user.banned) {
      return res.status(403).json({ message: "Account is blocked or unauthorized." });
    }

    const { gateway = "stripe", productIds = [], currency = "USD" } = req.body;
    const db = req.app.locals.db;

    const products = await db
      .collection("products")
      .find({ _id: { $in: toObjectIds(productIds) }, status: "Approved" })
      .toArray();

    if (!products.length) {
      return res.status(400).json({ message: "No approved products found for checkout." });
    }

    const lineItems = products.map((p) => ({
      productId: String(p._id),
      title: p.title,
      sellerId: String(p.sellerId),
      price: Number(p.discountPrice ?? p.price ?? 0),
      quantity: 1,
    }));

    const { grossAmount, platformFee, sellerShare } = computeSplit(lineItems);
    const orderId = `ORD-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const orderDoc = {
      orderId,
      buyerId: String(user.id || user._id),
      buyerEmail: user.email,
      buyerName: user.name,
      items: lineItems,
      totalAmount: grossAmount,
      platformFee,
      sellerShare,
      gateway,
      status: "pending",
      paymentStatus: "pending",
      createdAt: new Date(),
    };

    await db.collection("orders").insertOne(orderDoc);

    if (gateway === "sslcommerz") {
      const params = new URLSearchParams({
        store_id: process.env.SSLC_STORE_ID,
        store_passwd: process.env.SSLC_STORE_PASSWD,
        total_amount: String(grossAmount),
        currency: "BDT",
        tran_id: orderId,
        success_url: `${process.env.API_URL}/api/payments/sslcommerz/success`,
        fail_url: `${process.env.API_URL}/api/payments/sslcommerz/fail`,
        cancel_url: `${process.env.API_URL}/api/payments/sslcommerz/cancel`,
        ipn_url: `${process.env.API_URL}/api/payments/sslcommerz/ipn`,
        cus_name: user.name || "Buyer",
        cus_email: user.email,
        product_name: lineItems.map((i) => i.title).join(", ").slice(0, 200),
        product_category: "Digital Assets",
        shipping_method: "NO",
      });

      const baseUrl =
        process.env.SSLC_IS_LIVE === "true"
          ? "https://securepay.sslcommerz.com/gwprocess/v4/api.php"
          : "https://sandbox.sslcommerz.com/gwprocess/v4/api.php";

      const sslRes = await fetch(baseUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      });
      const sslData = await sslRes.json();

      if (!sslData?.GatewayPageURL) {
        return res.status(502).json({ message: "Failed to initiate SSLCommerz session." });
      }

      await db.collection("payments").insertOne({
        orderId,
        buyerId: String(user.id || user._id),
        buyerEmail: user.email,
        gateway: "SSLCommerz",
        transactionId: orderId,
        amount: grossAmount,
        status: "pending",
        createdAt: new Date(),
      });

      return res.json({ orderId, gateway: "sslcommerz", checkoutUrl: sslData.GatewayPageURL });
    }

    // Default: Stripe Checkout Session
    if (!stripe) {
      return res.status(500).json({ message: "Stripe is not configured." });
    }

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: user.email,
      metadata: { orderId, buyerId: String(user.id || user._id) },
      line_items: lineItems.map((item) => ({
        price_data: {
          currency: currency.toLowerCase(),
          product_data: { name: item.title },
          unit_amount: Math.round(item.price * 100),
        },
        quantity: item.quantity,
      })),
      success_url: `${process.env.CLIENT_URL}/dashboard/buyer/purchases?orderId=${orderId}&status=verifying`,
      cancel_url: `${process.env.CLIENT_URL}/catalog?checkout=cancelled`,
    });

    await db.collection("payments").insertOne({
      orderId,
      buyerId: String(user.id || user._id),
      buyerEmail: user.email,
      gateway: "Stripe",
      transactionId: session.id,
      stripeSessionId: session.id,
      amount: grossAmount,
      status: "pending",
      createdAt: new Date(),
    });

    return res.json({ orderId, gateway: "stripe", checkoutUrl: session.url });
  } catch (err) {
    console.error("Payment initiate error:", err);
    return res.status(500).json({ message: "Could not initiate payment." });
  }
});

// 2) Verify Stripe Session (Client fallback / post-redirect check)
router.post("/stripe/verify", async (req, res) => {
  try {
    if (!stripe) return res.status(500).json({ message: "Stripe not configured." });
    const { orderId } = req.body;
    const db = req.app.locals.db;

    const payment = await db.collection("payments").findOne({ orderId, gateway: "Stripe" });
    if (!payment?.stripeSessionId) {
      return res.status(404).json({ message: "Payment record not found." });
    }

    const session = await stripe.checkout.sessions.retrieve(payment.stripeSessionId);
    if (session.payment_status !== "paid") {
      return res.status(400).json({ message: "Payment not verified as paid yet." });
    }

    await finalizePaidOrder(db, orderId, session.payment_intent || session.id, new Date());
    return res.json({ verified: true, orderId, status: "paid" });
  } catch (err) {
    console.error("Stripe verify error:", err);
    return res.status(500).json({ message: "Stripe verification failed." });
  }
});

// 3) SSLCommerz IPN / Success Validation
async function verifyAndSettleSSLCommerz(req, res) {
  try {
    const { val_id, tran_id, status } = req.body || {};
    if (!val_id || !tran_id) {
      return res.status(400).json({ message: "Missing val_id or tran_id." });
    }

    const valUrl =
      process.env.SSLC_IS_LIVE === "true"
        ? "https://securepay.sslcommerz.com/validator/api/validationserverAPI.php"
        : "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php";

    const url = `${valUrl}?val_id=${encodeURIComponent(val_id)}&store_id=${encodeURIComponent(
      process.env.SSLC_STORE_ID
    )}&store_passwd=${encodeURIComponent(process.env.SSLC_STORE_PASSWD)}&format=json`;

    const valRes = await fetch(url);
    const valData = await valRes.json();

    const db = req.app.locals.db;
    const order = await db.collection("orders").findOne({ orderId: tran_id });
    if (!order) return res.status(404).json({ message: "Order not found." });

    const isValid =
      (valData?.status === "VALID" || valData?.status === "VALIDATED") &&
      Number(valData?.amount) >= Number(order.totalAmount);

    if (!isValid) {
      await db.collection("orders").updateOne({ orderId: tran_id }, { $set: { status: "failed" } });
      await db.collection("payments").updateOne({ orderId: tran_id }, { $set: { status: "failed" } });
      return res.redirect(`${process.env.CLIENT_URL}/dashboard/buyer/purchases?orderId=${tran_id}&status=failed`);
    }

    await finalizePaidOrder(db, tran_id, val_id, new Date());

    if (req.path.endsWith("/ipn")) {
      return res.json({ received: true, status: "VALIDATED" });
    }
    return res.redirect(`${process.env.CLIENT_URL}/dashboard/buyer/purchases?orderId=${tran_id}&status=paid`);
  } catch (err) {
    console.error("SSLCommerz validation error:", err);
    return res.status(500).json({ message: "Validation failed." });
  }
}

router.post("/sslcommerz/success", verifyAndSettleSSLCommerz);
router.post("/sslcommerz/ipn", verifyAndSettleSSLCommerz);

router.post("/sslcommerz/fail", async (req, res) => {
  const { tran_id } = req.body || {};
  const db = req.app.locals.db;
  if (tran_id) {
    await db.collection("orders").updateOne({ orderId: tran_id }, { $set: { status: "failed" } });
    await db.collection("payments").updateOne({ orderId: tran_id }, { $set: { status: "failed" } });
  }
  return res.redirect(`${process.env.CLIENT_URL}/dashboard/buyer/purchases?orderId=${tran_id || ""}&status=failed`);
});

async function finalizePaidOrder(db, orderId, transactionId, validatedAt) {
  const order = await db.collection("orders").findOne({ orderId });
  if (!order || order.status === "paid") return;

  await db.collection("orders").updateOne(
    { orderId },
    { $set: { status: "paid", paymentStatus: "paid", transactionId, paidAt: validatedAt } }
  );

  await db.collection("payments").updateOne(
    { orderId },
    {
      $set: {
        status: "paid",
        transactionId,
        validatedAt,
      },
    }
  );

  for (const item of order.items || []) {
    await db.collection("products").updateOne(
      { _id: toObjectId(item.productId) },
      { $inc: { totalSales: item.quantity || 1 } }
    );
  }
}

export default router;