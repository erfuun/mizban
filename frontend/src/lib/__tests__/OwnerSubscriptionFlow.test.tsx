// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import OwnerSubscriptionCallbackPage from "@/app/owner/subscriptions/callback/page";
import { OwnerVenueDashboard } from "@/components/OwnerVenueDashboard";
import {
  ApiError,
  getOwnerVenue,
  getOwnerVenueSubscription,
  initiateSubscriptionPayment,
  listOwnerVenueBookings,
  listOwnerVenueSpaces,
  listPinBlockedSlots,
  listSpaceTablePins,
  listSubscriptionPlans,
  listVenueAddons,
  listVenueSlots,
  listVenueSubscriptionHistory,
  listVenueSubscriptionPayments,
  type SubscriptionPaymentInitiateOut,
  type SubscriptionPaymentOut,
  type SubscriptionPlanOut,
  type VenueOwnerOut,
  type VenueSubscriptionHistoryOut,
  type VenueSubscriptionOut,
} from "@/lib/api";
import {
  getSubscriptionHistoryNoteLabel,
  getSubscriptionPaymentStatusLabel,
  getSubscriptionSourceLabel,
  mapSubscriptionErrorToPersian,
} from "@/lib/owner";

const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
};

let mockSearchParams = new URLSearchParams("");

let mockAuthState: {
  user: {
    id: number;
    phone_number: string;
    full_name: string;
    role: string;
  } | null;
  loading: boolean;
} = {
  user: {
    id: 1,
    phone_number: "09123456789",
    full_name: "مالک تست",
    role: "VENUE_OWNER",
  },
  loading: false,
};

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => mockSearchParams,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) =>
    React.createElement("a", { href, ...rest }, children),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => mockAuthState,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    getOwnerVenue: vi.fn(),
    getOwnerVenueSubscription: vi.fn(),
    listOwnerVenueSpaces: vi.fn(),
    listOwnerVenueBookings: vi.fn(),
    listSpaceTablePins: vi.fn().mockResolvedValue([]),
    listVenueSlots: vi.fn().mockResolvedValue([]),
    listPinBlockedSlots: vi.fn().mockResolvedValue([]),
    listVenueAddons: vi.fn(),
    listSubscriptionPlans: vi.fn(),
    listVenueSubscriptionHistory: vi.fn(),
    listVenueSubscriptionPayments: vi.fn(),
    initiateSubscriptionPayment: vi.fn(),
  };
});

const mockedGetOwnerVenue = vi.mocked(getOwnerVenue);
const mockedGetOwnerVenueSubscription = vi.mocked(getOwnerVenueSubscription);
const mockedListOwnerVenueSpaces = vi.mocked(listOwnerVenueSpaces);
const mockedListOwnerVenueBookings = vi.mocked(listOwnerVenueBookings);
const mockedListSpaceTablePins = vi.mocked(listSpaceTablePins);
const mockedListVenueSlots = vi.mocked(listVenueSlots);
const mockedListPinBlockedSlots = vi.mocked(listPinBlockedSlots);
const mockedListVenueAddons = vi.mocked(listVenueAddons);
const mockedListSubscriptionPlans = vi.mocked(listSubscriptionPlans);
const mockedListVenueSubscriptionHistory = vi.mocked(listVenueSubscriptionHistory);
const mockedListVenueSubscriptionPayments = vi.mocked(listVenueSubscriptionPayments);
const mockedInitiateSubscriptionPayment = vi.mocked(initiateSubscriptionPayment);

