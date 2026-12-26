import "dotenv/config";
import { MongoClient } from "mongodb";

const API_BASE = (process.env.BETTER_AUTH_URL || "http://localhost:5000").replace(
  /\/+$/,
  ""
);
const ORIGIN = (
  process.env.DEMO_SEED_ORIGIN ||
  process.env.CLIENT_URL?.split(",")[0]?.trim() ||
  "http://localhost:3000"
).replace(/\/+$/, "");
const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.MONGODB_DB_NAME || "pixelmart";
const SHOULD_RESET = process.argv.includes("--reset");

const DEMO_USERS = [
  {
    name: "Admin PixelMart",
    email: "admin2@pixelmart.dev",
    password: "DemoPassword123!",
    role: "admin",
  },
  {
    name: "Nadia Seller",
    email: "seller@pixelmart.dev",
    password: "DemoPassword123!",
    role: "seller",
  },
  {
    name: "Arif Buyer",
    email: "buyer@pixelmart.dev",
    password: "DemoPassword123!",
    role: "buyer",
  },
];

async function run() {
  if (!MONGODB_URI) {
    throw new Error("MONGODB_URI is required.");
  }

  const client = new MongoClient(MONGODB_URI);
  await client.connect();

  try {
    const db = client.db(DB_NAME);
    const demoEmails = DEMO_USERS.map((u) => u.email);

    if (SHOULD_RESET) {
      const existingUsers = await db
        .collection("user")
        .find({ email: { $in: demoEmails } }, { projection: { _id: 1, id: 1 } })
        .toArray();

      const userIds = existingUsers
        .flatMap((doc) => [doc._id, doc.id, String(doc._id)])
        .filter(Boolean);

      await db.collection("user").deleteMany({ email: { $in: demoEmails } });
      if (userIds.length > 0) {
        await db.collection("account").deleteMany({ userId: { $in: userIds } });
        await db.collection("session").deleteMany({ userId: { $in: userIds } });
      }
      console.log("Reset existing demo accounts before re-seeding.");
    }

    for (const user of DEMO_USERS) {
      const res = await fetch(`${API_BASE}/api/auth/sign-up/email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: ORIGIN,
          Referer: `${ORIGIN}/register`,
        },
        body: JSON.stringify({
          name: user.name,
          email: user.email,
          password: user.password,
        }),
      });

      if (!res.ok && res.status !== 409 && res.status !== 422) {
        const body = await res.text();
        console.warn(`Sign-up warning for ${user.email}:`, res.status, body);
      }
    }

    for (const user of DEMO_USERS) {
      const result = await db.collection("user").updateOne(
        { email: user.email },
        {
          $set: {
            name: user.name,
            role: user.role,
            status: "active",
            emailVerified: true,
          },
        }
      );
      console.log(
        `Synced demo account: ${user.email} (${user.role}) | matched=${result.matchedCount}`
      );
    }
  } finally {
    await client.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
