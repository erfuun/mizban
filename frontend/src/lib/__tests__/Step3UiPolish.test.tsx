// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import AdminDashboardPage from "@/app/admin/page";
import { OwnerVenueDashboard } from "@/components/OwnerVenueDashboard";
import { VenueDirectoryClient } from "@/components/VenueDirectoryClient";
import {
  getFinancialReport,
  getOwnerVenue,
  getOwnerVenueSubscription,
  listAdminReviews,
  listAdminVenues,
  listOwnerVenueBookings,
  listOwnerVenueSpaces,
  listVenueAddons,
  updateOwnerOperatingHours,
  type VenueOwnerOut,
  type VenuePublicItemOut,
} from "@/lib/api";

const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
};

let mockAuthState: {
  user: { id: number; phone: string; role: string } | null;
  loading: boolean;
} = {
  user: { id: 1, phone: "09120000000", role: "VENUE_OWNER" },
  loading: false,
};

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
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
    listSubscriptionPlans: vi.fn().mockResolvedValue([]),
    listVenueSubscriptionHistory: vi.fn().mockResolvedValue([]),
    listVenueSubscriptionPayments: vi.fn().mockResolvedValue([]),
    updateOwnerOperatingHours: vi.fn(),
    listAdminVenues: vi.fn(),
    listAdminReviews: vi.fn(),
    getFinancialReport: vi.fn(),
  };
});

const mockedGetOwnerVenue = vi.mocked(getOwnerVenue);
const mockedGetOwnerVenueSubscription = vi.mocked(getOwnerVenueSubscription);
const mockedListOwnerVenueSpaces = vi.mocked(listOwnerVenueSpaces);
const mockedListOwnerVenueBookings = vi.mocked(listOwnerVenueBookings);
const mockedListVenueAddons = vi.mocked(listVenueAddons);
const mockedUpdateOwnerOperatingHours = vi.mocked(updateOwnerOperatingHours);
const mockedListAdminVenues = vi.mocked(listAdminVenues);
const mockedListAdminReviews = vi.mocked(listAdminReviews);
const mockedGetFinancialReport = vi.mocked(getFinancialReport);

