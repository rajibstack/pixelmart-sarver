import express from "express";
import Stripe from "stripe";

const router = express.Router();
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

router.post("/", async (req, res) => {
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

  const db = req.app.locals.db;

  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    const orderId = session.metadata?.orderId;
    if (orderId && session.payment_status === "paid") {
      await db.collection("orders").updateOne(
        { orderId },
        {
          $set: {
            status: "paid",
            paymentStatus: "paid",
            transactionId: session.payment_intent || session.id,
            paidAt: new Date(),
          },
        }
      );
      await db.collection("payments").updateOne(
        { orderId },
        {
          $set: {
            status: "paid",
            transactionId: session.payment_intent || session.id,
            validatedAt: new Date(),
          },
        }
      );
    }
  }

  return res.json({ received: true });
});

export default router;