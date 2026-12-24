import crypto from "crypto";
import Stripe from "stripe";
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";
import { consumeCouponForOrder } from "./coupon.controller.js";

const PLATFORM_FEE_RATE = 0.1;

function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

async function finalizeOrderPayment(db, orderId, paymentRef = "") {
  if (!orderId || !ObjectId.isValid(String(orderId))) return null;

  const orderOid = new ObjectId(String(orderId));
  const ordersCol = db.collection("orders");
  const existing = await ordersCol.findOne({ _id: orderOid });
  if (!existing) return null;

  const now = new Date();
  const lockResult = await ordersCol.findOneAndUpdate(
    {
      _id: orderOid,
      finalizedAt: { $exists: false },
    },
    {
      $set: {
        status: "paid",
        paymentStatus: "paid",
        paymentRef: paymentRef || existing.paymentRef || "",
        paidAt: existing.paidAt || now,
        finalizedAt: now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  );

  const lockedOrder = lockResult?.value ?? lockResult;
  if (!lockedOrder) {
    return ordersCol.findOne({ _id: orderOid });
  }

  for (const item of lockedOrder.items || []) {
    const pid = item?.productId;
    if (!pid || !ObjectId.isValid(String(pid))) continue;

    const prodOid = new ObjectId(String(pid));
    await db.collection("products").updateOne(
      { _id: prodOid },
      {
        $inc: { salesCount: 1, totalSales: 1 },
        $set: { updatedAt: now },
      }
    );

    const licenseKey =
      item.licenseKey ||
      `PM-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    await db.collection("purchases").updateOne(
      { buyerId: lockedOrder.buyerId, productId: prodOid },
      {
        $setOnInsert: {
          buyerId: lockedOrder.buyerId,
          orderId: orderOid,
          productId: prodOid,
          sellerId: item.sellerId || "",
          title: item.title || "Digital Asset",
          slug: item.slug || "",
          price: Number(item.price || 0),
          platformFee: Number(item.platformFee || 0),
          sellerShare: Number(item.sellerShare || 0),
          licenseKey,
          createdAt: now,
        },
      },
      { upsert: true }
    );
  }

  await db.collection("cart").deleteOne({ userId: lockedOrder.buyerId });
  return ordersCol.findOne({ _id: orderOid });
}

export async function createCheckoutSession(req, res, next) {
  try {
    const db = getDB();
    const cart = await db.collection("cart").findOne({ userId: req.user.id });

    if (!cart || !cart.items?.length) {
      return res.status(400).json({ success: false, message: "Cart is empty" });
    }

    const rawItems = cart.items.map((item) => ({
      productId: ObjectId.isValid(String(item.productId))
        ? new ObjectId(String(item.productId))
        : item.productId,
      title: item.title,
      slug: item.slug || "",
      price: Number(item.price || 0),
      thumbnail: item.thumbnail || "",
      sellerId: item.sellerId || "",
    }));

    const subtotalAmount = Number(
      rawItems.reduce((sum, item) => sum + item.price, 0).toFixed(2)
    );

    let discountAmount = 0;
    let appliedCoupon = null;
    const rawCouponCode = String(req.body?.couponCode || "").trim();

    if (rawCouponCode) {
      const couponResult = await consumeCouponForOrder({
        db,
        code: rawCouponCode,
        userId: req.user.id,
        subtotal: subtotalAmount,
      });

      if (!couponResult.valid) {
        return res.status(couponResult.status || 400).json({
          success: false,
          message: couponResult.message || "Invalid coupon code.",
        });
      }

      discountAmount = Number(couponResult.coupon.discountAmount || 0);
      appliedCoupon = {
        code: couponResult.coupon.code,
        discountType: couponResult.coupon.discountType,
        discountValue: couponResult.coupon.discountValue,
        discountAmount,
      };
    }

    const totalAmount = Number(
      Math.max(0, subtotalAmount - discountAmount).toFixed(2)
    );
    const discountRatio =
      subtotalAmount > 0 ? totalAmount / subtotalAmount : 1;

    const normalizedItems = rawItems.map((item) => {
      const effectivePrice = Number((item.price * discountRatio).toFixed(2));
      const platformFee = Number(
        (effectivePrice * PLATFORM_FEE_RATE).toFixed(2)
      );
      const sellerShare = Number((effectivePrice - platformFee).toFixed(2));
      return {
        ...item,
        price: effectivePrice,
        platformFee,
        sellerShare,
      };
    });

    const platformFeeTotal = Number(
      normalizedItems.reduce((sum, item) => sum + item.platformFee, 0).toFixed(2)
    );
    const sellerShareTotal = Number(
      normalizedItems.reduce((sum, item) => sum + item.sellerShare, 0).toFixed(2)
    );

    const now = new Date();
    const orderDoc = {
      buyerId: req.user.id,
      userId: req.user.id,
      buyerEmail: req.user.email,
      items: normalizedItems,
      subtotalAmount,
      discountAmount,
      appliedCoupon,
      totalAmount,
      platformFeeTotal,
      sellerShareTotal,
      status: "pending",
      paymentStatus: "pending",
      stripeSessionId: null,
      createdAt: now,
      updatedAt: now,
    };

    const orderResult = await db.collection("orders").insertOne(orderDoc);
    const orderId = String(orderResult.insertedId);

    const stripe = getStripe();
    const clientUrl = process.env.CLIENT_URL || "http://localhost:3000";

    if (!stripe) {
      const paidOrder = await finalizeOrderPayment(
        db,
        orderId,
        `LOCAL-${Date.now()}`
      );
      return res.status(200).json({
        success: true,
        orderId,
        order: paidOrder,
      });
    }

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: req.user.email,
      line_items: normalizedItems.map((item) => ({
        price_data: {
          currency: "usd",
          product_data: {
            name: appliedCoupon
              ? `${item.title} (${appliedCoupon.code})`
              : item.title,
          },
          unit_amount: Math.max(50, Math.round(item.price * 100)),
        },
        quantity: 1,
      })),
      metadata: {
        orderId,
        buyerId: req.user.id,
        couponCode: appliedCoupon?.code || "",
      },
      success_url: `${clientUrl}/checkout?status=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/cart?canceled=1`,
    });

    await db.collection("orders").updateOne(
      { _id: orderResult.insertedId },
      { $set: { stripeSessionId: session.id, updatedAt: new Date() } }
    );

    res.status(200).json({
      success: true,
      url: session.url,
      checkoutUrl: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    next(error);
  }
}

export async function confirmCheckoutSession(req, res, next) {
  try {
    const db = getDB();
    const sessionId = String(req.query?.session_id || "").trim();
    if (!sessionId) {
      return res.status(400).json({ success: false, message: "Missing session_id" });
    }

    const existingOrder = await db
      .collection("orders")
      .findOne({ stripeSessionId: sessionId });

    if (
      existingOrder &&
      String(existingOrder.buyerId || existingOrder.userId || "") !== String(req.user.id) &&
      req.user.role !== "admin"
    ) {
      return res.status(403).json({ success: false, message: "Forbidden" });
    }

    const stripe = getStripe();
    let order = existingOrder;

    if (stripe) {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const sessionBuyerId = String(session.metadata?.buyerId || "");
      if (
        sessionBuyerId &&
        sessionBuyerId !== String(req.user.id) &&
        req.user.role !== "admin"
      ) {
        return res.status(403).json({ success: false, message: "Forbidden" });
      }

      if (session.payment_status === "paid") {
        const targetId =
          session.metadata?.orderId || (existingOrder ? String(existingOrder._id) : "");
        if (targetId) {
          order = await finalizeOrderPayment(
            db,
            targetId,
            session.payment_intent || session.id
          );
        }
      }
    } else if (existingOrder) {
      order = await finalizeOrderPayment(db, String(existingOrder._id), sessionId);
    }

    if (!order) {
      return res.status(404).json({ success: false, message: "Order not found" });
    }

    res.status(200).json({ success: true, order });
  } catch (error) {
    next(error);
  }
}

export async function handleStripeWebhook(req, res) {
  const stripe = getStripe();
  const sig = req.headers["stripe-signature"];

  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
    return res.status(200).json({ received: true, skipped: true });
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      sig,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (err) {
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const orderId = session.metadata?.orderId;
    if (orderId) {
      const db = getDB();
      await finalizeOrderPayment(
        db,
        orderId,
        session.payment_intent || session.id
      ).catch(() => {});
    }
  }

  res.status(200).json({ received: true });
}

export async function listMyOrders(req, res, next) {
  try {
    const db = getDB();
    const orders = await db
      .collection("orders")
      .find({
        $and: [
          { $or: [{ buyerId: req.user.id }, { userId: req.user.id }] },
          {
            $or: [
              { status: "paid" },
              { paymentStatus: { $in: ["paid", "Paid", "completed"] } },
            ],
          },
        ],
      })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({ success: true, data: orders, orders });
  } catch (error) {
    next(error);
  }
}