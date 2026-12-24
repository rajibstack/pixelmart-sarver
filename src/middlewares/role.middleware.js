export function checkBlocked(req, res, next) {
  if (!req.user?.id) {
    return res.status(401).json({
      success: false,
      code: "UNAUTHORIZED",
      message: "Unauthorized",
    });
  }

  if (String(req.user.status || "").toLowerCase() === "blocked") {
    return res.status(403).json({
      success: false,
      code: "ACCOUNT_BLOCKED",
      message: "Your account is blocked",
    });
  }

  return next();
}

export function requireRole(...allowedRoles) {
  const normalizedAllowed = allowedRoles.map((role) => String(role).toLowerCase());

  return (req, res, next) => {
    if (!req.user?.id) {
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "Unauthorized",
      });
    }

    if (String(req.user.status || "").toLowerCase() === "blocked") {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_BLOCKED",
        message: "Your account is blocked",
      });
    }

    const currentRole = String(req.user.role || "").toLowerCase();
    if (!normalizedAllowed.includes(currentRole)) {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN",
        message: "Forbidden",
      });
    }

    return next();
  };
}

export const verifyAdmin = requireRole("admin");
export const verifySeller = requireRole("seller", "admin");
export const verifyBuyer = requireRole("buyer", "seller", "admin");