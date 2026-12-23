/**
 * Pricing for one checkout item.
 *
 * Shared by POST /api/checkout/initiate, which stores the result as the
 * checkout intent, and GET /api/checkout/estimate, which shows it in the cart,
 * so the cart can't display a different amount from the one charged.
 */

import { applyTaxToCheckout } from '@/lib/checkout/taxEstimator';
import { verifyDiscount } from '@/lib/checkout/discountVerifier';
import { applyDiscountBps, formatStroops, percentToBps, toStroops } from '@/lib/checkout/amounts';

/**
 * Apply the discount code, then tax, to a database price.
 *
 * @param {object} params
 * @param {string} params.materialId
 * @param {number} params.price          Price from the database, never the client
 * @param {string | object} params.asset
 * @param {string | null} [params.discountCode]
 * @param {string | null} [params.buyerIp]       From the trusted proxy hop
 * @param {string} [params.buyerCountry]         Only a country the server derived itself
 * @param {string} [params.buyerAddress]
 * @param {import('mongodb').Db | null} [params.db]  Reused for the discount lookup
 * @returns {Promise<{ amounts: object, checkoutWithTax: object }>}
 *   `amounts` holds 7-decimal strings computed from integer stroops.
 */
export async function priceCheckoutItem({
  materialId,
  price,
  asset,
  discountCode,
  buyerIp,
  buyerCountry,
  buyerAddress,
  db = null,
}) {
  let discountPercentage = 0;
  if (discountCode) {
    const discountResult = await verifyDiscount(discountCode, materialId, db);
    if (discountResult.valid) {
      discountPercentage = discountResult.discountAmountPercent || 0;
    }
  }

  // Exact stroop arithmetic: discount in basis points, rounded half-up once.
  const baseStroops = toStroops(price);
  const discountBps = percentToBps(discountPercentage);
  const { discountStroops, finalStroops } = applyDiscountBps(baseStroops, discountBps);

  const checkoutWithTax = await applyTaxToCheckout({
    materialId,
    amount: Number(formatStroops(finalStroops)),
    asset,
    buyerIp,
    buyerCountry,
    buyerAddress,
  });

  return {
    amounts: {
      originalAmount: formatStroops(baseStroops),
      discountPercentage,
      discountBps: Number(discountBps),
      discountAmount: formatStroops(discountStroops),
      finalBaseAmount: formatStroops(finalStroops),
      taxAmount: formatStroops(toStroops(checkoutWithTax.taxAmount)),
      taxRateBps: checkoutWithTax.taxRateBps,
      totalAmount: formatStroops(toStroops(checkoutWithTax.totalAmount)),
    },
    checkoutWithTax,
  };
}
