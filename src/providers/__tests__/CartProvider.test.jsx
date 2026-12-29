import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { toast, getMaterialDetail, estimateCart, createPurchase, apiClient } = vi.hoisted(() => ({
  toast: { show: vi.fn(() => 'toast'), update: vi.fn() },
  getMaterialDetail: vi.fn(),
  estimateCart: vi.fn(),
  createPurchase: vi.fn(),
  apiClient: vi.fn(),
}));

vi.mock('@/hooks/useToast', () => ({ useToast: () => toast }));
vi.mock('@/hooks/useWallet', () => ({ useWallet: () => ({ isConnected: true, address: 'GBUYER' }) }));
vi.mock('@/services/materialService', () => ({ materialService: { getMaterialDetail } }));
vi.mock('@/services/purchaseService', () => ({ purchaseService: { estimateCart, createPurchase } }));
vi.mock('@/lib/api/apiClient', () => ({ apiClient }));

import { CartProvider, useCart } from '../CartProvider';
import { CART_STORAGE_KEY } from '@/lib/cart/cartStorage';

const wrapper = ({ children }) => <CartProvider>{children}</CartProvider>;
const stored = () => JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY));
const store = (ids) => window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(ids));
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
const ids = (result) => result.current.cartItems.map((item) => item._id);
const updatedToasts = () => toast.show.mock.calls.filter(([t]) => t.title === 'Cart Updated');

function otherTabWrites(nextIds) {
  const newValue = JSON.stringify(nextIds);
  window.localStorage.setItem(CART_STORAGE_KEY, newValue);
  act(() => {
    window.dispatchEvent(new StorageEvent('storage', { key: CART_STORAGE_KEY, newValue }));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  getMaterialDetail.mockImplementation(async (id) => ({ _id: id, title: `Fresh ${id}`, price: 5 }));
  estimateCart.mockResolvedValue({ items: [], totals: [], unavailable: [], networkFee: null });
  createPurchase.mockResolvedValue({ success: true });
});

describe('CartProvider persistence', () => {
  it('stores IDs only and restores fresh data after a reload', async () => {
    const first = renderHook(() => useCart(), { wrapper });
    act(() => first.result.current.addToCart({ _id: 'm1', title: 'Old title', price: 1 }));
    expect(stored()).toEqual(['m1']);
    first.unmount();

    const { result } = renderHook(() => useCart(), { wrapper });
    await waitFor(() => expect(result.current.cartItems).toEqual([{ _id: 'm1', title: 'Fresh m1', price: 5 }]));
    expect(result.current.pendingCount).toBe(0);
    expect(updatedToasts()).toHaveLength(0);
  });

  it('drops removed or unpublished items with a single toast', async () => {
    store(['m1', 'gone', 'malformed']);
    getMaterialDetail.mockImplementation(async (id) => {
      if (id === 'gone') throw httpError(404);
      if (id === 'malformed') throw httpError(400);
      return { _id: id, title: id, price: 5 };
    });
    const { result } = renderHook(() => useCart(), {
      wrapper: ({ children }) => <StrictMode><CartProvider>{children}</CartProvider></StrictMode>,
    });
    await waitFor(() => expect(ids(result)).toEqual(['m1']));
    await waitFor(() => expect(stored()).toEqual(['m1']));
    expect(updatedToasts()).toHaveLength(1);
    expect(updatedToasts()[0][0].message).toMatch(/2 items are no longer available/);
  });

  it('keeps items it could not load and retries when the cart opens', async () => {
    store(['m1']);
    getMaterialDetail.mockRejectedValue(httpError(503));
    const { result } = renderHook(() => useCart(), { wrapper });
    await waitFor(() => expect(getMaterialDetail).toHaveBeenCalled());
    await act(async () => {});
    expect(stored()).toEqual(['m1']);
    expect(result.current.pendingCount).toBe(1);
    expect(updatedToasts()).toHaveLength(0);

    getMaterialDetail.mockResolvedValue({ _id: 'm1', title: 'Back', price: 5 });
    act(() => result.current.setIsCartOpen(true));
    await waitFor(() => expect(ids(result)).toEqual(['m1']));
  });

  it('keeps both stored items and ones added while they are loading', async () => {
    store(['m1']);
    let finish;
    getMaterialDetail.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.addToCart({ _id: 'm2', title: 'New', price: 2 }));
    expect(stored().sort()).toEqual(['m1', 'm2']);
    await act(async () => finish({ _id: 'm1', title: 'Stored', price: 5 }));
    expect(ids(result).sort()).toEqual(['m1', 'm2']);
  });

  it('does not bring back items cleared while they were loading', async () => {
    store(['m1']);
    let finish;
    getMaterialDetail.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.clearCart());
    await act(async () => finish({ _id: 'm1', title: 'Stored', price: 5 }));
    expect(result.current.cartItems).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it('restores bundles from the bundle endpoint', async () => {
    store(['bundle:b1', 'bundle:empty']);
    apiClient.mockImplementation(async (url) => url.endsWith('/b1')
      ? { id: 'b1', name: 'Pack', total: 12, materials: [{ _id: 'm1' }] }
      : { id: 'empty', name: 'Empty', total: 0, materials: [] });
    const { result } = renderHook(() => useCart(), { wrapper });
    await waitFor(() => expect(result.current.cartItems).toHaveLength(1));
    expect(result.current.cartItems[0]).toMatchObject({ _id: 'bundle:b1', title: 'Pack', price: 12, isBundle: true });
  });

  it('follows additions, removals and clears made in another tab', async () => {
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => result.current.addToCart({ _id: 'm1', title: 'One', price: 1 }));

    otherTabWrites(['m1', 'm2']);
    await waitFor(() => expect(ids(result)).toEqual(['m1', 'm2']));
    otherTabWrites(['m2']);
    await waitFor(() => expect(ids(result)).toEqual(['m2']));
    expect(stored()).toEqual(['m2']);

    window.localStorage.clear();
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: null })); });
    expect(ids(result)).toEqual([]);
  });

  it('hydrates a server-rendered page without warnings', async () => {
    store(['m1']);
    const Count = () => <p>{useCart().cartItems.length}</p>;
    const container = document.createElement('div');
    container.innerHTML = renderToString(<CartProvider><Count /></CartProvider>);
    expect(container.textContent).toBe('0');

    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onRecoverableError = vi.fn();
    let root;
    await act(async () => {
      root = hydrateRoot(container, <CartProvider><Count /></CartProvider>, { onRecoverableError });
    });
    await waitFor(() => expect(container.textContent).toBe('1'));
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
    act(() => root.unmount());
  });
});

