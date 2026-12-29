'use client';

import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useToast } from '@/hooks/useToast';
import { purchaseService } from '@/services/purchaseService';
import { generateIdempotencyKey, serializeAttemptPayload } from '@/lib/api/clientIdempotency';
import { useWallet } from '@/hooks/useWallet';
import { useCartEstimate } from '@/hooks/useCartEstimate';
import { CART_STORAGE_KEY, cartItemId, parseCartIds, readCartIds, writeCartIds } from '@/lib/cart/cartStorage';
import { MAX_CART_ITEMS } from '@/lib/cart/constants';
import { resolveCartItems } from '@/lib/cart/resolveCartItems';
import { isMainnet } from '@/lib/config/chain';

export const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [cartItems, setCartItems] = useState([]);
  // Stored IDs whose details aren't loaded yet. null until storage is read
  // after mount, so the first client render matches the server's empty cart.
  const [pendingIds, setPendingIds] = useState(null);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [promoCode, setPromoCode] = useState(null);
  const toast = useToast();
  const toastShow = toast.show;
  const { isConnected, address } = useWallet();
  const checkoutAttemptRef = useRef(null);
  const resolvingIdsRef = useRef(new Set());
  // Latest cart, readable from async work and the storage listener.
  const cartRef = useRef({ cartItems, pendingIds });
  useEffect(() => {
    cartRef.current = { cartItems, pendingIds };
  }, [cartItems, pendingIds]);

  const notifyDropped = useCallback((count) => {
    toastShow({
      title: 'Cart Updated',
      message: count === 1
        ? '1 item is no longer available and was removed from your cart.'
        : `${count} items are no longer available and were removed from your cart.`,
      type: 'info',
      duration: 5000,
    });
  }, [toastShow]);

  const loadItems = useCallback(async (ids) => {
    const resolving = resolvingIdsRef.current;
    const toLoad = ids.filter((id) => !resolving.has(id));
    if (toLoad.length === 0) return;
    toLoad.forEach((id) => resolving.add(id));
    const { items, gone, failed } = await resolveCartItems(toLoad);
    toLoad.forEach((id) => resolving.delete(id));

    // IDs removed meanwhile, here or in another tab, are no longer pending.
    const stillPending = cartRef.current.pendingIds ?? [];
    const loaded = items.filter((item) => stillPending.includes(cartItemId(item)));
    const dropped = gone.filter((id) => stillPending.includes(id));

    setCartItems((prev) => {
      const known = new Set(prev.map(cartItemId));
      return [...prev, ...loaded.filter((item) => !known.has(cartItemId(item)))];
    });
    // Failed IDs stay pending, and stored, so an outage can't empty the cart.
    setPendingIds((prev) => (prev ?? []).filter((id) => !toLoad.includes(id) || failed.includes(id)));
    if (dropped.length > 0) notifyDropped(dropped.length);
  }, [notifyDropped]);

  // Rehydrate once after mount.
  useEffect(() => {
    setPendingIds(readCartIds());
  }, []);

  // Load what's pending, and retry what failed when the cart is opened.
  const pendingKey = pendingIds?.join(',') ?? '';
  useEffect(() => {
    if (pendingKey) loadItems(pendingKey.split(','));
  }, [pendingKey, isCartOpen, loadItems]);

  useEffect(() => {
    if (pendingIds === null) return;
    writeCartIds([...cartItems.map(cartItemId), ...pendingIds]);
  }, [cartItems, pendingIds]);

  // Follow changes made in other tabs. key is null when storage was cleared.
  useEffect(() => {
    const handleStorage = (event) => {
      if (event.key !== CART_STORAGE_KEY && event.key !== null) return;
      const ids = parseCartIds(event.key === null ? null : event.newValue);
      const loaded = new Set(cartRef.current.cartItems.map(cartItemId));
      setCartItems((prev) => prev.filter((item) => ids.includes(cartItemId(item))));
      setPendingIds(ids.filter((id) => !loaded.has(id)));
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const addToCart = useCallback((material) => {
    const materialId = material._id || material.id;
    if (!materialId) return;

    setCartItems((prev) => {
      if (prev.some((item) => (item._id || item.id) === materialId)) {
        toast.show({
          title: 'Already in Cart',
          message: `"${material.title}" is already in your cart.`,
          type: 'info',
          duration: 3000,
        });
        return prev;
      }

      if (prev.length >= MAX_CART_ITEMS) {
        toast.show({
          title: 'Cart Full',
          message: `A cart can hold up to ${MAX_CART_ITEMS} items.`,
          type: 'info',
          duration: 3000,
        });
        return prev;
      }

      toast.show({
        title: 'Added to Cart',
        message: `"${material.title}" added successfully.`,
        type: 'success',
        duration: 3000,
      });

      return [...prev, material];
    });
  }, [toast]);

  const removeFromCart = useCallback((id) => {
    setCartItems((prev) => {
      const removed = prev.find((item) => (item._id || item.id) === id);
      if (removed) {
        toast.show({
          title: 'Removed from Cart',
          message: `"${removed.title}" removed.`,
          type: 'info',
          duration: 2000,
        });
      }
      return prev.filter((item) => (item._id || item.id) !== id);
    });
  }, [toast]);

  const clearCart = useCallback(() => {
    checkoutAttemptRef.current = null;
    setCartItems([]);
    setPendingIds([]);
    setPromoCode(null);
  }, []);

  // Server-side totals, only fetched while the drawer is showing them.
  const materialIds = useMemo(() => cartItems.map(cartItemId), [cartItems]);
  const { status, estimate, retry } = useCartEstimate({
    materialIds,
    discountCode: promoCode?.code,
    enabled: isCartOpen,
  });
  const totals = useMemo(() => ({
    status,
    byAsset: estimate?.totals ?? [],
    networkFee: estimate?.networkFee ?? null,
    retry,
  }), [status, estimate, retry]);

  // An item can be unpublished while it sits in an open cart.
  const unavailable = estimate?.unavailable;
  useEffect(() => {
    if (!unavailable?.length) return;
    setCartItems((prev) => prev.filter((item) => !unavailable.includes(cartItemId(item))));
    notifyDropped(unavailable.length);
  }, [unavailable, notifyDropped]);

  const checkout = useCallback(async (email) => {
    if (cartItems.length === 0) {
      toast.show({
        title: 'Empty Cart',
        message: 'Add items to your cart before checking out.',
        type: 'info',
        duration: 3000,
      });
      return;
    }

    if (!isConnected || !address) {
      toast.show({
        title: 'Wallet Not Connected',
        message: 'Please connect your Stellar wallet to sign the transaction.',
        type: 'error',
        duration: 4000,
      });
      return;
    }

    const toastId = toast.show({
      title: 'Broadcasting Transaction',
      message: 'Preparing single consolidated Stellar transaction for checkout...',
      type: 'loading',
      duration: 0, // keeps it active
    });

    try {
      // Simulate Stellar transaction signing delay
      toast.update(toastId, {
        title: 'Broadcasting Transaction',
        message: 'Awaiting signature for consolidated Stellar purchase contract in wallet...',
        type: 'loading',
      });
      await new Promise((resolve) => setTimeout(resolve, 2000));

      // Simulate Stellar Soroban smart contract purchase broadcasting
      toast.update(toastId, {
        title: 'Broadcasting Transaction',
        message: `Broadcasting transaction to Soroban ${isMainnet ? 'mainnet' : 'testnet'} validators...`,
        type: 'loading',
      });
      await new Promise((resolve) => setTimeout(resolve, 1500));

      const attemptSignature = serializeAttemptPayload({
        buyerAddress: address,
        email: email || undefined,
        materialIds: cartItems.map((item) => item._id || item.id),
      });

      if (
        !checkoutAttemptRef.current ||
        checkoutAttemptRef.current.completed ||
        checkoutAttemptRef.current.signature !== attemptSignature
      ) {
        const keysByMaterialId = new Map();
        for (const item of cartItems) {
          const materialId = item._id || item.id;
          keysByMaterialId.set(materialId, generateIdempotencyKey());
        }
        checkoutAttemptRef.current = {
          signature: attemptSignature,
          simulatedHash: 'simulated_cart_hash_' + Math.random().toString(36).substring(7),
          keysByMaterialId,
          completed: false,
        };
      }

      const { simulatedHash, keysByMaterialId } = checkoutAttemptRef.current;

      // Save each purchase to the database
      const purchasePromises = cartItems.map((item) => {
        const materialId = item._id || item.id;
        return purchaseService.createPurchase(
          {
            buyerAddress: address,
            materialId,
            transactionHash: simulatedHash,
            email: email || undefined,
          },
          { idempotencyKey: keysByMaterialId.get(materialId) },
        );
      });

      await Promise.all(purchasePromises);
      checkoutAttemptRef.current.completed = true;

      // Success
      toast.update(toastId, {
        title: 'Transaction Success',
        message: `Consolidated purchase of ${cartItems.length} materials confirmed on-chain! Tx: ${simulatedHash.substring(0, 16)}...`,
        type: 'success',
        duration: 6000,
      });

      // Only what was paid for: another tab may have added items meanwhile.
      const purchased = new Set(cartItems.map(cartItemId));
      setCartItems((prev) => prev.filter((item) => !purchased.has(cartItemId(item))));
      setPromoCode(null);
      setIsCartOpen(false);
    } catch (err) {
      console.error('Checkout error:', err);
      toast.update(toastId, {
        title: 'Transaction Rejected',
        message: err?.message || 'The checkout transaction failed or was rejected.',
        type: 'error',
        duration: 5000,
      });
    }
  }, [cartItems, isConnected, address, toast]);

  const value = {
    cartItems,
    pendingCount: pendingIds?.length ?? 0,
    isCartOpen,
    setIsCartOpen,
    addToCart,
    removeFromCart,
    clearCart,
    totals,
    promoCode,
    setPromoCode,
    checkout,
  };

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