const APPROVED_VENUE: VenueOwnerOut = {
  id: 9,
  name: "کافه تست",
  slug: "test-cafe",
  city: "تهران",
  venue_type: "CAFE",
  address: "خیابان ولیعصر",
  description: "",
  operating_hours: [],
  design_addons: [],
  is_approved: true,
  review_status: "APPROVED",
  rejection_reason: "",
  submitted_for_review_at: null,
  subscription_status: "INACTIVE",
  is_publicly_visible: false,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

const INACTIVE_SUB: VenueSubscriptionOut = {
  is_active: false,
  plan_name: null,
  starts_at: null,
  expires_at: null,
  jalali_expires_at: null,
  days_remaining: 0,
  has_ever_subscribed: false,
};

const ACTIVE_SUB: VenueSubscriptionOut = {
  is_active: true,
  plan_name: "طرح رایگان",
  starts_at: "2026-11-28T10:00:00Z",
  expires_at: "2026-12-12T10:00:00Z",
  jalali_expires_at: "۱۴۰۵/۰۹/۲۱",
  days_remaining: 14,
  has_ever_subscribed: true,
};

const FREE_PLAN: SubscriptionPlanOut = {
  id: 1,
  name: "طرح رایگان",
  duration_days: 14,
  price_toman: 0,
  is_active: true,
};

const PAID_PLAN: SubscriptionPlanOut = {
  id: 2,
  name: "طرح طلایی",
  duration_days: 30,
  price_toman: 250_000,
  is_active: true,
};

function makeHistoryRow(overrides: Partial<VenueSubscriptionHistoryOut> = {}): VenueSubscriptionHistoryOut {
  return {
    id: 101,
    venue_id: 9,
    plan_id: 1,
    plan_name: "طرح رایگان",
    duration_days: 14,
    price_toman: 0,
    starts_at: "2026-11-28T10:00:00Z",
    expires_at: "2026-12-12T10:00:00Z",
    jalali_starts_at: "۱۴۰۵/۰۹/۰۷",
    jalali_expires_at: "۱۴۰۵/۰۹/۲۱",
    is_active_window: true,
    source: "ONLINE_PAYMENT",
    amount_paid_toman: 0,
    payment_status: "SUCCESS",
    tracking_code: "",
    note: "Direct plan #1",
    created_at: "2026-11-28T10:00:00Z",
    ...overrides,
  };
}

function makePaymentRow(overrides: Partial<SubscriptionPaymentOut> = {}): SubscriptionPaymentOut {
  return {
    id: 201,
    venue_id: 9,
    plan_id: 2,
    plan_name: "طرح طلایی",
    amount_toman: 250_000,
    status: "FAILED",
    provider_name: "sandbox",
    tracking_code: "",
    venue_subscription_id: null,
    created_at: "2026-11-28T10:00:00Z",
    verified_at: null,
    ...overrides,
  };
}

describe("Owner subscription purchase, history & callback flow (Task 5)", () => {
  const assignSpy = vi.fn();
  const originalLocation = window.location;

  beforeEach(() => {
    vi.resetAllMocks();
    mockAuthState = {
      user: {
        id: 1,
        phone_number: "09123456789",
        full_name: "مالک تست",
        role: "VENUE_OWNER",
      },
      loading: false,
    };
    mockedListSpaceTablePins.mockResolvedValue([]);
    mockedListVenueSlots.mockResolvedValue([]);
    mockedListPinBlockedSlots.mockResolvedValue([]);
    mockSearchParams = new URLSearchParams("");
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...originalLocation,
        origin: "http://localhost:3000",
        assign: assignSpy,
      },
    });
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: originalLocation,
    });
  });

  it("disables purchase/claim buttons and shows approval notice for unapproved venues", async () => {
    mockedGetOwnerVenue.mockResolvedValueOnce({
      ...APPROVED_VENUE,
      is_approved: false,
      review_status: "DRAFT",
    });
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(INACTIVE_SUB);
    mockedListOwnerVenueSpaces.mockResolvedValueOnce([]);
    mockedListOwnerVenueBookings.mockResolvedValueOnce([]);
    mockedListVenueAddons.mockResolvedValueOnce([]);
    mockedListSubscriptionPlans.mockResolvedValueOnce([FREE_PLAN, PAID_PLAN]);
    mockedListVenueSubscriptionHistory.mockResolvedValueOnce([]);
    mockedListVenueSubscriptionPayments.mockResolvedValueOnce([]);

    render(React.createElement(OwnerVenueDashboard, { venueId: 9 }));

    expect(await screen.findByText("مدیریت و خرید اشتراک")).toBeInTheDocument();
    expect(screen.getByText(/هنوز توسط مدیر پلتفرم تایید نشده است/)).toBeInTheDocument();

    const freeBtn = screen.getByRole("button", { name: "فعال‌سازی رایگان" });
    const paidBtn = screen.getByRole("button", { name: "خرید اشتراک" });
    expect(freeBtn).toBeDisabled();
    expect(paidBtn).toBeDisabled();
    expect(mockedInitiateSubscriptionPayment).not.toHaveBeenCalled();
  });

  it("marks already-claimed 0-Toman plan as قبلاً استفاده شده and initiates paid plan redirect", async () => {
    const user = userEvent.setup();
    mockedGetOwnerVenue.mockResolvedValueOnce(APPROVED_VENUE);
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(ACTIVE_SUB);
    mockedListOwnerVenueSpaces.mockResolvedValueOnce([]);
    mockedListOwnerVenueBookings.mockResolvedValueOnce([]);
    mockedListVenueAddons.mockResolvedValueOnce([]);
    mockedListSubscriptionPlans.mockResolvedValueOnce([FREE_PLAN, PAID_PLAN]);
    mockedListVenueSubscriptionHistory.mockResolvedValueOnce([makeHistoryRow({ plan_id: 1 })]);
    mockedListVenueSubscriptionPayments.mockResolvedValueOnce([makePaymentRow()]);

    const paidInitOut: SubscriptionPaymentInitiateOut = {
      transaction_id: 55,
      venue_id: 9,
      plan_id: 2,
      amount_toman: 250_000,
      currency: "TOMAN",
      status: "PENDING",
      provider_name: "sandbox",
      provider_reference: "SUB-AUTH-55",
      redirect_url: "https://sandbox.example.test/pay/SUB-AUTH-55",
      activated_immediately: false,
      subscription_id: null,
    };
    mockedInitiateSubscriptionPayment.mockResolvedValueOnce(paidInitOut);

    render(React.createElement(OwnerVenueDashboard, { venueId: 9 }));

    expect(await screen.findByText("طرح طلایی")).toBeInTheDocument();
    expect(screen.getByText("۲۵۰٬۰۰۰ تومان")).toBeInTheDocument();
    expect(screen.getAllByText("رایگان").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Direct plan/i)).not.toBeInTheDocument();
    expect(screen.getByText("فعال‌سازی مستقیم رایگان")).toBeInTheDocument();

    const claimedBtn = screen.getByRole("button", { name: "قبلاً استفاده شده" });
    expect(claimedBtn).toBeDisabled();

    const renewBtn = screen.getByRole("button", { name: "تمدید اشتراک" });
    expect(renewBtn).toBeEnabled();
    await user.click(renewBtn);

    await waitFor(() => expect(mockedInitiateSubscriptionPayment).toHaveBeenCalledTimes(1));
    expect(mockedInitiateSubscriptionPayment).toHaveBeenCalledWith({
      venue_id: 9,
      plan_id: 2,
      idempotency_key: expect.any(String),
      callback_url: "http://localhost:3000/owner/subscriptions/callback?venue_id=9",
    });
    expect(assignSpy).toHaveBeenCalledWith("https://sandbox.example.test/pay/SUB-AUTH-55");
  });

  it("activates 0-Toman plan immediately and refreshes subscription badge and history without redirecting", async () => {
    const user = userEvent.setup();
    mockedGetOwnerVenue.mockResolvedValueOnce(APPROVED_VENUE);
    mockedGetOwnerVenueSubscription
      .mockResolvedValueOnce(INACTIVE_SUB)
      .mockResolvedValueOnce(ACTIVE_SUB);
    mockedListOwnerVenueSpaces.mockResolvedValueOnce([]);
    mockedListOwnerVenueBookings.mockResolvedValueOnce([]);
    mockedListVenueAddons.mockResolvedValueOnce([]);
    mockedListSubscriptionPlans.mockResolvedValueOnce([FREE_PLAN]);
    mockedListVenueSubscriptionHistory
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeHistoryRow({ plan_id: 1 })]);
    mockedListVenueSubscriptionPayments
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const freeInitOut: SubscriptionPaymentInitiateOut = {
      transaction_id: 56,
      venue_id: 9,
      plan_id: 1,
      amount_toman: 0,
      currency: "TOMAN",
      status: "SUCCESS",
      provider_name: "direct",
      provider_reference: null,
      redirect_url: "",
      activated_immediately: true,
      subscription_id: 101,
    };
    mockedInitiateSubscriptionPayment.mockResolvedValueOnce(freeInitOut);

    render(React.createElement(OwnerVenueDashboard, { venueId: 9 }));

    const claimBtn = await screen.findByRole("button", { name: "فعال‌سازی رایگان" });
    await user.click(claimBtn);

    await waitFor(() => expect(mockedInitiateSubscriptionPayment).toHaveBeenCalledTimes(1));
    expect(assignSpy).not.toHaveBeenCalled();

    expect(await screen.findByText("۱۴۰۵/۰۹/۲۱", { selector: "div" })).toBeInTheDocument();
    expect(screen.queryByText(/Direct plan/i)).not.toBeInTheDocument();
    expect(screen.getByText("فعال‌سازی مستقیم رایگان")).toBeInTheDocument();
    await waitFor(() => expect(mockedGetOwnerVenueSubscription).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(mockedListVenueSubscriptionHistory).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "قبلاً استفاده شده" })).toBeDisabled();
  });

  it("rotates idempotency_key after gateway ApiError, scopes key by venueId, and guards empty redirect_url", async () => {
    const user = userEvent.setup();
    mockedGetOwnerVenue.mockResolvedValueOnce(APPROVED_VENUE);
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(INACTIVE_SUB);
    mockedListOwnerVenueSpaces.mockResolvedValueOnce([]);
    mockedListOwnerVenueBookings.mockResolvedValueOnce([]);
    mockedListVenueAddons.mockResolvedValueOnce([]);
    mockedListSubscriptionPlans.mockResolvedValueOnce([PAID_PLAN]);
    mockedListVenueSubscriptionHistory.mockResolvedValueOnce([]);
    mockedListVenueSubscriptionPayments.mockResolvedValueOnce([]);

    mockedInitiateSubscriptionPayment
      .mockRejectedValueOnce(new ApiError(504, "PAYMENT_GATEWAY_TIMEOUT", "Gateway timeout", {}))
      .mockResolvedValueOnce({
        transaction_id: 70,
        venue_id: 9,
        plan_id: 2,
        amount_toman: 250_000,
        currency: "TOMAN",
        status: "FAILED",
        provider_name: "sandbox",
        provider_reference: null,
        redirect_url: "",
        activated_immediately: false,
        subscription_id: null,
      })
      .mockRejectedValueOnce(new Error("network drop"))
      .mockResolvedValueOnce({
        transaction_id: 71,
        venue_id: 10,
        plan_id: 2,
        amount_toman: 250_000,
        currency: "TOMAN",
        status: "PENDING",
        provider_name: "sandbox",
        provider_reference: "SUB-AUTH-71",
        redirect_url: "https://sandbox.example.test/pay/SUB-AUTH-71",
        activated_immediately: false,
        subscription_id: null,
      });

    const { rerender } = render(React.createElement(OwnerVenueDashboard, { venueId: 9 }));

    const buyBtn = await screen.findByRole("button", { name: "خرید اشتراک" });
    await user.click(buyBtn);
    expect(await screen.findByText(/پاسخ از درگاه پرداخت با تاخیر مواجه شد/)).toBeInTheDocument();
    expect(assignSpy).not.toHaveBeenCalled();

    // Retry after ApiError -> fresh idempotency_key; empty redirect_url -> shows error, never calls assign("")
    await user.click(screen.getByRole("button", { name: "خرید اشتراک" }));
    expect(await screen.findByText(/دریافت آدرس درگاه پرداخت با خطا مواجه شد/)).toBeInTheDocument();
    expect(assignSpy).not.toHaveBeenCalled();

    // Non-ApiError (network drop) on venue 9 preserves a key, then switching to venue 10 must rotate key
    await user.click(screen.getByRole("button", { name: "خرید اشتراک" }));
    expect(await screen.findByText(/خطایی در پردازش اشتراک رخ داد/)).toBeInTheDocument();

    mockedGetOwnerVenue.mockResolvedValueOnce({ ...APPROVED_VENUE, id: 10, name: "کافه دوم" });
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(INACTIVE_SUB);
    mockedListOwnerVenueSpaces.mockResolvedValueOnce([]);
    mockedListOwnerVenueBookings.mockResolvedValueOnce([]);
    mockedListVenueAddons.mockResolvedValueOnce([]);
    mockedListSubscriptionPlans.mockResolvedValueOnce([PAID_PLAN]);
    mockedListVenueSubscriptionHistory.mockResolvedValueOnce([]);
    mockedListVenueSubscriptionPayments.mockResolvedValueOnce([]);

    rerender(React.createElement(OwnerVenueDashboard, { venueId: 10 }));
    expect(await screen.findByText("کافه دوم")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "خرید اشتراک" }));
    await waitFor(() => expect(mockedInitiateSubscriptionPayment).toHaveBeenCalledTimes(4));
    expect(assignSpy).toHaveBeenCalledTimes(1);
    expect(assignSpy).toHaveBeenCalledWith("https://sandbox.example.test/pay/SUB-AUTH-71");

    const key1 = mockedInitiateSubscriptionPayment.mock.calls[0]![0].idempotency_key;
    const key2 = mockedInitiateSubscriptionPayment.mock.calls[1]![0].idempotency_key;
    const key3 = mockedInitiateSubscriptionPayment.mock.calls[2]![0].idempotency_key;
    const key4 = mockedInitiateSubscriptionPayment.mock.calls[3]![0].idempotency_key;
    // F-06 item 16: retain idempotency_key across ApiError retry; rotate on empty redirect/venue switch
    expect(key2).toBe(key1);
    expect(key3).not.toBe(key2);
    expect(key4).not.toBe(key3);
  });

  it("rotates idempotency_key after PAYMENT_ALREADY_PROCESSED so retry succeeds with a fresh key", async () => {
    const user = userEvent.setup();
    mockedGetOwnerVenue.mockResolvedValueOnce(APPROVED_VENUE);
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(INACTIVE_SUB);
    mockedListOwnerVenueSpaces.mockResolvedValueOnce([]);
    mockedListOwnerVenueBookings.mockResolvedValueOnce([]);
    mockedListVenueAddons.mockResolvedValueOnce([]);
    mockedListSubscriptionPlans.mockResolvedValueOnce([PAID_PLAN]);
    mockedListVenueSubscriptionHistory.mockResolvedValueOnce([]);
    mockedListVenueSubscriptionPayments.mockResolvedValueOnce([]);

    mockedInitiateSubscriptionPayment
      .mockRejectedValueOnce(
        new ApiError(
          409,
          "PAYMENT_ALREADY_PROCESSED",
          "Subscription payment attempt already failed. Use a new idempotency_key to retry.",
          {}
        )
      )
      .mockResolvedValueOnce({
        transaction_id: 72,
        venue_id: 9,
        plan_id: 2,
        amount_toman: 250_000,
        currency: "TOMAN",
        status: "PENDING",
        provider_name: "sandbox",
        provider_reference: "SUB-AUTH-72",
        redirect_url: "https://sandbox.example.test/pay/SUB-AUTH-72",
        activated_immediately: false,
        subscription_id: null,
      });

    render(React.createElement(OwnerVenueDashboard, { venueId: 9 }));

    const buyBtn = await screen.findByRole("button", { name: "خرید اشتراک" });
    await user.click(buyBtn);
    await waitFor(() => expect(mockedInitiateSubscriptionPayment).toHaveBeenCalledTimes(1));
    expect(assignSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "خرید اشتراک" }));
    await waitFor(() => expect(mockedInitiateSubscriptionPayment).toHaveBeenCalledTimes(2));
    expect(assignSpy).toHaveBeenCalledWith("https://sandbox.example.test/pay/SUB-AUTH-72");

    const key1 = mockedInitiateSubscriptionPayment.mock.calls[0]![0].idempotency_key;
    const key2 = mockedInitiateSubscriptionPayment.mock.calls[1]![0].idempotency_key;
    expect(key2).not.toBe(key1);
  });

  it("OwnerSubscriptionCallbackPage displays active expiry on success and retry guidance on FAILED/TIMEOUT", async () => {
    mockSearchParams = new URLSearchParams(
      "venue_id=9&subscription_payment_id=55&payment_status=SUCCESS&subscription_id=101&tracking_code=TRK-7788"
    );
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce({
      ...ACTIVE_SUB,
      plan_name: "طرح طلایی",
      jalali_expires_at: "۱۴۰۵/۱۰/۰۷",
      days_remaining: 30,
    });

    render(React.createElement(OwnerSubscriptionCallbackPage));

    expect(await screen.findByText("اشتراک مجموعه فعال شد")).toBeInTheDocument();
    expect(screen.getByText("۱۴۰۵/۱۰/۰۷")).toBeInTheDocument();
    expect(screen.getByText("TRK-7788")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "بازگشت به داشبورد مجموعه" })).toHaveAttribute(
      "href",
      "/owner/venues/9"
    );

    cleanup();
    vi.resetAllMocks();

    mockSearchParams = new URLSearchParams(
      "venue_id=9&subscription_payment_id=55&payment_status=TIMEOUT&tracking_code="
    );
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(INACTIVE_SUB);

    render(React.createElement(OwnerSubscriptionCallbackPage));

    expect(await screen.findByText("زمان پرداخت در درگاه به پایان رسید")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /بازگشت به داشبورد مجموعه/ })).toHaveAttribute(
      "href",
      "/owner/venues/9"
    );
  });

  it("maps subscription errors and enums to natural Persian without leaking raw codes", () => {
    const errCodes = [
      "VENUE_NOT_APPROVED_FOR_SUBSCRIPTION",
      "FREE_PLAN_ALREADY_CLAIMED",
      "INACTIVE_SUBSCRIPTION_PLAN",
      "PAYMENT_GATEWAY_TIMEOUT",
      "PAYMENT_GATEWAY_ERROR",
    ];
    for (const code of errCodes) {
      const msg = mapSubscriptionErrorToPersian(new ApiError(400, code, "raw english", {}));
      expect(msg).not.toContain(code);
      expect(msg.length).toBeGreaterThan(10);
    }

    expect(getSubscriptionPaymentStatusLabel("SUCCESS")).toBe("موفق");
    expect(getSubscriptionPaymentStatusLabel("TIMEOUT")).toBe("منقضی‌شده");
    expect(getSubscriptionPaymentStatusLabel("UNKNOWN_CODE")).toBe("نامشخص");
    expect(getSubscriptionSourceLabel("ONLINE_PAYMENT")).toBe("پرداخت آنلاین");
    expect(getSubscriptionSourceLabel("ADMIN_GRANT")).toBe("فعال‌سازی توسط مدیر");
    expect(getSubscriptionSourceLabel("OTHER_RAW")).toBe("نامشخص");
    expect(getSubscriptionHistoryNoteLabel("Direct plan #1")).toBe("فعال‌سازی مستقیم رایگان");
    expect(getSubscriptionHistoryNoteLabel("Online payment #42")).toBe("پرداخت آنلاین");
    expect(getSubscriptionHistoryNoteLabel("یادداشت مدیر")).toBe("یادداشت مدیر");
    expect(getSubscriptionHistoryNoteLabel("")).toBe("—");
  });

  it("renders upcoming stacked subscription window as در صف فعال‌سازی instead of خاتمه‌یافته", async () => {
    const futureStart = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const futureEnd = new Date(Date.now() + 40 * 86_400_000).toISOString();
    mockedGetOwnerVenue.mockResolvedValueOnce(APPROVED_VENUE);
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(ACTIVE_SUB);
    mockedListOwnerVenueSpaces.mockResolvedValueOnce([]);
    mockedListOwnerVenueBookings.mockResolvedValueOnce([]);
    mockedListVenueAddons.mockResolvedValueOnce([]);
    mockedListSubscriptionPlans.mockResolvedValueOnce([FREE_PLAN, PAID_PLAN]);
    mockedListVenueSubscriptionHistory.mockResolvedValueOnce([
      makeHistoryRow({
        id: 102,
        plan_id: 2,
        plan_name: "طرح طلایی",
        starts_at: futureStart,
        expires_at: futureEnd,
        jalali_starts_at: "۱۴۰۵/۰۹/۲۱",
        jalali_expires_at: "۱۴۰۵/۱۰/۲۱",
        is_active_window: false,
        amount_paid_toman: 250_000,
        tracking_code: "TRK-NEXT",
      }),
      makeHistoryRow({
        id: 101,
        plan_id: 1,
        plan_name: "طرح رایگان",
        is_active_window: true,
      }),
    ]);
    mockedListVenueSubscriptionPayments.mockResolvedValueOnce([]);

    render(React.createElement(OwnerVenueDashboard, { venueId: 9 }));

    expect(await screen.findByText("در صف فعال‌سازی")).toBeInTheDocument();
    expect(screen.queryByText("خاتمه‌یافته")).not.toBeInTheDocument();
  });

  it("redirects unauthenticated users from subscription callback without showing payment result", async () => {
    mockAuthState = { user: null, loading: false };
    mockSearchParams = new URLSearchParams(
      "venue_id=9&payment_status=SUCCESS&tracking_code=TRK-99"
    );

    render(React.createElement(OwnerSubscriptionCallbackPage));

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        `/login?next=${encodeURIComponent(
          "/owner/subscriptions/callback?venue_id=9&payment_status=SUCCESS&tracking_code=TRK-99"
        )}`
      )
    );
    expect(mockedGetOwnerVenueSubscription).not.toHaveBeenCalled();
    expect(screen.queryByText("اشتراک مجموعه فعال شد")).not.toBeInTheDocument();
  });

  it("shows forbidden message to non-owner users on subscription callback", async () => {
    mockAuthState = {
      user: {
        id: 5,
        phone_number: "09120000005",
        full_name: "مشتری تست",
        role: "CUSTOMER",
      },
      loading: false,
    };
    mockSearchParams = new URLSearchParams("venue_id=9&payment_status=SUCCESS");

    render(React.createElement(OwnerSubscriptionCallbackPage));

    expect(await screen.findByText("عدم دسترسی")).toBeInTheDocument();
    expect(mockedGetOwnerVenueSubscription).not.toHaveBeenCalled();
    expect(screen.queryByText("اشتراک مجموعه فعال شد")).not.toBeInTheDocument();
  });

  it("renders CANCELLED state on subscription callback for authenticated owner", async () => {
    mockSearchParams = new URLSearchParams(
      "venue_id=9&payment_status=CANCELLED&tracking_code=TRK-CXL"
    );
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(INACTIVE_SUB);

    render(React.createElement(OwnerSubscriptionCallbackPage));

    expect(await screen.findByText("پرداخت اشتراک لغو شد")).toBeInTheDocument();
    expect(screen.getByText("پرداخت توسط شما لغو شد و اشتراک مجموعه فعال نگردید.")).toBeInTheDocument();
    expect(screen.getByText("TRK-CXL")).toBeInTheDocument();
  });
});
