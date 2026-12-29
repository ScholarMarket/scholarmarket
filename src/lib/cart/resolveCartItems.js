import { materialService } from '@/services/materialService';
import { BUNDLE_ID_PREFIX, DEFAULT_CART_ASSET } from '@/lib/cart/constants';
import { apiClient } from '@/lib/api/apiClient';

/** Shape a GET /api/bundles/[id] response as a cart item. */
export function toBundleCartItem(bundle) {
  return {
    ...bundle,
    _id: `${BUNDLE_ID_PREFIX}${bundle.id}`,
    title: bundle.name || bundle.title,
    price: bundle.price ?? bundle.total,
    currency: bundle.currency || bundle.asset || DEFAULT_CART_ASSET,
    isBundle: true,
  };
}

async function fetchCartItem(id) {
  if (!id.startsWith(BUNDLE_ID_PREFIX)) return materialService.getMaterialDetail(id);
  const bundleId = id.slice(BUNDLE_ID_PREFIX.length);
  const bundle = await apiClient(`/api/bundles/${encodeURIComponent(bundleId)}`);
  return bundle.materials?.length ? toBundleCartItem(bundle) : null;
}

/**
 * Fetch current data for stored cart IDs.
 *
 * `gone` items were deleted or unpublished (or the ID is malformed) and can be
 * dropped. `failed` ones hit a network or server error and may still exist, so
 * callers must keep them.
 *
 * @param {string[]} ids
 * @returns {Promise<{ items: object[], gone: string[], failed: string[] }>}
 */
export async function resolveCartItems(ids) {
  const results = await Promise.allSettled(ids.map(fetchCartItem));
  const resolved = { items: [], gone: [], failed: [] };
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      if (result.value) resolved.items.push(result.value);
      else resolved.gone.push(ids[index]);
    } else if (result.reason?.status === 404 || result.reason?.status === 400) {
      resolved.gone.push(ids[index]);
    } else {
      resolved.failed.push(ids[index]);
    }
  });
  return resolved;
}
