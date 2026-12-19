// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import AdminVenuesPage from "@/app/admin/venues/page";
import AdminReviewsPage from "@/app/admin/reviews/page";
import AdminSubscriptionsPage from "@/app/admin/subscriptions/page";
import AdminDashboardPage from "@/app/admin/page";
import { OwnerVenueDashboard } from "@/components/OwnerVenueDashboard";
import {
  approveAdminVenue,
  getFinancialReport,
  getOwnerVenue,
  getOwnerVenueSubscription,
  hideReview,
  listAdminReviews,
  listAdminSubscriptionPlans,
  listAdminVenues,
  listOwnerVenueBookings,
  listOwnerVenueSpaces,
  listPublicVenues,
  listSubscriptionPlans,
  listVenueAddons,
  listVenueSubscriptionHistory,
  listVenueSubscriptionPayments,
  updateAdminSubscriptionPlan,
  type VenueSubscriptionHistoryOut,
} from "@/lib/api";

const mockRouter = { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() };
let mockAuthState: { user: { id: number; phone: string; role: string } | null; loading: boolean } = {
  user: { id: 1, phone: "09120000000", role: "ADMIN" },
  loading: false,
};

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) =>
    React.createElement("a", { href, ...rest }, children),
}));

vi.mock("@/lib/auth", () => ({ useAuth: () => mockAuthState }));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listAdminVenues: vi.fn(),
    listAdminReviews: vi.fn(),
    listPublicVenues: vi.fn(),
    getFinancialReport: vi.fn(),
    approveAdminVenue: vi.fn(),
    hideReview: vi.fn(),
    listAdminSubscriptionPlans: vi.fn(),
    updateAdminSubscriptionPlan: vi.fn(),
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
  };
});

