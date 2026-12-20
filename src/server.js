import "dotenv/config";
import app from "./app.js";
import { connectDB } from "./config/db.js";
import { ensureIndexes } from "./config/indexes.js";

const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    await connectDB();
    console.log("MongoDB connected");

    await ensureIndexes();
    console.log("MongoDB indexes ensured");

    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
}

startServer();