import { fromNodeHeaders } from "better-auth/node";
import { ObjectId } from "mongodb";
import { getAuth } from "../config/auth.js";
import { getDB } from "../config/db.js";

function buildHeadersWithBearer(req) {
  const headers = fromNodeHeaders(req.headers);
  const authHeader = String(req.headers?.authorization || "").trim();

  if (!headers.get("authorization") && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token) {
      headers.set("authorization", `Bearer ${token}`);
    }
  }
  return headers;
}

function hasCredentials(req) {
  const authHeader = String(req.headers?.authorization || "").trim();
  const hasBearer = /^Bearer\s+\S+/i.test(authHeader);
  const hasCookieHeader = Boolean(String(req.headers?.cookie || "").trim());
  const hasParsedCookies = Boolean(req.cookies && Object.keys(req.cookies).length > 0);
  return hasBearer || hasCookieHeader || hasParsedCookies;
}

export async function verifyToken(req, res, next) {
  try {
    if (!hasCredentials(req)) {
      return res.status(401).json({
        success: false,
        code: "TOKEN_MISSING",
        message: "Authentication token or session is missing",
      });
    }

    const auth = getAuth();
    const sessionData = await auth.api.getSession({
      headers: buildHeadersWithBearer(req),
    });

    if (!sessionData || !sessionData.session || !sessionData.user) {
      return res.status(401).json({
        success: false,
        code: "TOKEN_INVALID_OR_EXPIRED",
        message: "Invalid or expired token/session",
      });
    }

    if (
      sessionData.session.expiresAt &&
      new Date(sessionData.session.expiresAt).getTime() <= Date.now()
    ) {
      return res.status(401).json({
        success: false,
        code: "TOKEN_EXPIRED",
        message: "Session has expired",
      });
    }

    const db = getDB();
    const rawId = String(sessionData.user.id || "");
    const email = String(sessionData.user.email || "").toLowerCase();

    const lookupConditions = [];
    if (rawId) {
      lookupConditions.push({ id: rawId }, { _id: rawId });
      if (ObjectId.isValid(rawId)) {
        lookupConditions.push({ _id: new ObjectId(rawId) });
      }
    }
    if (email) {
      lookupConditions.push({ email });
    }

    const dbUser =
      lookupConditions.length > 0
        ? await db.collection("user").findOne(
            { $or: lookupConditions },
            { projection: { _id: 1, id: 1, email: 1, name: 1, role: 1, status: 1 } }
          )
        : null;

    const authoritativeId = String(dbUser?.id || dbUser?._id || sessionData.user.id);
    const authoritativeRole = String(
      dbUser?.role || sessionData.user.role || "buyer"
    ).toLowerCase();
    const authoritativeStatus = String(
      dbUser?.status || sessionData.user.status || "active"
    ).toLowerCase();

    req.session = sessionData.session;
    req.user = {
      id: authoritativeId,
      email: dbUser?.email || sessionData.user.email,
      name: dbUser?.name || sessionData.user.name,
      role: authoritativeRole,
      status: authoritativeStatus,
    };

    return next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      code: "TOKEN_VERIFICATION_FAILED",
      message: error?.message || "Token or session verification failed",
    });
  }
}

export const verifySession = verifyToken;