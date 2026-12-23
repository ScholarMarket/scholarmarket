export const dynamic = "force-dynamic";

import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { withApiHardening } from '@/lib/api/hardening';
import { API_RATE_LIMITS } from '@/lib/api/rateLimitConfig';
import { withRequestLogger } from '@/lib/logger';
import { MAX_CART_ITEMS } from '@/lib/cart/constants';
import { estimateCart } from '@/lib/checkout/cartEstimate';
import { formatStroops } from '@/lib/checkout/amounts';
import { getTrustedClientIp } from '@/lib/checkout/buyerLocation';
import { calculateDynamicFee } from '@/lib/stellar/checkoutService';

/**
 * GET /api/checkout/estimate?materialIds=a,b&discountCode=CODE
 *
 * Prices a whole cart without creating checkout intents. Prices, discounts and
 * the tax region are all resolved on the server, as in checkout/initiate.
 * Items that no longer exist or aren't public are listed in `unavailable`.
 */
export const GET = withRequestLogger(async function GET(req, context, requestLogger) {
  return withApiHardening(req, {
    route: '/api/checkout/estimate',
    rateLimit: API_RATE_LIMITS['/api/checkout/estimate'],
  }, async () => {
    try {
      const { searchParams } = new URL(req.url);
      const materialIds = [...new Set(
        (searchParams.get('materialIds') || '').split(',').map((id) => id.trim()).filter(Boolean)
      )];

      if (materialIds.length === 0) {
        return NextResponse.json({ error: 'Missing materialIds' }, { status: 400 });
      }
      if (materialIds.length > MAX_CART_ITEMS) {
        return NextResponse.json({ error: `At most ${MAX_CART_ITEMS} items can be estimated` }, { status: 400 });
      }

      const [estimate, { feeStroops }] = await Promise.all([
        estimateCart({
          db: await getDb(),
          materialIds,
          discountCode: searchParams.get('discountCode'),
          buyerIp: getTrustedClientIp(req.headers),
        }),
        calculateDynamicFee(),
      ]);

      return NextResponse.json({
        success: true,
        ...estimate,
        // Stellar charges per operation, one payment per item, always in XLM.
        networkFee: {
          asset: 'XLM',
          amount: formatStroops(BigInt(feeStroops) * BigInt(estimate.items.length)),
        },
      }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (err) {
      requestLogger?.error?.({ err }, 'GET /api/checkout/estimate error');
      return NextResponse.json({ error: 'Server error' }, { status: 500 });
    }
  });
});
