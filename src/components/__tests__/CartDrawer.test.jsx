import { useEffect } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'jest-axe';

const { toast, wallet, estimateCart, getMaterialDetail, createPurchase } = vi.hoisted(() => ({
  toast: { show: vi.fn(() => 'toast'), update: vi.fn() },
  wallet: { isConnected: true, address: 'GBUYER', connect: vi.fn() },
  estimateCart: vi.fn(),
  getMaterialDetail: vi.fn(),
  createPurchase: vi.fn(),
}));

vi.mock('@/hooks/useToast', () => ({ useToast: () => toast }));
vi.mock('@/hooks/useWallet', () => ({ useWallet: () => wallet }));
vi.mock('@/services/purchaseService', () => ({ purchaseService: { estimateCart, createPurchase } }));
vi.mock('@/services/materialService', () => ({ materialService: { getMaterialDetail } }));
vi.mock('@/lib/stellar/checkoutBalance', () => ({ validateCheckoutBalance: vi.fn() }));
vi.mock('next/image', () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }) => <img src={src} alt={alt} />,
}));

import CartDrawer from '../CartDrawer';
import { CartProvider, useCart } from '@/providers/CartProvider';
import { CART_STORAGE_KEY } from '@/lib/cart/cartStorage';

const ITEMS = [
  { _id: 'm1', title: 'Calculus Notes', author: 'Ada', price: 10, currency: 'USDC' },
  { _id: 'm2', title: 'Physics Slides', author: 'Uche', price: 5 },
];
const PRICES = {
  m1: { asset: 'USDC', subtotal: '10.0000000', discount: '0.0000000', tax: '1.9000000', total: '11.9000000' },
  m2: { asset: 'XLM', subtotal: '5.0000000', discount: '0.0000000', tax: '0.9500000', total: '5.9500000' },
};

function OpenCart({ items }) {
  const { addToCart, setIsCartOpen } = useCart();
  useEffect(() => {
    items.forEach(addToCart);
    setIsCartOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function renderOpenCart(items = []) {
  return render(<CartProvider><OpenCart items={items} /><CartDrawer /></CartProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  wallet.isConnected = true;
  estimateCart.mockImplementation(async (ids) => ({
    totals: ids.map((id) => PRICES[id]),
    unavailable: [],
    networkFee: { asset: 'XLM', amount: '0.0000200' },
  }));
});

describe('CartDrawer', () => {
  it('renders nothing while closed', () => {
    render(<CartProvider><CartDrawer /></CartProvider>);
    expect(screen.queryByText('Your Learning Drawer')).toBeNull();
  });

  it('shows the empty state and closes', async () => {
    renderOpenCart();
    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close cart' }));
    await waitFor(() => expect(screen.queryByText('Your Learning Drawer')).toBeNull());
  });

  it("lists items in their own currency with the server's totals per asset", async () => {
    renderOpenCart(ITEMS);
    expect(await screen.findByText('Calculus Notes')).toBeInTheDocument();
    expect(screen.getByText('10 USDC')).toBeInTheDocument();
    expect(screen.getByText('5 XLM')).toBeInTheDocument();

    const usdc = await screen.findByRole('region', { name: 'USDC totals' });
    expect(within(usdc).getByText('11.90 USDC')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'XLM totals' })).getByText('5.95 XLM')).toBeInTheDocument();
    expect(screen.getByText('0.00002 XLM')).toBeInTheDocument();
  });

  it('removes an item and re-prices the rest', async () => {
    renderOpenCart(ITEMS);
    await screen.findByRole('region', { name: 'USDC totals' });
    await userEvent.click(screen.getAllByTitle('Remove item')[0]);
    await waitFor(() => expect(screen.queryByRole('region', { name: 'USDC totals' })).toBeNull());
    expect(await screen.findByRole('region', { name: 'XLM totals' })).toBeInTheDocument();
    expect(estimateCart).toHaveBeenLastCalledWith(['m2'], null, expect.anything());
  });

  it('only allows checkout with an email and a loaded total', async () => {
    let finish;
    estimateCart.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    renderOpenCart([ITEMS[1]]);
    const button = await screen.findByRole('button', { name: /consolidated checkout/i });
    await userEvent.type(screen.getByLabelText('DELIVERY EMAIL ADDRESS'), 'a@b.co');
    expect(button).toBeDisabled();
    finish({ totals: [PRICES.m2], unavailable: [], networkFee: null });
    await waitFor(() => expect(button).toBeEnabled());
  });

  it('opens as a labelled dialog, closes on Escape and restores page scrolling', async () => {
    renderOpenCart();
    expect(await screen.findByRole('dialog', { name: 'Your Learning Drawer' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.body.style.overflow).not.toBe('hidden');
  });

  it('asks a disconnected buyer to connect a wallet before anything else', async () => {
    wallet.isConnected = false;
    renderOpenCart([ITEMS[1]]);
    await userEvent.click(await screen.findByRole('button', { name: /connect wallet/i }));
    expect(wallet.connect).toHaveBeenCalledTimes(1);
  });

  it('says saved items are being restored instead of showing an empty cart', async () => {
    window.localStorage.setItem(CART_STORAGE_KEY, '["m2"]');
    getMaterialDetail.mockReturnValue(new Promise(() => {}));
    renderOpenCart();
    expect(await screen.findByText(/Restoring 1 saved item…/)).toBeInTheDocument();
    expect(screen.queryByText('Your cart is empty')).toBeNull();
  });

  it('has no accessibility violations with items', async () => {
    renderOpenCart(ITEMS);
    await screen.findByRole('region', { name: 'USDC totals' });
    // The sheet renders in a portal, outside the test container.
    expect(await axe(screen.getByRole('dialog'))).toHaveNoViolations();
  });
});
