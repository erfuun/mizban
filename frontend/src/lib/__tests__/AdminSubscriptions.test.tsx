// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import AdminSubscriptionsPage from "@/app/admin/subscriptions/page";
import {
  activateAdminVenueSubscription,
  createAdminSubscriptionPlan,
  getOwnerVenueSubscription,
  listAdminSubscriptionPlans,
  listAdminVenues,
  listVenueSubscriptionHistory,
  updateAdminSubscriptionPlan,
  type SubscriptionPlanOut,
  type VenueAdminItemOut,
  type VenueSubscriptionHistoryOut,
  type VenueSubscriptionOut,
} from "@/lib/api";

const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
};

let mockSearchParams = new URLSearchParams("");

let mockAuthState: {
  user: { id: number; phone: string; role: string } | null;
  loading: boolean;
  logout: () => Promise<void>;
} = {
  user: { id: 1, phone: "09120000000", role: "ADMIN" },
  loading: false,
  logout: vi.fn(),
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
    listAdminSubscriptionPlans: vi.fn(),
    createAdminSubscriptionPlan: vi.fn(),
    updateAdminSubscriptionPlan: vi.fn(),
    listAdminVenues: vi.fn(),
    activateAdminVenueSubscription: vi.fn(),
    getOwnerVenueSubscription: vi.fn(),
    listVenueSubscriptionHistory: vi.fn(),
  };
});

const mockedListAdminSubscriptionPlans = vi.mocked(listAdminSubscriptionPlans);
const mockedCreateAdminSubscriptionPlan = vi.mocked(createAdminSubscriptionPlan);
const mockedUpdateAdminSubscriptionPlan = vi.mocked(updateAdminSubscriptionPlan);
const mockedListAdminVenues = vi.mocked(listAdminVenues);
const mockedActivateAdminVenueSubscription = vi.mocked(activateAdminVenueSubscription);
const mockedGetOwnerVenueSubscription = vi.mocked(getOwnerVenueSubscription);
const mockedListVenueSubscriptionHistory = vi.mocked(listVenueSubscriptionHistory);

const SAMPLE_PLANS: SubscriptionPlanOut[] = [
  {
    id: 1,
    name: "طرح پایه",
    duration_days: 30,
    price_toman: 150_000,
    is_active: true,
  },
  {
    id: 2,
    name: "طرح آزمایشی رایگان",
    duration_days: 14,
    price_toman: 0,
    is_active: false,
  },
];

const SAMPLE_VENUES: VenueAdminItemOut[] = [
  {
    id: 10,
    name: "کافه پاییز",
    slug: "cafe-paeez",
    is_approved: true,
    review_status: "APPROVED",
  },
  {
    id: 20,
    name: "رستوران بهار",
    slug: "rest-bahar",
    is_approved: true,
    review_status: "APPROVED",
  },
];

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
  plan_name: "طرح پایه",
  starts_at: "2026-11-28T10:00:00Z",
  expires_at: "2026-12-28T10:00:00Z",
  jalali_expires_at: "۱۴۰۵/۱۰/۰۷",
  days_remaining: 30,
  has_ever_subscribed: true,
};

function makeHistoryItem(
  overrides: Partial<VenueSubscriptionHistoryOut> = {}
): VenueSubscriptionHistoryOut {
  return {
    id: 501,
    venue_id: 20,
    plan_id: 1,
    plan_name: "طرح پایه",
    duration_days: 30,
    price_toman: 150_000,
    starts_at: "2026-11-28T10:00:00Z",
    expires_at: "2026-12-28T10:00:00Z",
    jalali_starts_at: "۱۴۰۵/۰۹/۰۷",
    jalali_expires_at: "۱۴۰۵/۱۰/۰۷",
    is_active_window: true,
    source: "ADMIN_GRANT",
    amount_paid_toman: 0,
    payment_status: null,
    tracking_code: "",
    note: "هدیه شروع همکاری",
    created_at: "2026-11-28T10:00:00Z",
    ...overrides,
  };
}

