import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { getDB } from "./db.js";

let authInstance;

export function getAuth() {
  if (authInstance) return authInstance;

  const db = getDB();
  const isProd = process.env.NODE_ENV === "production";

  const trustedOrigins = [
    "http://localhost:3000",
    "https://pixelmart-client-olive.vercel.app",
    ...(process.env.CLIENT_URL
      ? process.env.CLIENT_URL.split(",")
          .map((u) => u.trim().replace(/\/+$/, ""))
          .filter(Boolean)
      : []),
  ];

  authInstance = betterAuth({
    database: mongodbAdapter(db),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: (process.env.BETTER_AUTH_URL || "http://localhost:5000").replace(/\/+$/, ""),
    trustedOrigins: [...new Set(trustedOrigins)],
    emailAndPassword: {
      enabled: true,
    },
    socialProviders: {
      google: {
        clientId: process.env.GOOGLE_CLIENT_ID || "",
        clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
      },
    },
    advanced: {
      useSecureCookies: isProd,
      defaultCookieAttributes: {
        httpOnly: true,
        path: "/",
        sameSite: isProd ? "none" : "lax",
        secure: isProd,
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "buyer",
          input: false,
        },
        status: {
          type: "string",
          required: false,
          defaultValue: "active",
          input: false,
        },
      },
    },
  });

  return authInstance;
}