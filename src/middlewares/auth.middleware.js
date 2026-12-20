import { fromNodeHeaders } from "better-auth/node";
import { ObjectId } from "mongodb";
import { getAuth } from "../config/auth.js";
import { getDB } from "../config/db.js";

export async function verifySession(req, res, next) {
  try {
    const auth = getAuth();
    const sessionData = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!sessionData || !sessionData.user) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const db = getDB();
    const userFilter = ObjectId.isValid(sessionData.user.id)
      ? { _id: new ObjectId(sessionData.user.id) }
      : { id: sessionData.user.id };

    const dbUser = await db.collection("user").findOne(userFilter);

    req.session = sessionData.session;
    req.user = {
      id: sessionData.user.id,
      email: sessionData.user.email,
      name: sessionData.user.name,
      role: dbUser?.role || sessionData.user.role || "buyer",
      status: dbUser?.status || sessionData.user.status || "active",
    };

    next();
  } catch (error) {
    next(error);
  }
}