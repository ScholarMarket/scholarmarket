'use client';

import { useCallback, useEffect, useState } from 'react';
import { purchaseService } from '@/services/purchaseService';

/**
 * Prices the cart on the server through GET /api/checkout/estimate.
 *
 * An estimate is only returned for the exact items and code it was made for:
 * after a change, `status` is 'loading' and `estimate` null until the new one
 * arrives, so an outdated total is never shown.
 *
 * @param {object} params
 * @param {string[]} params.materialIds
 * @param {string | null} [params.discountCode]
 * @param {boolean} [params.enabled]
 * @returns {{ status: 'idle'|'loading'|'ready'|'error', estimate: object | null, retry: () => void }}
 */
export function useCartEstimate({ materialIds, discountCode = null, enabled = true }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  const ids = materialIds.join(',');
  const key = `${attempt}|${discountCode || ''}|${ids}`;

  useEffect(() => {
    if (!enabled || !ids) return undefined;
    const controller = new AbortController();
    purchaseService
      .estimateCart(ids.split(','), discountCode, { signal: controller.signal })
      .then((estimate) => {
        if (!controller.signal.aborted) setResult({ key, status: 'ready', estimate });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key, status: 'error', estimate: null });
      });
    return () => controller.abort();
  }, [enabled, ids, discountCode, key]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  if (!ids) return { status: 'idle', estimate: null, retry };
  if (result?.key !== key) return { status: enabled ? 'loading' : 'idle', estimate: null, retry };
  return { status: result.status, estimate: result.estimate, retry };
}
