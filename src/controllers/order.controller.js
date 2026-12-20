import Stripe from "stripe";
import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

function getStripe() {
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

export async function createCheckoutSession(req, res, next) {
  try {
    const db = getDB();
    const cart = await db.collection("cart").findOne({ userId: req.user.id });

    if (!cart || !cart.items?.length) {
      return res.status(400).json({ success: false, message: "Cart is empty" });
    }

    const totalAmount = cart.items.reduce((sum, item) => sum + Number(item.price), 0);

    const orderDoc = {
      buyerId: req.user.id,
      buyerEmail: req.user.email,
      items: cart.items,
      totalAmount,
      status: "pending",
      stripeSessionId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const orderResult = await db.collection("orders").insertOne(orderDoc);
    const orderId = String(orderResult.insertedId);

    const stripe = getStripe();
    const clientUrl = process.env.CLIENT_URL || "http://localhost:3000";

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: req.user.email,
      line_items: cart.items.map((item) => ({
        price_data: {
          currency: "usd",
          product_data: { name: item.title },
          unit_amount: Math.round(Number(item.price) * 100),
        },
        quantity: 1,
      })),
      metadata: {
        orderId,
        buyerId: req.user.id,
      },
      success_url: `${clientUrl}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/cart?canceled=1`,
    });

    await db.collection("orders").updateOne(
      { _id: orderResult.insertedId },
      { $set: { stripeSessionId: session.id, updatedAt: new Date() } }
    );

    res.status(200).json({
      success: true,
      url: session.url,
      sessionId: session.id,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleStripeWebhook(req, res) {
  const stripe = getStripe();
  const sig = req.headers["stripe-signature"];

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

    if (orderId && ObjectId.isValid(orderId)) {
      const db = getDB();
      const orderOid = new ObjectId(orderId);
      const order = await db.collection("orders").findOne({ _id: orderOid });

      if (order && order.status !== "paid") {
        await db.collection("orders").updateOne(
          { _id: orderOid },
          {
            $set: {
              status: "paid",
              paidAt: new Date(),
              updatedAt: new Date(),
            },
          }
        );

        for (const item of order.items || []) {
          await db.collection("products").updateOne(
            { _id: new ObjectId(item.productId) },
            { $inc: { salesCount: 1 } }
          );
        }

        await db.collection("cart").deleteOne({ userId: order.buyerId });
      }
    }
  }

  res.status(200).json({ received: true });
}

export async function listMyOrders(req, res, next) {
  try {
    const db = getDB();
    const orders = await db
      .collection("orders")
      .find({ buyerId: req.user.id, status: "paid" })
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).json({ success: true, data: orders });
  } catch (error) {
    next(error);
  }
}