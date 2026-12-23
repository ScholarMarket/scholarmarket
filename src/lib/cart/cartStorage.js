import { MAX_CART_ITEMS } from '@/lib/cart/constants';

/**
 * Cart persistence. Only item IDs are stored: titles and prices are refetched
 * on load so the cart never shows stale ones. Bump the version in the key when
 * the stored shape changes; older carts are then ignored rather than misread.
 */
export const CART_STORAGE_KEY = 'scholarmarket.cart.v1';

export function cartItemId(item) {
  return String(item?._id || item?.id || '');
}

/** Parse a stored value into unique IDs. Anything malformed is an empty cart. */
export function parseCartIds(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter((id) => typeof id === 'string' && id);
    return [...new Set(ids)].slice(0, MAX_CART_ITEMS);
  } catch {
    return [];
  }
}

export function readCartIds() {
  try {
    return parseCartIds(window.localStorage.getItem(CART_STORAGE_KEY));
  } catch {
    // Storage can be blocked (private mode, site settings).
    return [];
  }
}

/**
 * Store the IDs unless the same set is already there. Skipping equal sets
 * keeps two tabs from echoing each other's writes back and forth.
 */
export function writeCartIds(ids) {
  const next = [...new Set(ids)];
  const current = readCartIds();
  if (next.length === current.length && next.every((id) => current.includes(id))) return;
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // The cart still works for this page view.
  }
}