function deferred<T>() {
  let resolve!: (val: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("F-06 finalize items 13 & 8", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuthState = { user: { id: 1, phone: "09120000000", role: "ADMIN" }, loading: false };
  });

  afterEach(() => {
    cleanup();
  });

  it("item 13 (admin/page.tsx): keeps venue A disabled while approving venue B", async () => {
    const user = userEvent.setup();
    const d1 = deferred<Awaited<ReturnType<typeof approveAdminVenue>>>();
    const d2 = deferred<Awaited<ReturnType<typeof approveAdminVenue>>>();
    vi.mocked(listAdminVenues).mockResolvedValue([
      { id: 1, name: "کافه الف", slug: "a", is_approved: false, review_status: "PENDING_REVIEW" },
      { id: 2, name: "کافه ب", slug: "b", is_approved: false, review_status: "PENDING_REVIEW" },
    ]);
    vi.mocked(listAdminReviews).mockResolvedValue([]);
    vi.mocked(getFinancialReport).mockResolvedValue({
      payments: { total_toman: 0, count: 0, counts_by_status: {}, rows: [] },
      wallet: { total_credit_toman: 0, total_debit_toman: 0, count: 0, rows: [] },
      subscriptions: { total_toman: 0, count: 0, rows: [] },
    });
    vi.mocked(approveAdminVenue).mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    render(React.createElement(AdminDashboardPage));
    const buttons = await screen.findAllByRole("button", { name: "تایید فوری" });
    await user.click(buttons[0]!);
    await user.click(buttons[1]!);

    expect(buttons[0]).toBeDisabled();
    expect(buttons[1]).toBeDisabled();
    d1.resolve({ id: 1, slug: "a", is_approved: true, review_status: "APPROVED", rejection_reason: "", message: "" });
    d2.resolve({ id: 2, slug: "b", is_approved: true, review_status: "APPROVED", rejection_reason: "", message: "" });
  });

  it("item 13 (admin/venues/page.tsx): keeps row A disabled while approving row B", async () => {
    const user = userEvent.setup();
    const d1 = deferred<Awaited<ReturnType<typeof approveAdminVenue>>>();
    const d2 = deferred<Awaited<ReturnType<typeof approveAdminVenue>>>();
    vi.mocked(listAdminVenues).mockResolvedValue([
      { id: 1, name: "کافه الف", slug: "a", is_approved: false, review_status: "PENDING_REVIEW" },
      { id: 2, name: "کافه ب", slug: "b", is_approved: false, review_status: "PENDING_REVIEW" },
    ]);
    vi.mocked(approveAdminVenue).mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    render(React.createElement(AdminVenuesPage));
    const approveBtns = await screen.findAllByRole("button", { name: "تایید" });
    const rejectBtns = screen.getAllByRole("button", { name: "رد با دلیل" });
    await user.click(approveBtns[0]!);
    await user.click(approveBtns[1]!);

    expect(approveBtns[0]).toBeDisabled();
    expect(rejectBtns[0]).toBeDisabled();
    expect(approveBtns[1]).toBeDisabled();
    d1.resolve({ id: 1, slug: "a", is_approved: true, review_status: "APPROVED", rejection_reason: "", message: "" });
    d2.resolve({ id: 2, slug: "b", is_approved: true, review_status: "APPROVED", rejection_reason: "", message: "" });
  });

  it("item 13 (admin/reviews/page.tsx): keeps review A disabled while hiding review B", async () => {
    const user = userEvent.setup();
    const d1 = deferred<Awaited<ReturnType<typeof hideReview>>>();
    const d2 = deferred<Awaited<ReturnType<typeof hideReview>>>();
    vi.mocked(listPublicVenues).mockResolvedValue([]);
    vi.mocked(listAdminReviews).mockResolvedValue([
      { id: 1, booking_id: 1, venue_id: 1, table_number: "1", rating: 5, text: "خوب", reviewer_name: "ع", is_visible: true, created_at: "2026-12-01T00:00:00Z" },
      { id: 2, booking_id: 2, venue_id: 1, table_number: "2", rating: 4, text: "عالی", reviewer_name: "س", is_visible: true, created_at: "2026-12-02T00:00:00Z" },
    ]);
    vi.mocked(hideReview).mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    render(React.createElement(AdminReviewsPage));
    const hideBtns = await screen.findAllByRole("button", { name: "پنهان کردن" });
    await user.click(hideBtns[0]!);
    await user.click(hideBtns[1]!);

    expect(hideBtns[0]).toBeDisabled();
    expect(hideBtns[1]).toBeDisabled();
    d1.resolve({ id: 1, booking_id: 1, venue_id: 1, table_number: "1", rating: 5, text: "خوب", reviewer_name: "ع", is_visible: false, created_at: "2026-12-01T00:00:00Z" });
    d2.resolve({ id: 2, booking_id: 2, venue_id: 1, table_number: "2", rating: 4, text: "عالی", reviewer_name: "س", is_visible: false, created_at: "2026-12-02T00:00:00Z" });
  });

  it("item 13 (admin/subscriptions/page.tsx): keeps plan A disabled while toggling plan B", async () => {
    const user = userEvent.setup();
    const d1 = deferred<Awaited<ReturnType<typeof updateAdminSubscriptionPlan>>>();
    const d2 = deferred<Awaited<ReturnType<typeof updateAdminSubscriptionPlan>>>();
    vi.mocked(listAdminSubscriptionPlans).mockResolvedValue([
      { id: 1, name: "طرح الف", duration_days: 30, price_toman: 100_000, is_active: true },
      { id: 2, name: "طرح ب", duration_days: 60, price_toman: 200_000, is_active: true },
    ]);
    vi.mocked(listAdminVenues).mockResolvedValue([]);
    vi.mocked(updateAdminSubscriptionPlan).mockReturnValueOnce(d1.promise).mockReturnValueOnce(d2.promise);

    render(React.createElement(AdminSubscriptionsPage));
    const toggleBtns = await screen.findAllByRole("button", { name: "غیرفعال‌سازی" });
    await user.click(toggleBtns[0]!);
    await user.click(toggleBtns[1]!);

    expect(toggleBtns[0]).toBeDisabled();
    expect(toggleBtns[1]).toBeDisabled();
    d1.resolve({ id: 1, name: "طرح الف", duration_days: 30, price_toman: 100_000, is_active: false });
    d2.resolve({ id: 2, name: "طرح ب", duration_days: 60, price_toman: 200_000, is_active: false });
  });

  it("item 8 (OwnerVenueDashboard): disables free plan button when 50-row history may be truncated", async () => {
    mockAuthState = { user: { id: 1, phone: "09123456789", role: "VENUE_OWNER" }, loading: false };
    vi.mocked(getOwnerVenue).mockResolvedValueOnce({
      id: 9,
      name: "کافه تست",
      slug: "test-cafe",
      city: "تهران",
      venue_type: "CAFE",
      address: "ولیعصر",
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
    });
    vi.mocked(getOwnerVenueSubscription).mockResolvedValueOnce({
      is_active: false,
      plan_name: null,
      starts_at: null,
      expires_at: null,
      jalali_expires_at: null,
      days_remaining: 0,
      has_ever_subscribed: true,
    });
    vi.mocked(listOwnerVenueSpaces).mockResolvedValueOnce([]);
    vi.mocked(listOwnerVenueBookings).mockResolvedValueOnce([]);
    vi.mocked(listVenueAddons).mockResolvedValueOnce([]);
    vi.mocked(listSubscriptionPlans).mockResolvedValueOnce([
      { id: 99, name: "طرح رایگان", duration_days: 14, price_toman: 0, is_active: true },
    ]);
    const fiftyPaidRows: VenueSubscriptionHistoryOut[] = Array.from({ length: 50 }, (_, idx) => ({
      id: idx + 1,
      venue_id: 9,
      plan_id: 2,
      plan_name: "طرح طلایی",
      duration_days: 30,
      price_toman: 250_000,
      starts_at: "2026-11-01T00:00:00Z",
      expires_at: "2026-12-01T00:00:00Z",
      jalali_starts_at: "۱۴۰۵/۰۸/۱۰",
      jalali_expires_at: "۱۴۰۵/۰۹/۱۰",
      is_active_window: false,
      source: "ONLINE_PAYMENT",
      amount_paid_toman: 250_000,
      payment_status: "SUCCESS",
      tracking_code: "T",
      note: "",
      created_at: "2026-11-01T00:00:00Z",
    }));
    vi.mocked(listVenueSubscriptionHistory).mockResolvedValueOnce(fiftyPaidRows);
    vi.mocked(listVenueSubscriptionPayments).mockResolvedValueOnce([]);

    render(React.createElement(OwnerVenueDashboard, { venueId: 9 }));

    expect(await screen.findByText("طرح رایگان")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "فعال‌سازی رایگان" })).not.toBeInTheDocument();
  });
});
