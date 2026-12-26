# PixelMart — Digital Products Marketplace (Server)

Node.js, Express, and MongoDB backend for **PixelMart**, integrating **Better Auth**, role/ownership authorization middlewares, Stripe webhook support, and rate-limited REST APIs.

## Tech Stack

- **Runtime & Framework:** Node.js (ESM), Express
- **Database:** MongoDB (`mongodb` native driver)
- **Authentication:** Better Auth (`better-auth`, `better-auth/node`, `mongodbAdapter`)
- **Security & Middleware:** `helmet`, `cors`, `cookie-parser`, `express-rate-limit`

## Key Features & Architecture

- **Lazy Database Initialization (`src/config/db.js`):** Caches `MongoClient` and `db` promises (`connectDB()`, `getDB()`, `getClient()`) for serverless and persistent environments.
- **Better Auth Configuration (`src/config/auth.js`):**
  - Lazy singleton `getAuth()` wired to MongoDB.
  - Email/password authentication enabled (forgot-password/verification flows omitted per assignment scope).
  - Google OAuth provider support via environment variables.
  - `trustedOrigins` including `http://localhost:3000`, `https://pixelmart-client-olive.vercel.app`, and `CLIENT_URL`.
  - Production cookie defaults configured for cross-origin HTTPS (`sameSite: "none"`, `secure: true`, `httpOnly: true`, `path: "/"`).
- **Express Application (`src/app.js`):**
  - `app.set("trust proxy", 1)` for reverse-proxy/HTTPS deployments.
  - CORS allowlist with `credentials: true` for local and PixelMart Vercel origins.
  - Per-request `connectDB()` guard (bypassing health/status routes).
  - Stripe webhook raw-body route mounted before JSON parsing (`/api/orders/webhook`).
  - Lazy, cached Better Auth handler on `/api/auth/*splat` to avoid startup crashes before DB initialization.
- **Middlewares (`src/middleware/`):**
  - `auth.middleware.js`: Verifies Better Auth session/bearer headers and syncs authoritative `role` and `status` from MongoDB `user`.
  - `role.middleware.js`: Enforces `checkBlocked`, `requireRole`, `verifyAdmin`, `verifySeller`, and `verifyBuyer`.
  - `owner.middleware.js`: Enforces resource ownership checks (`requireOwner`) with admin bypass and ObjectId validation.

## Project Structure (Key Files)

```text
src/
├── app.js
├── server.js
├── config/
│   ├── auth.js
│   ├── db.js
│   └── indexes.js
└── middleware/
    ├── auth.middleware.js
    ├── owner.middleware.js
    └── role.middleware.js
```

## Environment Variables

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/<db>
MONGODB_DB_NAME=pixelmart
BETTER_AUTH_SECRET=your-secret-key
BETTER_AUTH_URL=http://localhost:5000
CLIENT_URL=http://localhost:3000,https://pixelmart-client-olive.vercel.app
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
```

## Local Development

```bash
npm install
npm run dev
```

Health check endpoints: `GET /`, `GET /health`, `GET /api/health`.

## Deployment Notes

- On Vercel, set `NODE_ENV=production`, `BETTER_AUTH_URL` to your deployed backend URL, and `CLIENT_URL` to your allowed frontend origin(s), then redeploy.
- Ensure MongoDB Atlas IP access rules allow serverless outbound connections.

