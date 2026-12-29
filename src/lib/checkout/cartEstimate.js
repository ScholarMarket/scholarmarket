/**
 * Server-side cart estimate.
 *
 * Every item is priced exactly like its own checkout intent, then summed per
 * asset. Amounts in different assets are never added together.
 */

import { findMaterial } from '@/lib/checkout/discountVerifier';
import { priceCheckoutItem } from '@/lib/checkout/pricing';
import { formatStroops, toStroops } from '@/lib/checkout/amounts';
import { loadBundle } from '@/lib/marketplace/bundles';
import { BUNDLE_ID_PREFIX, DEFAULT_CART_ASSET } from '@/lib/cart/constants';

async function findCartItem(db, id) {
  if (!id.startsWith(BUNDLE_ID_PREFIX)) return findMaterial(id, db);
  const bundle = await loadBundle(db, id.slice(BUNDLE_ID_PREFIX.length));
  if (!bundle || bundle.materials.length === 0) return null;
  return { price: bundle.effectivePrice, currency: bundle.bundle.currency || bundle.bundle.asset };
}

/**
 * @param {object} params
 * @param {import('mongodb').Db} params.db
 * @param {string[]} params.materialIds
 * @param {string | null} [params.discountCode]
 * @param {string | null} [params.buyerIp]
 * @returns {Promise<{ items: object[], totals: object[], unavailable: string[] }>}
 */
export async function estimateCart({ db, materialIds, discountCode, buyerIp }) {
  const found = await Promise.all(
    materialIds.map(async (id) => ({ id, item: await findCartItem(db, id) }))
  );
  const available = found.filter(({ item }) => item && !item.unavailable);
  const unavailable = found.filter(({ item }) => !item || item.unavailable).map(({ id }) => id);

  const price = async ({ id, item }, location) => {
    const asset = item.currency || DEFAULT_CART_ASSET;
    const { amounts, checkoutWithTax } = await priceCheckoutItem({
      materialId: id,
      price: item.price,
      asset,
      discountCode,
      db,
      ...location,
    });
    return { line: { materialId: id, asset, ...amounts }, geolocation: checkoutWithTax.geolocation };
  };

  const items = [];
  if (available.length > 0) {
    // Geolocating the buyer is a network call, so only the first item does it
    // and the rest reuse the country it resolved to.
    const first = await price(available[0], { buyerIp });
    const buyerCountry = first.geolocation?.countryCode;
    const location = buyerCountry ? { buyerCountry } : { buyerIp };
    const rest = await Promise.all(available.slice(1).map((entry) => price(entry, location)));
    items.push(first.line, ...rest.map(({ line }) => line));
  }

  const byAsset = new Map();
  for (const line of items) {
    const sum = byAsset.get(line.asset) || { subtotal: 0n, discount: 0n, tax: 0n, total: 0n };
    sum.subtotal += toStroops(line.originalAmount);
    sum.discount += toStroops(line.discountAmount);
    sum.tax += toStroops(line.taxAmount);
    sum.total += toStroops(line.totalAmount);
    byAsset.set(line.asset, sum);
  }

  const totals = [...byAsset].map(([asset, sum]) => ({
    asset,
    subtotal: formatStroops(sum.subtotal),
    discount: formatStroops(sum.discount),
    tax: formatStroops(sum.tax),
    total: formatStroops(sum.total),
  }));

  return { items, totals, unavailable };
}
