'use client';

import React, { useState, useEffect } from 'react';
import { validateCheckoutBalance } from '@/lib/stellar/checkoutBalance';
import PromoInput from '@/components/PromoInput';
import { applyDiscountBps, displayAmount, formatStroops, percentToBps, toStroops } from '@/lib/checkout/amounts';

/**
 * CheckoutInvoice — displays the server's cart totals, one group per asset, and
 * validates the user's Stellar balance before allowing checkout.
 *
 * Discounts and tax arrive already applied in `totals` (see useCart). Amounts in
 * different assets are never added up, and the network fee, always paid in XLM,
 * is listed on its own.
 */
export default function CheckoutInvoice({
  walletAddress,
  totals,
  promoCode,
  onPromoApply,
  onPromoRemove,
  onConfirm,
  disabled = false,
}) {
  const handlePrint = () => {
    window.print();
  };
  const [balanceStatus, setBalanceStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherStatus, setVoucherStatus] = useState('idle');
  const [voucherMessage, setVoucherMessage] = useState('');
  const [voucher, setVoucher] = useState(null);

  // Calculate pricing based on promos
  const isReady = totals.status === 'ready';
  const subsidyPercent = voucher?.subsidyPercent || 0;
  const fullScholarship = subsidyPercent >= 100;
  const lines = totals.byAsset.map((line) => {
    const { discountStroops, finalStroops } = applyDiscountBps(
      toStroops(line.total),
      percentToBps(subsidyPercent),
    );
    return { ...line, subsidy: formatStroops(discountStroops), due: formatStroops(finalStroops) };
  });
  const hasDiscount = lines.some((line) => Number(line.discount) > 0);
  const networkFee = Number(totals.networkFee?.amount ?? 0);
  // The wallet check covers XLM only: the XLM items plus the network fee.
  const xlmDue = Number(lines.find((line) => line.asset === 'XLM')?.due ?? 0);

  // Validate balance whenever pricing or wallet changes
  useEffect(() => {
    async function checkBalance() {
      if (!walletAddress || !isReady || fullScholarship) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const status = await validateCheckoutBalance({ 
          walletAddress, 
          totalPrice: xlmDue, 
          estimatedGas: networkFee 
        });
        setBalanceStatus(status);
      } catch (err) {
        console.error("Failed to check balance", err);
      } finally {
        setLoading(false);
      }
    }
    checkBalance();
  }, [walletAddress, isReady, xlmDue, networkFee, fullScholarship]);

  const canCheckout = fullScholarship || balanceStatus?.hasEnough;
  const isButtonDisabled = disabled || !isReady || !canCheckout || loading;

  async function validateVoucher() {
    if (!voucherCode.trim()) return;
    setVoucherStatus('loading');
    setVoucherMessage('');
    try {
      const response = await fetch('/api/verification/voucher', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: voucherCode.trim() }),
      });
      const data = await response.json();
      if (data.valid) {
        setVoucher(data);
        setVoucherStatus('success');
        setVoucherMessage(`${data.subsidyPercent}% institutional subsidy from ${data.sponsorName}`);
      } else {
        setVoucher(null);
        setVoucherStatus('error');
        setVoucherMessage(data.message || 'Invalid voucher code.');
      }
    } catch {
      setVoucher(null);
      setVoucherStatus('error');
      setVoucherMessage('Unable to validate voucher.');
    }
  }

  function removeVoucher() {
    setVoucher(null);
    setVoucherCode('');
    setVoucherStatus('idle');
    setVoucherMessage('');
  }

  return (
    <>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: white; }
          .checkout-invoice { border: 1px solid #ccc; }
        }
      `}</style>
      <div className="checkout-invoice flex flex-col gap-2.5 text-xs text-slate-600 dark:text-slate-300 font-semibold border-b border-slate-200/60 dark:border-slate-800 pb-4">
      {totals.status === 'loading' && (
        <p role="status" className="text-slate-400">Calculating totals…</p>
      )}
      {totals.status === 'error' && (
        <div role="alert" className="flex justify-between text-red-600 dark:text-red-400">
          <span>Totals could not be loaded.</span>
          <button type="button" className="underline font-bold" onClick={totals.retry}>Try again</button>
        </div>
      )}

      {/* Promo code input */}
      <div className="mt-1">
        <PromoInput
          onApply={onPromoApply}
          onRemove={onPromoRemove}
          disabled={disabled || loading}
        />
      </div>

      <div className="mt-1 border border-slate-200/60 dark:border-slate-800 rounded-lg">
        <button
          type="button"
          className="w-full flex justify-between items-center px-3 py-2 text-left text-[11px] font-bold"
          onClick={() => setVoucherOpen((open) => !open)}
        >
          <span>Have a scholarship voucher?</span>
          <span>{voucherOpen ? '−' : '+'}</span>
        </button>
        {voucherOpen && (
          <div className="px-3 pb-3 flex flex-col gap-2">
            {voucher ? (
              <div className="rounded bg-emerald-50 dark:bg-emerald-900/20 p-2 text-emerald-700 dark:text-emerald-300">
                <div className="font-bold">{voucher.sponsorName}</div>
                <div>{voucherMessage}</div>
                <button type="button" className="underline mt-1" onClick={removeVoucher}>Remove voucher</button>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <input
                    value={voucherCode}
                    onChange={(event) => setVoucherCode(event.target.value)}
                    placeholder="Voucher code"
                    className="min-w-0 flex-1 rounded border px-2 py-1.5"
                    disabled={voucherStatus === 'loading'}
                  />
                  <button
                    type="button"
                    onClick={validateVoucher}
                    disabled={voucherStatus === 'loading' || !voucherCode.trim()}
                    className="rounded bg-blue-600 px-3 py-1.5 font-bold text-white"
                  >
                    {voucherStatus === 'loading' ? 'Checking…' : 'Apply'}
                  </button>
                </div>
                {voucherMessage && (
                  <div className={voucherStatus === 'error' ? 'text-red-600' : 'text-emerald-600'}>
                    {voucherMessage}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {isReady && promoCode && !hasDiscount && (
        <p role="status" className="text-amber-700 dark:text-amber-400">
          {promoCode.code} doesn&apos;t apply to the items in your cart.
        </p>
      )}

      {/* One group per asset */}
      {isReady && lines.map((line) => (
        <section
          key={line.asset}
          aria-label={`${line.asset} totals`}
          className="flex flex-col gap-1.5 mt-1 pt-2 border-t border-slate-200/40 dark:border-slate-800/60"
        >
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Subtotal</span>
            <span className="font-bold text-slate-800 dark:text-slate-100">
              {displayAmount(line.subtotal)} {line.asset}
            </span>
          </div>
          {Number(line.discount) > 0 && (
            <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
              <span>Discount{promoCode ? ` (${promoCode.code})` : ''}</span>
              <span className="font-bold">-{displayAmount(line.discount)} {line.asset}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-slate-500 dark:text-slate-400">Tax</span>
            <span className="font-bold text-slate-800 dark:text-slate-100">
              +{displayAmount(line.tax)} {line.asset}
            </span>
          </div>
          {voucher && (
            <div className="flex justify-between">
              <span>Institutional Subsidy ({subsidyPercent}%)</span>
              <span>-{displayAmount(line.subsidy)} {line.asset}</span>
            </div>
          )}
          <div className="flex justify-between items-baseline">
            <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
              Total in {line.asset}
            </span>
            <span className="text-lg font-extrabold text-blue-600 dark:text-blue-400">
              {displayAmount(line.due)} {line.asset}
            </span>
          </div>
        </section>
      ))}

      {/* Network fee: always XLM, never part of an asset total */}
      {isReady && totals.networkFee && !fullScholarship && (
        <div className="flex justify-between pt-2 border-t border-slate-200/40 dark:border-slate-800/60">
          <span className="text-slate-500 dark:text-slate-400">Est. network fee, paid separately</span>
          <span className="font-bold text-slate-800 dark:text-slate-100">
            {displayAmount(totals.networkFee.amount)} {totals.networkFee.asset}
          </span>
        </div>
      )}

      {/* Insufficient Balance Warning */}
      {!loading && balanceStatus && !canCheckout && (
        <div className="bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-3 mt-3 text-red-700 dark:text-red-400 rounded-r">
          <p className="font-bold text-sm">Insufficient Balance</p>
          <p className="mt-1">Your remaining balance ({balanceStatus.remainingBalance} XLM) is negative.</p>
          <p className="text-[11px] mt-2 opacity-90">
            Please fund your wallet via Friendbot or deposit more XLM to cover the total cost and gas fees before initiating checkout.
          </p>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex gap-2 mt-4">
        <button
          className={`flex-1 py-2.5 rounded-lg font-bold text-white transition-colors ${
            isButtonDisabled
              ? 'bg-slate-400 dark:bg-slate-700 cursor-not-allowed'
              : 'bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600'
          }`}
          disabled={isButtonDisabled}
          onClick={onConfirm}
        >
          {loading ? 'Checking Balance...' : 'Initiate Checkout'}
        </button>
        <button
          className="no-print px-3 py-2.5 rounded-lg font-bold text-slate-700 dark:text-slate-300 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors"
          onClick={handlePrint}
          title="Print this invoice"
        >
          🖨️
        </button>
      </div>
    </div>
    </>
  );
}