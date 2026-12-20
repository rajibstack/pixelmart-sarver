import { ObjectId } from "mongodb";
import { getDB } from "../config/db.js";

export function requireOwner(collectionName, ownerField = "sellerId", paramName = "id") {
  return async (req, res, next) => {
    try {
      const resourceId = req.params[paramName];

      if (!ObjectId.isValid(resourceId)) {
        return res.status(400).json({
          success: false,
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
          message: "Resource not found",
        });
      }

      const isAdmin = req.user?.role === "admin";
      const isOwner = String(doc[ownerField]) === String(req.user?.id);

      if (!isAdmin && !isOwner) {
        return res.status(403).json({
          success: false,
          message: "You do not own this resource",
        });
      }

      req.resource = doc;
      next();
    } catch (error) {
      next(error);
    }
  };
}