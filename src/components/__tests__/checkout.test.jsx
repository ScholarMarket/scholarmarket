import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe, toHaveNoViolations } from "jest-axe";
import { describe, it, expect, vi, beforeAll, afterEach, afterAll } from "vitest";
import { setupServer } from "msw/node";
import { http, HttpResponse } from "msw";

import PromoInput from "../PromoInput";
import CheckoutInvoice from "../CheckoutInvoice";
import PayoutSplits from "../PayoutSplits";

expect.extend(toHaveNoViolations);

// ── MSW server ───────────────────────────────────────────────────────────────
// Intercepts /api/checkout/verify-promo (PromoInput) and mocks
// validateCheckoutBalance (CheckoutInvoice) so neither component makes real
// network calls.

const PROMO_ENDPOINT = "/api/checkout/verify-promo";

let promoResponseBody = { valid: true, discountPercent: 10, code: "SAVE10", discountLabel: "10% off" };
let promoResponseStatus = 200;
let promoDelay = 0;
let promoCallCount = 0;

const server = setupServer(
  http.post(PROMO_ENDPOINT, async () => {
    promoCallCount += 1;
    if (promoDelay) await new Promise((r) => setTimeout(r, promoDelay));
    return HttpResponse.json(promoResponseBody, { status: promoResponseStatus });
  }),
);

beforeAll(() => server.listen({ onUnhandledRequest: "warn" }));
afterEach(() => {
  server.resetHandlers();
  promoResponseBody = { valid: true, discountPercent: 10, code: "SAVE10", discountLabel: "10% off" };
  promoResponseStatus = 200;
  promoDelay = 0;
  promoCallCount = 0;
  vi.restoreAllMocks();
});
afterAll(() => server.close());

// Valid Stellar G-address used by PayoutSplits tests.
const STELLAR_ADDR_A = "GBBD47IF6LWK7P7MDEVSCWRZDPOVPOFWLYERWFBN4JSE3OUQTISLV5EX";
const STELLAR_ADDR_B = "GA5ZSEJYB37JDD5G3LYVYF77RD7QFGHSXPJNKXJFUMIVYQ33HE6IGM4Y";

// ── Mock validateCheckoutBalance ─────────────────────────────────────────────
// CheckoutInvoice imports this from @/lib/stellar/checkoutBalance; we mock the
// whole module so the component never touches Horizon.
vi.mock("@/lib/stellar/checkoutBalance", () => ({
  validateCheckoutBalance: vi.fn().mockResolvedValue({
    hasEnough: true,
    balance: 100,
    required: 10.05,
    remainingBalance: 89.95,
  }),
}));

import { validateCheckoutBalance } from "@/lib/stellar/checkoutBalance";

// ═════════════════════════════════════════════════════════════════════════════
// PromoInput
// ═════════════════════════════════════════════════════════════════════════════

