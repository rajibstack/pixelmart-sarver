import { getDB } from "../config/db.js";

const CONFIG_COLLECTION = "platform_config";
const CONFIG_DOC_ID = "global_coupons";

function normalizeCode(code = "") {
  return String(code || "").trim().toUpperCase();
}

function getCouponsCollection(db) {
  return db.collection(CONFIG_COLLECTION);
}

export async function listCoupons(req, res, next) {
  try {
    const db = getDB();
    const doc = await getCouponsCollection(db).findOne({ _id: CONFIG_DOC_ID });
    const coupons = Array.isArray(doc?.coupons) ? doc.coupons : [];

    res.status(200).json({
      success: true,
      data: coupons,
    });
  } catch (error) {
    next(error);
  }
}

export async function createCoupon(req, res, next) {
  try {
    const db = getDB();
    const code = normalizeCode(req.body?.code);
    const discountType = String(req.body?.discountType || "percentage").toLowerCase();
    const discountValue = Number(req.body?.discountValue);
    const minOrderAmount = Number(req.body?.minOrderAmount ?? 0);
    const maxDiscountAmount =
      req.body?.maxDiscountAmount !== undefined && req.body?.maxDiscountAmount !== ""
        ? Number(req.body.maxDiscountAmount)
        : null;
    const usageLimit = Number(req.body?.usageLimit ?? 100);
    const perUserLimit = Number(req.body?.perUserLimit ?? 1);
    const expiresAt = new Date(req.body?.expiresAt);

    if (!code || !/^[A-Z0-9_-]{3,24}$/.test(code)) {
      return res.status(400).json({
        success: false,
        message: "Coupon code must be 3-24 uppercase alphanumeric characters.",
      });
    }

    if (!["percentage", "fixed"].includes(discountType)) {
      return res.status(400).json({
        success: false,
        message: "discountType must be percentage or fixed.",
      });
    }

    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      return res.status(400).json({
        success: false,
        message: "discountValue must be greater than 0.",
      });
    }

    if (discountType === "percentage" && discountValue > 90) {
      return res.status(400).json({
        success: false,
        message: "Percentage discount cannot exceed 90%.",
      });
    }

    if (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
      return res.status(400).json({
        success: false,
        message: "expiresAt must be a valid future date.",
      });
    }

    if (!Number.isInteger(usageLimit) || usageLimit < 1) {
      return res.status(400).json({
        success: false,
        message: "usageLimit must be an integer >= 1.",
      });
    }

    if (!Number.isInteger(perUserLimit) || perUserLimit < 1) {
      return res.status(400).json({
        success: false,
        message: "perUserLimit must be an integer >= 1.",
      });
    }

    const col = getCouponsCollection(db);
    await col.updateOne(
      { _id: CONFIG_DOC_ID },
      { $setOnInsert: { coupons: [] } },
      { upsert: true }
    );

    const existingDoc = await col.findOne({
      _id: CONFIG_DOC_ID,
      "coupons.code": code,
    });

    if (existingDoc) {
      return res.status(409).json({
        success: false,
        message: "Coupon code already exists.",
      });
    }

    const coupon = {
      code,
      discountType,
      discountValue,
      minOrderAmount: Number.isFinite(minOrderAmount) && minOrderAmount > 0 ? minOrderAmount : 0,
      maxDiscountAmount:
        maxDiscountAmount !== null && Number.isFinite(maxDiscountAmount) && maxDiscountAmount > 0
          ? maxDiscountAmount
          : null,
      usageLimit,
      usedCount: 0,
      perUserLimit,
      usedBy: [],
      expiresAt,
      isActive: true,
      createdBy: req.user.id,
      createdAt: new Date(),
    };

    await col.updateOne(
      { _id: CONFIG_DOC_ID },
      { $push: { coupons: coupon } }
    );

    res.status(201).json({
      success: true,
      data: coupon,
    });
  } catch (error) {
    next(error);
  }
}