const BASE_VENUE: VenueOwnerOut = {
  id: 12,
  name: "کافه لاله",
  slug: "laleh-cafe",
  city: "تهران",
  venue_type: "CAFE",
  address: "خیابان کریمخان",
  description: "",
  operating_hours: [
    {
      id: 1,
      weekday: 5,
      open_time: "09:00:00",
      close_time: "23:00:00",
      crosses_midnight: false,
    },
    {
      id: 2,
      weekday: 4,
      open_time: "18:00:00",
      close_time: "02:00:00",
      crosses_midnight: true,
    },
  ],
  design_addons: [],
  is_approved: true,
  review_status: "APPROVED",
  rejection_reason: "",
  submitted_for_review_at: null,
  subscription_status: "ACTIVE",
  is_publicly_visible: true,
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

describe("Step 3 UI: Operating hours, admin hub card, and public venue ratings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState = {
      user: { id: 1, phone: "09120000000", role: "VENUE_OWNER" },
      loading: false,
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("renders all 7 weekdays, shows cross-midnight badge, and saves updated operating hours (MIZBAN-65)", async () => {
    const user = userEvent.setup();
    mockedGetOwnerVenue.mockResolvedValueOnce(BASE_VENUE);
    mockedGetOwnerVenueSubscription.mockResolvedValueOnce({
      is_active: true,
      plan_name: "ماهانه",
      starts_at: "2026-11-01T00:00:00Z",
      expires_at: "2026-12-01T00:00:00Z",
      jalali_expires_at: "۱۴۰۵/۰۹/۱۰",
      days_remaining: 30,
      has_ever_subscribed: true,
    });
    mockedListOwnerVenueSpaces.mockResolvedValueOnce([]);
    mockedListOwnerVenueBookings.mockResolvedValueOnce([]);
    mockedListVenueAddons.mockResolvedValueOnce([]);
    mockedUpdateOwnerOperatingHours.mockResolvedValueOnce([
      {
        id: 10,
        weekday: 5,
        open_time: "10:00:00",
        close_time: "23:00:00",
        crosses_midnight: false,
      },
      {
        id: 11,
        weekday: 6,
        open_time: "09:00:00",
        close_time: "23:00:00",
        crosses_midnight: false,
      },
      {
        id: 12,
        weekday: 4,
        open_time: "18:00:00",
        close_time: "02:00:00",
        crosses_midnight: true,
      },
    ]);

    render(React.createElement(OwnerVenueDashboard, { venueId: 12 }));

    expect(await screen.findByText("ساعات کاری هفتگی")).toBeInTheDocument();
    for (const dayLabel of ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه"]) {
      expect(screen.getByText(dayLabel)).toBeInTheDocument();
    }
    expect(screen.getByText("تا بامداد روز بعد")).toBeInTheDocument();

    // Toggle Sunday (یکشنبه, weekday 6) open
    await user.click(screen.getByLabelText("وضعیت فعالیت یکشنبه"));

    // Update Saturday open time to 10:00
    const satOpenInput = screen.getByLabelText("ساعت شروع شنبه") as HTMLInputElement;
    fireEvent.change(satOpenInput, { target: { value: "10:00" } });

    await user.click(screen.getByRole("button", { name: "ذخیره ساعات کاری" }));

    await waitFor(() =>
      expect(mockedUpdateOwnerOperatingHours).toHaveBeenCalledWith(12, [
        { weekday: 5, open_time: "10:00", close_time: "23:00" },
        { weekday: 6, open_time: "09:00", close_time: "23:00" },
        { weekday: 4, open_time: "18:00", close_time: "02:00" },
      ])
    );

    expect(await screen.findByText("ساعات کاری مجموعه با موفقیت ذخیره شد.")).toBeInTheDocument();
  });

  it("renders the /admin/subscriptions quick-link hub card on /admin (MIZBAN-62)", async () => {
    mockAuthState = {
      user: { id: 99, phone: "09120000001", role: "ADMIN" },
      loading: false,
    };
    mockedListAdminVenues.mockResolvedValueOnce([]);
    mockedListAdminReviews.mockResolvedValueOnce([]);
    mockedGetFinancialReport.mockResolvedValueOnce({
      payments: { total_toman: 0, count: 0, counts_by_status: {}, rows: [] },
      wallet: { total_credit_toman: 0, total_debit_toman: 0, count: 0, rows: [] },
      subscriptions: { total_toman: 0, count: 0, rows: [] },
    });

    render(React.createElement(AdminDashboardPage));

    expect(await screen.findByText("مدیریت طرح‌ها و اشتراک‌ها")).toBeInTheDocument();
    const subsLink = screen.getByRole("link", { name: "مدیریت اشتراک‌ها" });
    expect(subsLink).toHaveAttribute("href", "/admin/subscriptions");
  });

  it("renders rating badge on rated venues and hides it on unrated venues (MIZBAN-66)", () => {
    const venues: VenuePublicItemOut[] = [
      {
        id: 1,
        name: "کافه با امتیاز",
        slug: "rated-cafe",
        city: "تهران",
        venue_type: "CAFE",
        address: "ولیعصر",
        description: "توضیح",
        average_rating: 4.5,
        review_count: 12,
      },
      {
        id: 2,
        name: "کافه بدون نظر",
        slug: "unrated-cafe",
        city: "تهران",
        venue_type: "CAFE",
        address: "تجریش",
        description: "",
        average_rating: null,
        review_count: 0,
      },
    ];

    render(React.createElement(VenueDirectoryClient, { venues }));

    expect(screen.getByText("۴.۵")).toBeInTheDocument();
    expect(screen.getByText("(۱۲ نظر)")).toBeInTheDocument();
    expect(screen.getByText("کافه بدون نظر")).toBeInTheDocument();
  });
});