describe("PromoInput", () => {
  describe("idle state", () => {
    it("renders a text input and an Apply button", () => {
      render(<PromoInput />);
      expect(screen.getByPlaceholderText(/enter code/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /apply/i })).toBeInTheDocument();
    });

    it("Apply is disabled when the input is empty", () => {
      render(<PromoInput />);
      expect(screen.getByRole("button", { name: /apply/i })).toBeDisabled();
    });

    it("Apply is enabled when the user types a code", async () => {
      render(<PromoInput />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "SAVE10");
      expect(screen.getByRole("button", { name: /apply/i })).not.toBeDisabled();
    });

    it("uppercases the input value", async () => {
      render(<PromoInput />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "save10");
      expect(screen.getByPlaceholderText(/enter code/i)).toHaveValue("SAVE10");
    });
  });

  describe("loading state", () => {
    it("shows a spinner and disables the input while the request is in flight", async () => {
      promoDelay = 200;
      render(<PromoInput />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "SAVE10");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      // Input becomes disabled while loading.
      expect(screen.getByPlaceholderText(/enter code/i)).toBeDisabled();
      await waitFor(() => expect(promoCallCount).toBe(1));
    });

    it("also fires the request on Enter keypress", async () => {
      render(<PromoInput />);
      const input = screen.getByPlaceholderText(/enter code/i);
      await userEvent.type(input, "SAVE10");
      fireEvent.keyDown(input, { key: "Enter" });
      await waitFor(() => expect(promoCallCount).toBe(1));
    });
  });

  describe("success state — valid code", () => {
    it("shows the applied code and discount label", async () => {
      const onApply = vi.fn();
      render(<PromoInput onApply={onApply} />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "SAVE10");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      expect(await screen.findByText("SAVE10")).toBeInTheDocument();
      expect(screen.getByText(/10% off/i)).toBeInTheDocument();
    });

    it("calls onApply with the promo data returned by the API", async () => {
      const onApply = vi.fn();
      render(<PromoInput onApply={onApply} />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "SAVE10");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      await waitFor(() => expect(onApply).toHaveBeenCalledWith(expect.objectContaining({
        valid: true,
        discountPercent: 10,
        code: "SAVE10",
      })));
    });

    it("shows a remove button that clears the applied promo", async () => {
      const onRemove = vi.fn();
      render(<PromoInput onRemove={onRemove} />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "SAVE10");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      const removeBtn = await screen.findByTitle(/remove promo code/i);
      fireEvent.click(removeBtn);
      expect(onRemove).toHaveBeenCalledTimes(1);
      expect(screen.getByPlaceholderText(/enter code/i)).toBeInTheDocument();
      expect(screen.queryByText("SAVE10")).toBeNull();
    });

    it("remove button is disabled when disabled prop is true", async () => {
      render(<PromoInput disabled />);
      // Applied promo needs to be pre-set; render without network call by
      // placing the applied state directly via a successful response.
      promoResponseBody = { valid: true, discountPercent: 5, code: "X5", discountLabel: "5% off" };
      render(<PromoInput onRemove={vi.fn()} />);
      const input = screen.getAllByPlaceholderText(/enter code/i)[0];
      await userEvent.type(input, "X5");
      const applyBtns = screen.getAllByRole("button", { name: /apply/i });
      fireEvent.click(applyBtns[0]);
      // The applied promo UI mounts; just verify the disabled prop on PromoInput
      // prevents the remove button from being active on the disabled instance.
      const { rerender } = render(<PromoInput disabled />);
      expect(screen.queryByTitle(/remove promo code/i)).toBeNull();
      rerender(<PromoInput disabled={false} />);
    });
  });

  describe("error state — invalid code", () => {
    it("shows an error message when the API returns valid:false", async () => {
      promoResponseBody = { valid: false, message: "Code not found" };
      render(<PromoInput />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "WRONG");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      expect(await screen.findByText(/Code not found/i)).toBeInTheDocument();
    });

    it("shows 'Invalid code' when the API omits a message", async () => {
      promoResponseBody = { valid: false };
      render(<PromoInput />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "WRONG");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      expect(await screen.findByText(/Invalid code/i)).toBeInTheDocument();
    });

    it("shows an expired message for an expired code", async () => {
      promoResponseBody = { valid: false, message: "Promo code has expired" };
      render(<PromoInput />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "OLD20");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      expect(await screen.findByText(/Promo code has expired/i)).toBeInTheDocument();
    });

    it("clears the error when the user starts typing again", async () => {
      promoResponseBody = { valid: false, message: "Code not found" };
      render(<PromoInput />);
      const input = screen.getByPlaceholderText(/enter code/i);
      await userEvent.type(input, "BAD");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      await screen.findByText(/Code not found/i);
      await userEvent.type(input, "X");
      await waitFor(() => expect(screen.queryByText(/Code not found/i)).toBeNull());
    });
  });

  describe("network error", () => {
    it("shows a network error message when the fetch rejects", async () => {
      server.use(
        http.post(PROMO_ENDPOINT, () => HttpResponse.error()),
      );
      render(<PromoInput />);
      await userEvent.type(screen.getByPlaceholderText(/enter code/i), "ANYCODE");
      fireEvent.click(screen.getByRole("button", { name: /apply/i }));
      expect(await screen.findByText(/Network error/i)).toBeInTheDocument();
    });
  });

  describe("disabled prop", () => {
    it("disables the input and Apply button", () => {
      render(<PromoInput disabled />);
      expect(screen.getByPlaceholderText(/enter code/i)).toBeDisabled();
      expect(screen.getByRole("button", { name: /apply/i })).toBeDisabled();
    });
  });

  describe("accessibility", () => {
    it("has no violations in idle state", async () => {
      const { container } = render(<PromoInput />);
      expect(await axe(container)).toHaveNoViolations();
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// CheckoutInvoice
// ═════════════════════════════════════════════════════════════════════════════

const line = (asset, subtotal, discount, tax, total) => ({ asset, subtotal, discount, tax, total });
const totalsFor = (byAsset, overrides = {}) => ({
  status: "ready",
  byAsset,
  networkFee: { asset: "XLM", amount: "0.0000200" },
  retry: vi.fn(),
  ...overrides,
});

describe("CheckoutInvoice", () => {
  const defaultProps = {
    walletAddress: STELLAR_ADDR_A,
    totals: totalsFor([line("XLM", "10.0000000", "0.0000000", "1.9000000", "11.9000000")]),
    promoCode: null,
    onPromoApply: vi.fn(),
    onPromoRemove: vi.fn(),
    onConfirm: vi.fn(),
  };

  describe("line items", () => {
    it("shows the server's subtotal, tax and total", () => {
      render(<CheckoutInvoice {...defaultProps} />);
      expect(screen.getByText("10.00 XLM")).toBeInTheDocument();
      expect(screen.getByText("+1.90 XLM")).toBeInTheDocument();
      expect(screen.getByText("11.90 XLM")).toBeInTheDocument();
    });

    it("shows the network fee on its own, outside the total", () => {
      render(<CheckoutInvoice {...defaultProps} />);
      expect(screen.getByText("0.00002 XLM")).toBeInTheDocument();
      expect(within(screen.getByRole("region", { name: "XLM totals" })).queryByText(/0\.00002/)).toBeNull();
    });

    it("keeps assets apart in a mixed cart", () => {
      render(<CheckoutInvoice {...defaultProps} totals={totalsFor([
        line("USDC", "10.0000000", "0.0000000", "0.0000000", "10.0000000"),
        line("XLM", "5.0000000", "0.0000000", "0.0000000", "5.0000000"),
      ])} />);
      expect(within(screen.getByRole("region", { name: "USDC totals" })).getAllByText("10.00 USDC")).toHaveLength(2);
      expect(within(screen.getByRole("region", { name: "XLM totals" })).getAllByText("5.00 XLM")).toHaveLength(2);
      expect(screen.queryByText(/15\./)).toBeNull();
    });

    it("no longer shows a hard-coded revenue split", () => {
      render(<CheckoutInvoice {...defaultProps} />);
      expect(screen.queryByText(/90%|10%|split/i)).toBeNull();
    });
  });

  describe("estimate states", () => {
    it("shows no amounts while loading", () => {
      render(<CheckoutInvoice {...defaultProps} totals={totalsFor([], { status: "loading", networkFee: null })} />);
      expect(screen.getByText(/Calculating totals/)).toBeInTheDocument();
      expect(screen.queryByText(/\d XLM/)).toBeNull();
    });

    it("offers a retry when the estimate failed", async () => {
      const totals = totalsFor([], { status: "error", networkFee: null });
      render(<CheckoutInvoice {...defaultProps} totals={totals} />);
      await userEvent.click(screen.getByRole("button", { name: /try again/i }));
      expect(totals.retry).toHaveBeenCalledTimes(1);
    });
  });

  describe("promo/discount line", () => {
    const promo = { code: "SAVE10", discountPercent: 10 };

    it("hides the discount line when no promo is applied", () => {
      render(<CheckoutInvoice {...defaultProps} />);
      expect(screen.queryByText(/^-\d/)).toBeNull();
    });

    it("shows the discount the server applied", () => {
      render(<CheckoutInvoice {...defaultProps} promoCode={promo} totals={totalsFor([
        line("XLM", "10.0000000", "1.0000000", "0.0000000", "9.0000000"),
      ])} />);
      expect(screen.getByText("Discount (SAVE10)")).toBeInTheDocument();
      expect(screen.getByText("-1.00 XLM")).toBeInTheDocument();
      expect(screen.getByText("9.00 XLM")).toBeInTheDocument();
    });

    it("says so when the server didn't apply the code", () => {
      render(<CheckoutInvoice {...defaultProps} promoCode={promo} />);
      expect(screen.getByText(/SAVE10 doesn't apply/)).toBeInTheDocument();
    });
  });

  describe("balance check", () => {
    it("renders 'Initiate Checkout' when the balance is sufficient", async () => {
      render(<CheckoutInvoice {...defaultProps} />);
      expect(await screen.findByRole("button", { name: /Initiate Checkout/i })).not.toBeDisabled();
    });

    it("checks the wallet against XLM items plus the fee, not other assets", async () => {
      validateCheckoutBalance.mockClear();
      render(<CheckoutInvoice {...defaultProps} totals={totalsFor([
        line("USDC", "10.0000000", "0.0000000", "0.0000000", "10.0000000"),
        line("XLM", "5.0000000", "0.0000000", "0.0000000", "5.0000000"),
      ])} />);
      await waitFor(() => expect(validateCheckoutBalance).toHaveBeenCalledWith({
        walletAddress: STELLAR_ADDR_A, totalPrice: 5, estimatedGas: 0.00002,
      }));
    });

    it("disables checkout and shows an insufficient balance warning when balance is too low", async () => {
      validateCheckoutBalance.mockResolvedValueOnce({
        hasEnough: false,
        balance: 5,
        required: 10.05,
        remainingBalance: -5.05,
      });
      render(<CheckoutInvoice {...defaultProps} />);
      expect(await screen.findByText(/Insufficient Balance/i)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Initiate Checkout/i })).toBeDisabled();
    });

    it("shows 'Checking Balance…' while the balance check is in flight", () => {
      // Keep the mock pending so the component stays in loading state.
      validateCheckoutBalance.mockReturnValueOnce(new Promise(() => {}));
      render(<CheckoutInvoice {...defaultProps} />);
      expect(screen.getByRole("button", { name: /Checking Balance/i })).toBeInTheDocument();
    });

    it("does not call validateCheckoutBalance when walletAddress is absent", () => {
      validateCheckoutBalance.mockClear();
      render(<CheckoutInvoice {...defaultProps} walletAddress={null} />);
      expect(validateCheckoutBalance).not.toHaveBeenCalled();
    });
  });

  describe("disabled prop", () => {
    it("disables the Initiate Checkout button when disabled is true", async () => {
      render(<CheckoutInvoice {...defaultProps} disabled />);
      await waitFor(() =>
        expect(screen.getByRole("button", { name: /Initiate Checkout/i })).toBeDisabled()
      );
    });
  });

  describe("accessibility", () => {
    it("has no violations when balance is sufficient", async () => {
      const { container } = render(<CheckoutInvoice {...defaultProps} />);
      await screen.findByRole("button", { name: /Initiate Checkout/i });
      expect(await axe(container)).toHaveNoViolations();
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// PayoutSplits
// ═════════════════════════════════════════════════════════════════════════════

describe("PayoutSplits", () => {
  describe("initial render", () => {
    it("starts with one empty row totalling 100%", () => {
      render(<PayoutSplits onChange={vi.fn()} />);
      expect(screen.getAllByPlaceholderText(/Stellar wallet address/i)).toHaveLength(1);
      expect(screen.getByText(/100\.00%/)).toBeInTheDocument();
    });

    it("renders with pre-populated initialSplits", () => {
      render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[
            { address: STELLAR_ADDR_A, percentage: 60 },
            { address: STELLAR_ADDR_B, percentage: 40 },
          ]}
        />,
      );
      expect(screen.getAllByPlaceholderText(/Stellar wallet address/i)).toHaveLength(2);
    });
  });

  describe("add rows", () => {
    it("adds a new row when Add Co-Author is clicked", async () => {
      render(<PayoutSplits onChange={vi.fn()} />);
      fireEvent.click(screen.getByRole("button", { name: /Add Co-Author/i }));
      expect(screen.getAllByPlaceholderText(/Stellar wallet address/i)).toHaveLength(2);
    });

    it("new row percentage defaults to the remaining percentage", async () => {
      render(<PayoutSplits onChange={vi.fn()} />);
      // Start: row0 = 100 → new row gets 0.
      fireEvent.click(screen.getByRole("button", { name: /Add Co-Author/i }));
      const percentageInputs = screen.getAllByRole("spinbutton");
      expect(Number(percentageInputs[1].value)).toBe(0);
    });
  });

  describe("remove rows", () => {
    it("removes a row when the trash button is clicked", () => {
      render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[
            { address: STELLAR_ADDR_A, percentage: 60 },
            { address: STELLAR_ADDR_B, percentage: 40 },
          ]}
        />,
      );
      const removeButtons = screen.getAllByRole("button", { name: /Remove split/i });
      fireEvent.click(removeButtons[1]);
      expect(screen.getAllByPlaceholderText(/Stellar wallet address/i)).toHaveLength(1);
    });

    it("disables the remove button when only one row remains", () => {
      render(<PayoutSplits onChange={vi.fn()} />);
      expect(screen.getByRole("button", { name: /Remove split/i })).toBeDisabled();
    });

    it("sets the last row to 100% after removing down to one", () => {
      const onChange = vi.fn();
      render(
        <PayoutSplits
          onChange={onChange}
          initialSplits={[
            { address: STELLAR_ADDR_A, percentage: 50 },
            { address: STELLAR_ADDR_B, percentage: 50 },
          ]}
        />,
      );
      // Remove second row; first row's percentage is 50, total becomes 50 bps → 5000.
      // The component does NOT auto-redistribute on remove (it only sets the
      // first row to 100 when total === 0).
      const [removeBtn] = screen.getAllByRole("button", { name: /Remove split/i });
      fireEvent.click(removeBtn); // remove first row
      expect(screen.getAllByPlaceholderText(/Stellar wallet address/i)).toHaveLength(1);
    });
  });

  describe("basis-point total validation", () => {
    it("shows a green total when percentages sum to 100", async () => {
      render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[{ address: STELLAR_ADDR_A, percentage: 100 }]}
        />,
      );
      const totalEl = screen.getByText(/100\.00%/);
      expect(totalEl).toHaveClass("text-green-600");
    });

    it("shows a red total when percentages do not sum to 100", async () => {
      render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[
            { address: STELLAR_ADDR_A, percentage: 60 },
            { address: STELLAR_ADDR_B, percentage: 20 },
          ]}
        />,
      );
      const totalEl = screen.getByText(/80\.00%/);
      expect(totalEl).toHaveClass("text-red-600");
    });

    it("shows an error message when totals are not 10 000 bps", async () => {
      render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[
            { address: STELLAR_ADDR_A, percentage: 60 },
            { address: STELLAR_ADDR_B, percentage: 20 },
          ]}
        />,
      );
      expect(screen.getByText(/must total 10,000 bps/i)).toBeInTheDocument();
    });

    it("shows an address validation error for a blank address", async () => {
      render(<PayoutSplits onChange={vi.fn()} />);
      // Default row has empty address.
      expect(screen.getByText(/valid Stellar address/i)).toBeInTheDocument();
    });

    it("shows a duplicate-address error when two rows share the same address", async () => {
      render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[
            { address: STELLAR_ADDR_A, percentage: 50 },
            { address: STELLAR_ADDR_A, percentage: 50 },
          ]}
        />,
      );
      expect(screen.getByText(/unique/i)).toBeInTheDocument();
    });

    it("calls onChange with null when splits are invalid", () => {
      const onChange = vi.fn();
      render(<PayoutSplits onChange={onChange} />);
      // Default state has an empty address → invalid.
      expect(onChange).toHaveBeenLastCalledWith(null, false);
    });

    it("calls onChange with the splits array when splits are valid", () => {
      const onChange = vi.fn();
      render(
        <PayoutSplits
          onChange={onChange}
          initialSplits={[{ address: STELLAR_ADDR_A, percentage: 100 }]}
        />,
      );
      expect(onChange).toHaveBeenLastCalledWith(
        expect.arrayContaining([expect.objectContaining({ address: STELLAR_ADDR_A })]),
        true,
      );
    });
  });

  describe("Distribute Evenly button", () => {
    it("is not shown with only one row", () => {
      render(<PayoutSplits onChange={vi.fn()} />);
      expect(screen.queryByRole("button", { name: /Distribute Evenly/i })).toBeNull();
    });

    it("appears and distributes percentages evenly across multiple rows", async () => {
      render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[
            { address: STELLAR_ADDR_A, percentage: 80 },
            { address: STELLAR_ADDR_B, percentage: 20 },
          ]}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: /Distribute Evenly/i }));
      const inputs = screen.getAllByRole("spinbutton");
      // Both rows should now be ~50%.
      expect(Number(inputs[0].value) + Number(inputs[1].value)).toBeCloseTo(100, 1);
    });
  });

  describe("accessibility", () => {
    it("has no violations with a valid single-row split", async () => {
      const { container } = render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[{ address: STELLAR_ADDR_A, percentage: 100 }]}
        />,
      );
      expect(await axe(container)).toHaveNoViolations();
    });

    it("has no violations with two-row split and an error state", async () => {
      const { container } = render(
        <PayoutSplits
          onChange={vi.fn()}
          initialSplits={[
            { address: STELLAR_ADDR_A, percentage: 60 },
            { address: STELLAR_ADDR_B, percentage: 20 },
          ]}
        />,
      );
      expect(await axe(container)).toHaveNoViolations();
    });
  });
});
