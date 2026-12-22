import { MongoClient } from "mongodb";

let client;
let db;
let clientPromise;

export async function connectDB() {
  if (db) return db;

  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB_NAME || "pixelmart";

  if (!uri) {
    throw new Error("MONGODB_URI is missing in environment variables");
  }

  if (!clientPromise) {
    client = new MongoClient(uri);
    clientPromise = client.connect();
  }

  client = await clientPromise;
  db = client.db(dbName);
  return db;
}

export function getDB() {
  if (!db) {
    throw new Error("Database not initialized. Call connectDB first.");
  }
  return db;
}

export function getClient() {
  if (!client) {
    throw new Error("MongoClient not initialized. Call connectDB first.");
  }
  return client;
}