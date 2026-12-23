'use client';

/**
 * Provides access to the shopping cart context, including items, totals,
 * and checkout functionality for purchasing materials.
 *
 * Must be used within a `<CartProvider>`.
 *
 * @returns {{
 *   cartItems: Array<object>,
 *   pendingCount: number, // saved items whose details are still loading
 *   isCartOpen: boolean,
 *   setIsCartOpen: (open: boolean) => void,
 *   addToCart: (material: object) => void,
 *   removeFromCart: (id: string) => void,
 *   clearCart: () => void,
 *   totals: {
 *     status: 'idle'|'loading'|'ready'|'error',
 *     byAsset: Array<{ asset: string, subtotal: string, discount: string, tax: string, total: string }>,
 *     networkFee: { asset: string, amount: string } | null,
 *     retry: () => void
 *   }, // server estimate, fetched while the cart is open
 *   promoCode: object | null,
 *   setPromoCode: (promo: object | null) => void,
 *   checkout: (email?: string) => Promise<void>
 * }} The cart context value.
 * @throws {Error} If used outside of a `<CartProvider>`.
 */
export { useCart } from '@/providers/CartProvider';
