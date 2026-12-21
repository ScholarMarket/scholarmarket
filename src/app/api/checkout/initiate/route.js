export const dynamic = "force-dynamic";

import { NextResponse } from 'next/server';
import { getUserFromCookie } from "@/lib/api/auth";
import { applyTaxToCheckout } from '@/lib/checkout/taxEstimator';
import { getDb } from '@/lib/mongodb';
import { findMaterial, verifyDiscount } from '@/lib/checkout/discountVerifier';
import { checkBuyerTrustline } from '@/lib/stellar/horizonClient';
import { withApiHardening } from "@/lib/api/hardening";
import { withIdempotency } from "@/lib/api/idempotency";
import { API_RATE_LIMITS } from "@/lib/api/rateLimitConfig";
import { withRequestLogger } from "@/lib/logger";
import { CHECKOUT_INTENT_TTL_SECONDS } from "@/lib/db/ttl";
import { checkoutMemoHash } from '@/lib/stellar/checkoutMemo';

const handleInitiateCheckout = withIdempotency(async function initiateCheckoutHandler(req, context, requestLogger) {
  try {
    const user = await getUserFromCookie(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { materialId, amount, asset, buyerIp, buyerCountry, discountCode } = body;

    // Validate required fields
    if (!materialId) {
      return NextResponse.json({ error: 'Missing materialId' }, { status: 400 });
    }

    if (!amount || amount <= 0) {
      return NextResponse.json({ error: 'Invalid amount' }, { status: 400 });
    }

    if (!asset) {
      return NextResponse.json({ error: 'Missing asset' }, { status: 400 });
    }

    // Resolve material to verify standard pricing and prevent price tampering
    const material = await findMaterial(materialId);
    let basePrice = amount;
    if (material) {
      basePrice = material.price;
    }

    // Verify discount code if supplied
    let discountPercentage = 0;
    let finalBaseAmount = basePrice;
    if (discountCode) {
      const discountResult = await verifyDiscount(discountCode, materialId);
      if (discountResult.valid) {
        discountPercentage = discountResult.discountAmountPercent || 0;
        finalBaseAmount = basePrice * (1 - discountPercentage / 100);
      }
    }

    const buyerAddress = user.walletAddress || user.address || user.id;

    // Verify buyer holds an active trustline for the payment asset
    const assetCode = typeof asset === 'string' ? asset : asset.code || asset;
    const issuerAddress = typeof asset === 'object' ? asset.issuer : undefined;
    const trustlineCheck = await checkBuyerTrustline(buyerAddress, assetCode, issuerAddress);

    if (!trustlineCheck.hasTrustline) {
      return NextResponse.json({
        error: 'missing_trustline',
        message: trustlineCheck.instructions.message,
        instructions: trustlineCheck.instructions,
      }, { status: 400 });
    }

    // Get buyer IP from request if not provided
    const ipAddress = buyerIp || req.headers.get('x-forwarded-for')?.split(',')[0] || req.headers.get('x-real-ip') || null;

    // Apply tax estimation to the verified and discounted base amount
    const checkoutWithTax = await applyTaxToCheckout({
      materialId,
      amount: finalBaseAmount,
      asset,
      buyerIp: ipAddress,
      buyerCountry,
      buyerAddress,
    });

    // Store checkout intent in database for later processing
    const db = await getDb();
    const checkoutIntent = {
      materialId,
      buyerAddress,
      originalAmount: basePrice,
      discountCode: discountCode || null,
      discountPercentage,
      discountAmount: basePrice - finalBaseAmount,
      taxAmount: checkoutWithTax.taxAmount,
      taxRateBps: checkoutWithTax.taxRateBps,
      totalAmount: checkoutWithTax.totalAmount,
      asset,
      geolocation: checkoutWithTax.geolocation,
      status: 'initiated',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + CHECKOUT_INTENT_TTL_SECONDS * 1000),
    };

    const result = await db.collection('checkout_intents').insertOne(checkoutIntent);
    const checkoutId = String(result.insertedId);
    const checkoutMemo = checkoutMemoHash(checkoutId);
    await db.collection('checkout_intents').updateOne(
      { _id: result.insertedId },
      { $set: { checkoutId, checkoutMemo } },
    );

    return NextResponse.json({
      success: true,
      checkoutId,
      checkout: {
        ...checkoutWithTax,
        checkoutId,
        checkoutMemo,
        expiresAt: checkoutIntent.expiresAt,
        discountCode: checkoutIntent.discountCode,
        discountPercentage: checkoutIntent.discountPercentage,
        discountAmount: checkoutIntent.discountAmount,
        originalAmount: checkoutIntent.originalAmount,
      },
    }, { status: 201 });
  } catch (err) {
    requestLogger?.error?.({ err }, "POST /api/checkout/initiate error");
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}, { route: "/api/checkout/initiate" });

/**
 * POST /api/checkout/initiate
 * Initiates a checkout with tax estimation based on buyer's geolocation
 */
export const POST = withRequestLogger(async function POST(req, context, requestLogger) {
  return withApiHardening(req, {
    route: "/api/checkout/initiate",
    rateLimit: API_RATE_LIMITS["/api/checkout/initiate"],
    key: async (request) => {
      const user = await getUserFromCookie(request);
      return user?.walletAddress || user?.address || user?.id || null;
    },
  }, async (hardeningLogger) => handleInitiateCheckout(req, context, hardeningLogger || requestLogger));
});

/**
 * GET /api/checkout/initiate
 * Get tax estimation without creating a checkout intent
 */
export const GET = withRequestLogger(async function GET(req, context, requestLogger) {
  return withApiHardening(req, {
    route: "/api/checkout/initiate",
    rateLimit: API_RATE_LIMITS["/api/checkout/initiate"],
  }, async () => {
  try {
    const { searchParams } = new URL(req.url);
    const amount = parseFloat(searchParams.get('amount'));
    const asset = searchParams.get('asset');
    const buyerIp = searchParams.get('buyerIp');
    const buyerCountry = searchParams.get('buyerCountry');

    if (!amount || amount <= 0) {
      return NextResponse.json({ error: 'Invalid amount' }, { status: 400 });
    }

    const checkoutWithTax = await applyTaxToCheckout({
      amount,
      asset,
      buyerIp,
      buyerCountry,
    });

    return NextResponse.json({
      success: true,
      estimation: checkoutWithTax,
    });
  } catch (err) {
    requestLogger.error({ err }, "GET /api/checkout/initiate error");
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
  });
});
