import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

export function requireOwner(collectionName, ownerField = "sellerId", paramName = "id") {
  return async (req, res, next) => {
    try {
      if (!req.user?.id) {
        return res.status(401).json({
          success: false,
          code: "UNAUTHORIZED",
          message: "Unauthorized",
        });
      }

      const resourceId = req.params[paramName];

      if (!ObjectId.isValid(resourceId)) {
        return res.status(400).json({
          success: false,
          code: "INVALID_ID",
          message: "Invalid resource ID",
        });
      }

      const db = getDB();
      const doc = await db
        .collection(collectionName)
        .findOne({ _id: new ObjectId(resourceId) });

      if (!doc) {
        return res.status(404).json({
          success: false,
          code: "NOT_FOUND",
          message: "Resource not found",
        });
      }

      const isAdmin = String(req.user.role || "").toLowerCase() === "admin";
      const isOwner = String(doc[ownerField] || "") === String(req.user.id);

      if (!isAdmin && !isOwner) {
        return res.status(403).json({
          success: false,
          code: "NOT_OWNER",
          message: "You do not own this resource",
        });
      }

      req.resource = doc;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}