describe("AdminSubscriptionsPage (Task 6)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockSearchParams = new URLSearchParams("");
    mockAuthState = {
      user: { id: 1, phone: "09120000000", role: "ADMIN" },
      loading: false,
      logout: vi.fn(),
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("shows Persian forbidden alert for non-admin users and redirects logged-out users", async () => {
    mockAuthState = {
      user: { id: 2, phone: "09121111111", role: "VENUE_OWNER" },
      loading: false,
      logout: vi.fn(),
    };

    render(React.createElement(AdminSubscriptionsPage));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("فقط مدیران");
    expect(mockedListAdminSubscriptionPlans).not.toHaveBeenCalled();

    cleanup();
    mockAuthState = {
      user: null,
      loading: false,
      logout: vi.fn(),
    };
    render(React.createElement(AdminSubscriptionsPage));
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        `/login?next=${encodeURIComponent("/admin/subscriptions")}`
      )
    );
  });

  it("displays existing plans, creates a new plan, edits a plan, and toggles active state", async () => {
    const user = userEvent.setup();
    mockedListAdminSubscriptionPlans.mockResolvedValue([...SAMPLE_PLANS]);
    mockedListAdminVenues.mockResolvedValue([...SAMPLE_VENUES]);
    mockedCreateAdminSubscriptionPlan.mockResolvedValueOnce({
      id: 3,
      name: "طرح طلایی",
      duration_days: 90,
      price_toman: 400_000,
      is_active: true,
    });
    mockedUpdateAdminSubscriptionPlan
      .mockResolvedValueOnce({
        id: 1,
        name: "طرح پایه ویژه",
        duration_days: 45,
        price_toman: 200_000,
        is_active: true,
      })
      .mockResolvedValueOnce({
        id: 1,
        name: "طرح پایه ویژه",
        duration_days: 45,
        price_toman: 200_000,
        is_active: false,
      });

    render(React.createElement(AdminSubscriptionsPage));

    expect(await screen.findByText("طرح پایه")).toBeInTheDocument();
    expect(screen.getByText("۱۵۰٬۰۰۰ تومان")).toBeInTheDocument();
    expect(screen.getByText("طرح آزمایشی رایگان")).toBeInTheDocument();
    expect(screen.getByText("رایگان")).toBeInTheDocument();

    // Create a new plan
    await user.type(screen.getByLabelText("نام طرح"), "طرح طلایی");
    await user.type(screen.getByLabelText("مدت (روز)"), "90");
    await user.type(screen.getByLabelText("قیمت (تومان)"), "400000");
    await user.click(screen.getByRole("button", { name: "ایجاد طرح" }));

    await waitFor(() =>
      expect(mockedCreateAdminSubscriptionPlan).toHaveBeenCalledWith({
        name: "طرح طلایی",
        duration_days: 90,
        price_toman: 400_000,
        is_active: true,
      })
    );
    expect(await screen.findByText("۴۰۰٬۰۰۰ تومان")).toBeInTheDocument();

    // Edit "طرح پایه" (id=1)
    const baseRow = screen.getByText("طرح پایه").closest("tr")!;
    await user.click(within(baseRow).getByRole("button", { name: "ویرایش" }));

    const nameInput = screen.getByLabelText("نام طرح");
    const durationInput = screen.getByLabelText("مدت (روز)");
    const priceInput = screen.getByLabelText("قیمت (تومان)");
    await user.clear(nameInput);
    await user.type(nameInput, "طرح پایه ویژه");
    await user.clear(durationInput);
    await user.type(durationInput, "45");
    await user.clear(priceInput);
    await user.type(priceInput, "200000");
    await user.click(screen.getByRole("button", { name: "ذخیره تغییرات طرح" }));

    await waitFor(() =>
      expect(mockedUpdateAdminSubscriptionPlan).toHaveBeenNthCalledWith(1, 1, {
        name: "طرح پایه ویژه",
        duration_days: 45,
        price_toman: 200_000,
        is_active: true,
      })
    );
    expect(await screen.findByText("۲۰۰٬۰۰۰ تومان")).toBeInTheDocument();

    // Toggle active state of "طرح پایه ویژه" (id=1)
    const updatedRow = screen.getByText("طرح پایه ویژه").closest("tr")!;
    await user.click(within(updatedRow).getByRole("button", { name: "غیرفعال‌سازی" }));

    await waitFor(() =>
      expect(mockedUpdateAdminSubscriptionPlan).toHaveBeenNthCalledWith(2, 1, {
        name: "طرح پایه ویژه",
        duration_days: 45,
        price_toman: 200_000,
        is_active: false,
      })
    );
  });

  it("pre-selects venue from ?venue_id=, activates subscription with note, and refreshes status and history", async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams("venue_id=20");

    mockedListAdminSubscriptionPlans.mockResolvedValue([...SAMPLE_PLANS]);
    mockedListAdminVenues.mockResolvedValue([...SAMPLE_VENUES]);
    mockedGetOwnerVenueSubscription
      .mockResolvedValueOnce(INACTIVE_SUB)
      .mockResolvedValueOnce(ACTIVE_SUB);
    mockedListVenueSubscriptionHistory
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([makeHistoryItem()]);
    mockedActivateAdminVenueSubscription.mockResolvedValueOnce({
      id: 501,
      venue_id: 20,
      plan_id: 1,
      plan_name: "طرح پایه",
      starts_at: "2026-11-28T10:00:00Z",
      expires_at: "2026-12-28T10:00:00Z",
      jalali_expires_at: "۱۴۰۵/۱۰/۰۷",
      note: "هدیه شروع همکاری",
      created_at: "2026-11-28T10:00:00Z",
    });

    render(React.createElement(AdminSubscriptionsPage));

    // Pre-selected venue 20 should trigger initial subscription & history load
    await waitFor(() => {
      expect(mockedGetOwnerVenueSubscription).toHaveBeenCalledWith(20);
      expect(mockedListVenueSubscriptionHistory).toHaveBeenCalledWith(20);
    });
    expect(await screen.findByText("رستوران بهار (#20)")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /رستوران بهار/ })).toBeInTheDocument();

    // Select active plan ("طرح پایه")
    await user.click(screen.getByLabelText("انتخاب طرح"));
    expect(screen.queryByRole("option", { name: /طرح آزمایشی رایگان/ })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("option", { name: /طرح پایه/ }));

    // Enter note and submit
    await user.type(screen.getByLabelText("یادداشت (اختیاری)"), "هدیه شروع همکاری");
    await user.click(screen.getByRole("button", { name: "فعال‌سازی اشتراک" }));

    await waitFor(() =>
      expect(mockedActivateAdminVenueSubscription).toHaveBeenCalledWith(20, {
        plan_id: 1,
        note: "هدیه شروع همکاری",
      })
    );

    // Status & history updated in Persian (no raw ADMIN_GRANT)
    expect(await screen.findByText("فعال‌سازی توسط مدیر")).toBeInTheDocument();
    expect(screen.getAllByText("۱۴۰۵/۱۰/۰۷").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("هدیه شروع همکاری")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("ADMIN_GRANT");
  });

  it("rejects blank or whitespace-only price without calling createAdminSubscriptionPlan", async () => {
    const user = userEvent.setup();
    mockedListAdminSubscriptionPlans.mockResolvedValueOnce([...SAMPLE_PLANS]);
    mockedListAdminVenues.mockResolvedValueOnce([...SAMPLE_VENUES]);

    render(React.createElement(AdminSubscriptionsPage));
    expect(await screen.findByText("طرح پایه")).toBeInTheDocument();

    await user.type(screen.getByLabelText("نام طرح"), "طرح بدون قیمت");
    await user.type(screen.getByLabelText("مدت (روز)"), "30");
    // Leave price blank and submit
    await user.click(screen.getByRole("button", { name: "ایجاد طرح" }));

    expect(
      await screen.findByText("قیمت طرح باید عددی صحیح و نامنفی (بر حسب تومان) باشد.")
    ).toBeInTheDocument();
    expect(mockedCreateAdminSubscriptionPlan).not.toHaveBeenCalled();

    // Whitespace-only price is also rejected
    await user.type(screen.getByLabelText("قیمت (تومان)"), "   ");
    await user.click(screen.getByRole("button", { name: "ایجاد طرح" }));

    expect(
      await screen.findByText("قیمت طرح باید عددی صحیح و نامنفی (بر حسب تومان) باشد.")
    ).toBeInTheDocument();
    expect(mockedCreateAdminSubscriptionPlan).not.toHaveBeenCalled();
  });

  it("renders upcoming stacked window as در صف فعال‌سازی and ended window as خاتمه‌یافته", async () => {
    mockSearchParams = new URLSearchParams("venue_id=20");
    const futureStart = new Date(Date.now() + 14 * 86_400_000).toISOString();
    const futureEnd = new Date(Date.now() + 44 * 86_400_000).toISOString();

    mockedListAdminSubscriptionPlans.mockResolvedValueOnce([...SAMPLE_PLANS]);
    mockedListAdminVenues.mockResolvedValueOnce([...SAMPLE_VENUES]);
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce(ACTIVE_SUB);
    mockedListVenueSubscriptionHistory.mockResolvedValueOnce([
      makeHistoryItem({
        id: 502,
        plan_name: "طرح تمدید آینده",
        starts_at: futureStart,
        expires_at: futureEnd,
        is_active_window: false,
      }),
      makeHistoryItem({
        id: 500,
        plan_name: "طرح قدیمی",
        starts_at: "2020-01-01T10:00:00Z",
        expires_at: "2020-02-01T10:00:00Z",
        is_active_window: false,
      }),
    ]);

    render(React.createElement(AdminSubscriptionsPage));

    expect(await screen.findByText("در صف فعال‌سازی")).toBeInTheDocument();
    expect(screen.getByText("خاتمه‌یافته")).toBeInTheDocument();
  });
});
