import { apiClient } from '@/lib/api/apiClient';
import { cursorQuery } from '@/lib/pagination/query';
import { generateIdempotencyKey } from '@/lib/api/clientIdempotency';

function resolveIdempotencyKey(options = {}) {
  if (options.idempotencyKey === null) return undefined;
  return options.idempotencyKey || generateIdempotencyKey();
}

export const purchaseService = {
  initiateCheckout: async (checkoutData, options = {}) => {
    return apiClient('/api/checkout/initiate', {
      body: checkoutData,
      idempotencyKey: resolveIdempotencyKey(options),
    });
  },

  estimateCart: async (materialIds, discountCode, options = {}) => {
    const params = new URLSearchParams({ materialIds: materialIds.join(',') });
    if (discountCode) params.set('discountCode', discountCode);
    return apiClient(`/api/checkout/estimate?${params.toString()}`, options);
  },

  createPurchase: async (purchaseData, options = {}) => {
    return apiClient('/api/purchase', {
      body: purchaseData,
      idempotencyKey: resolveIdempotencyKey(options),
    });
  },

  checkEntitlement: async (materialId, buyerAddress) => {
    const params = new URLSearchParams({ materialId, buyerAddress });
    return apiClient(`/api/materials/access?${params.toString()}`);
  },

  startAccessRequest: async (accessRequest) => {
    return apiClient('/api/materials/access', { body: accessRequest });
  },

  checkBatchEntitlements: async (materialIds, buyerAddress) => {
    return apiClient('/api/entitlements/batch', { body: { materialIds, buyerAddress } });
  },

  getPurchaseHistory: async (cursor, limit) => {
    return apiClient(`/api/purchase${cursorQuery(cursor, limit)}`);
  },

  getPurchasedMaterials: async (cursor, limit) => {
    return apiClient(`/api/purchased-materials${cursorQuery(cursor, limit)}`);
  },
};