export async function validateAndComputeCoupon({ db, code, userId, subtotal }) {
  const normalizedCode = normalizeCode(code);
  const cleanSubtotal = Number(subtotal || 0);

  if (!normalizedCode) {
    return { valid: false, status: 400, message: "Coupon code is required." };
  }

  if (!Number.isFinite(cleanSubtotal) || cleanSubtotal <= 0) {
    return { valid: false, status: 400, message: "Order subtotal must be greater than 0." };
  }

  const doc = await getCouponsCollection(db).findOne(
    { _id: CONFIG_DOC_ID, "coupons.code": normalizedCode },
    { projection: { "coupons.$": 1 } }
  );

  const coupon = doc?.coupons?.[0];
  if (!coupon || coupon.isActive === false) {
    return { valid: false, status: 404, message: "Invalid or inactive coupon code." };
  }

  const now = new Date();
  if (new Date(coupon.expiresAt) <= now) {
    return { valid: false, status: 400, message: "This coupon has expired." };
  }

  if (Number(coupon.usedCount || 0) >= Number(coupon.usageLimit || 0)) {
    return { valid: false, status: 400, message: "Coupon usage limit has been reached." };
  }

  const usedBy = Array.isArray(coupon.usedBy) ? coupon.usedBy : [];
  const userUses = usedBy.filter((entry) => String(entry?.userId || entry) === String(userId)).length;
  const perUserLimit = Number(coupon.perUserLimit ?? 1);

  if (userUses >= perUserLimit) {
    return {
      valid: false,
      status: 409,
      message: "You have already used this coupon the maximum allowed times.",
    };
  }

  const minOrderAmount = Number(coupon.minOrderAmount || 0);
  if (cleanSubtotal < minOrderAmount) {
    return {
      valid: false,
      status: 400,
      message: `Minimum order amount for this coupon is $${minOrderAmount.toFixed(2)}.`,
    };
  }

  let discountAmount =
    coupon.discountType === "fixed"
      ? Number(coupon.discountValue || 0)
      : (cleanSubtotal * Number(coupon.discountValue || 0)) / 100;

  if (coupon.maxDiscountAmount !== null && coupon.maxDiscountAmount !== undefined) {
    discountAmount = Math.min(discountAmount, Number(coupon.maxDiscountAmount));
  }

  discountAmount = Math.max(0, Math.min(cleanSubtotal, Number(discountAmount.toFixed(2))));
  const finalTotal = Number((cleanSubtotal - discountAmount).toFixed(2));

  return {
    valid: true,
    coupon: {
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      discountAmount,
      subtotal: cleanSubtotal,
      finalTotal,
    },
  };
}

export async function previewCoupon(req, res, next) {
  try {
    const db = getDB();
    const { code, subtotal } = req.body || {};

    const result = await validateAndComputeCoupon({
      db,
      code,
      userId: req.user.id,
      subtotal,
    });

    if (!result.valid) {
      return res.status(result.status || 400).json({
        success: false,
        message: result.message,
      });
    }

    res.status(200).json({
      success: true,
      data: result.coupon,
    });
  } catch (error) {
    next(error);
  }
}

export async function consumeCouponForOrder({ db, code, userId, subtotal }) {
  const check = await validateAndComputeCoupon({ db, code, userId, subtotal });
  if (!check.valid) return check;

  const normalizedCode = check.coupon.code;
  const perUserLimit = Number(reqPerUserFallback(code) ?? 1);
  const now = new Date();

  const updated = await getCouponsCollection(db).findOneAndUpdate(
    {
      _id: CONFIG_DOC_ID,
      coupons: {
        $elemMatch: {
          code: normalizedCode,
          isActive: { $ne: false },
          expiresAt: { $gt: now },
          $expr: { $lt: ["$usedCount", "$usageLimit"] },
        },
      },
    },
    {
      $inc: { "coupons.$.usedCount": 1 },
      $push: {
        "coupons.$.usedBy": {
          userId: String(userId),
          usedAt: now,
        },
      },
    },
    { returnDocument: "after" }
  );

  const doc = updated?.value || updated;
  const matched = Array.isArray(doc?.coupons)
    ? doc.coupons.find((c) => c.code === normalizedCode)
    : null;

  if (!matched) {
    return {
      valid: false,
      status: 409,
      message: "Coupon could not be applied due to usage or expiry limits.",
    };
  }

  const countForUser = (matched.usedBy || []).filter(
    (u) => String(u?.userId || u) === String(userId)
  ).length;

  if (countForUser > Number(matched.perUserLimit ?? perUserLimit)) {
    await getCouponsCollection(db).updateOne(
      { _id: CONFIG_DOC_ID, "coupons.code": normalizedCode },
      {
        $inc: { "coupons.$.usedCount": -1 },
        $pop: { "coupons.$.usedBy": 1 },
      }
    );
    return {
      valid: false,
      status: 409,
      message: "You have already used this coupon.",
    };
  }

  return check;
}

function reqPerUserFallback() {
  return 1;
}