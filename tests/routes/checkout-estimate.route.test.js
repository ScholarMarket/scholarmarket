import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null }));

vi.mock('@/lib/mongodb', () => ({ getDb: async () => state.db }));
vi.mock('@/lib/api/auth', () => ({ getUserFromCookie: async () => ({ id: 'u1', walletAddress: 'GBUYER' }) }));
vi.mock('@/lib/api/rateLimit', () => ({ checkRateLimit: () => ({ allowed: true }) }));
vi.mock('@/lib/api/idempotency', () => ({ withIdempotency: (handler) => handler }));
vi.mock('@/lib/stellar/horizonClient', () => ({ checkBuyerTrustline: async () => ({ hasTrustline: true }) }));
vi.mock('@/lib/stellar/checkoutService', () => ({ calculateDynamicFee: async () => ({ feeStroops: 100 }) }));

import { GET } from '@/app/api/checkout/estimate/route';
import { POST } from '@/app/api/checkout/initiate/route';

const BUYER_IP = '203.0.113.7';
let intents;

function createDb({ materials = [], promos = [], bundles = [] }) {
  const byId = (docs) => ({ findOne: async ({ _id }) => docs.find((doc) => String(doc._id) === String(_id)) ?? null });
  const collections = {
    materials: { ...byId(materials), find: () => ({ toArray: async () => materials }) },
    bundles: byId(bundles),
    promo_codes: { findOne: async ({ code }) => promos.find((promo) => promo.code === code) ?? null },
    discount_codes: { findOne: async () => null },
    checkout_intents: {
      insertOne: async (doc) => { intents.push(doc); return { insertedId: `i${intents.length}` }; },
      updateOne: async () => ({}),
    },
  };
  return { collection: (name) => collections[name] };
}

async function estimate(query) {
  const response = await GET(new Request(`http://localhost/api/checkout/estimate?${new URLSearchParams(query)}`, {
    headers: { 'x-forwarded-for': BUYER_IP },
  }));
  return { status: response.status, body: await response.json() };
}

async function initiate(materialId, asset, discountCode) {
  const response = await POST(new Request('http://localhost/api/checkout/initiate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': BUYER_IP },
    body: JSON.stringify({ materialId, amount: 1, asset, discountCode }),
  }));
  expect(response.status).toBe(201);
  return intents.at(-1);
}

beforeEach(() => {
  intents = [];
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ countryCode: 'DE', country: 'Germany' })));
});

const materials = [
  { _id: 'xlm-1', title: 'A', price: 9.99, visibility: 'public' },
  { _id: 'usdc-1', title: 'B', price: 0.0000003, currency: 'USDC', visibility: 'public' },
  { _id: 'xlm-2', title: 'C', price: 3.3333333, visibility: 'public' },
  { _id: 'usdc-2', title: 'D', price: 20, currency: 'USDC', visibility: 'public' },
];

describe('GET /api/checkout/estimate', () => {
  it.each([[undefined], ['THIRD']])('matches the checkout intents for a mixed-asset cart (code: %s)', async (code) => {
    state.db = createDb({ materials, promos: [{ code: 'THIRD', discountPct: 33.33, active: true, materialIds: ['xlm-1', 'usdc-2'] }] });
    const { status, body } = await estimate({
      materialIds: materials.map((m) => m._id).join(','), ...(code ? { discountCode: code } : {}),
    });
    expect(status).toBe(200);

    const expected = {};
    for (const line of body.items) {
      const intent = await initiate(line.materialId, line.asset, code);
      for (const field of ['originalAmount', 'discountAmount', 'finalBaseAmount', 'taxAmount', 'taxRateBps', 'totalAmount']) {
        expect(line[field], `${line.materialId} ${field}`).toBe(intent[field]);
      }
      expect(intent.taxRateBps).toBe(1900);
      expected[intent.asset] = (expected[intent.asset] ?? 0n) + BigInt(intent.totalAmount.replace('.', ''));
    }
    expect(intents).toHaveLength(4);
    expect(intents.some((intent) => Number(intent.discountAmount) > 0)).toBe(Boolean(code));

    // One total per asset, each the exact sum of its own intents.
    expect(body.totals.map(({ asset }) => asset)).toEqual(['XLM', 'USDC']);
    for (const { asset, total } of body.totals) {
      expect(BigInt(total.replace('.', ''))).toBe(expected[asset]);
    }
  });

  it('reports the network fee on its own, in XLM', async () => {
    state.db = createDb({ materials });
    const { body } = await estimate({ materialIds: 'usdc-1,usdc-2' });
    expect(body.networkFee).toEqual({ asset: 'XLM', amount: '0.0000200' });
    expect(body.totals).toHaveLength(1);
  });

  it('geolocates the buyer once and ignores a client-supplied country', async () => {
    state.db = createDb({ materials });
    const { body } = await estimate({ materialIds: 'xlm-1,xlm-2,usdc-2', buyerCountry: 'AE', buyerIp: '1.1.1.1' });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toContain(BUYER_IP);
    expect(body.items.every((line) => line.taxRateBps === 1900)).toBe(true);
  });

  it('lists missing, deleted and non-public items as unavailable', async () => {
    state.db = createDb({ materials: [
      materials[0],
      { _id: 'deleted', price: 1, visibility: 'public', deletedAt: new Date() },
      { _id: 'private', price: 1, visibility: 'private' },
    ] });
    const { body } = await estimate({ materialIds: 'missing,deleted,private,xlm-1' });
    expect(body.unavailable).toEqual(['missing', 'deleted', 'private']);
    expect(body.items.map((line) => line.materialId)).toEqual(['xlm-1']);
  });

  it('prices bundles, falling back to the sum of their materials', async () => {
    const id = 'a'.repeat(24);
    state.db = createDb({
      materials: [{ _id: id, price: 7, visibility: 'public' }],
      bundles: [{ _id: 'priced', price: 4, materialIds: [id] }, { _id: 'summed', materialIds: [id] }],
    });
    const { body } = await estimate({ materialIds: 'bundle:priced,bundle:summed,bundle:nope' });
    expect(body.items.map((line) => line.originalAmount)).toEqual(['4.0000000', '7.0000000']);
    expect(body.unavailable).toEqual(['bundle:nope']);
  });

  it('rejects empty and oversized carts and prices duplicates once', async () => {
    state.db = createDb({ materials });
    expect((await estimate({})).status).toBe(400);
    expect((await estimate({ materialIds: Array.from({ length: 51 }, (_, i) => `m${i}`).join(',') })).status).toBe(400);
    expect((await estimate({ materialIds: 'xlm-1,xlm-1' })).body.items).toHaveLength(1);
  });
});