describe('CartProvider totals', () => {
  const usdc = { asset: 'USDC', subtotal: '10.0000000', discount: '0.0000000', tax: '1.9000000', total: '11.9000000' };
  const xlm = { asset: 'XLM', subtotal: '5.0000000', discount: '0.0000000', tax: '0.9500000', total: '5.9500000' };
  const networkFee = { asset: 'XLM', amount: '0.0000200' };

  it('uses the server estimate, only while the cart is open', async () => {
    estimateCart.mockResolvedValue({ totals: [usdc, xlm], unavailable: [], networkFee });
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => {
      result.current.addToCart({ _id: 'm1', title: 'One', price: 10, currency: 'USDC' });
      result.current.addToCart({ _id: 'm2', title: 'Two', price: 5 });
    });
    expect(estimateCart).not.toHaveBeenCalled();

    act(() => result.current.setIsCartOpen(true));
    expect(result.current.totals).toMatchObject({ status: 'loading', byAsset: [] });
    await waitFor(() => expect(result.current.totals.status).toBe('ready'));
    expect(estimateCart).toHaveBeenCalledWith(['m1', 'm2'], null, expect.anything());
    expect(result.current.totals.byAsset).toEqual([usdc, xlm]);
    expect(result.current.totals.networkFee).toEqual(networkFee);
  });

  it('never shows the previous total after the cart or promo code changes', async () => {
    estimateCart.mockResolvedValueOnce({ totals: [xlm], unavailable: [], networkFee });
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => {
      result.current.addToCart({ _id: 'm1', title: 'One', price: 5 });
      result.current.setIsCartOpen(true);
    });
    await waitFor(() => expect(result.current.totals.status).toBe('ready'));

    estimateCart.mockReturnValue(new Promise(() => {}));
    act(() => result.current.setPromoCode({ code: 'SAVE10' }));
    expect(result.current.totals).toMatchObject({ status: 'loading', byAsset: [] });
    expect(estimateCart).toHaveBeenLastCalledWith(['m1'], 'SAVE10', expect.anything());
  });

  it('reports a failed estimate and can retry it', async () => {
    estimateCart.mockRejectedValueOnce(new Error('down'));
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => {
      result.current.addToCart({ _id: 'm1', title: 'One', price: 5 });
      result.current.setIsCartOpen(true);
    });
    await waitFor(() => expect(result.current.totals.status).toBe('error'));
    estimateCart.mockResolvedValue({ totals: [xlm], unavailable: [], networkFee });
    act(() => result.current.totals.retry());
    await waitFor(() => expect(result.current.totals.byAsset).toEqual([xlm]));
  });

  it('drops items the server reports as unavailable', async () => {
    estimateCart.mockImplementation(async (requested) => ({
      totals: [xlm], networkFee, unavailable: requested.filter((id) => id === 'gone'),
    }));
    const { result } = renderHook(() => useCart(), { wrapper });
    act(() => {
      result.current.addToCart({ _id: 'm1', title: 'One', price: 5 });
      result.current.addToCart({ _id: 'gone', title: 'Gone', price: 5 });
      result.current.setIsCartOpen(true);
    });
    await waitFor(() => expect(ids(result)).toEqual(['m1']));
    expect(updatedToasts()).toHaveLength(1);
  });
});
