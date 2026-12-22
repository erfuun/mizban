// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import AdminDashboardPage from "@/app/admin/page";
import AdminVenuesPage from "@/app/admin/venues/page";
import { Header } from "@/components/Header";
import {
  ApiError,
  approveAdminVenue,
  getFinancialReport,
  listAdminReviews,
  listAdminVenues,
  rejectAdminVenue,
  type VenueAdminItemOut,
} from "@/lib/api";

const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
};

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
    listAdminVenues: vi.fn(),
    listAdminReviews: vi.fn(),
    getFinancialReport: vi.fn(),
    approveAdminVenue: vi.fn(),
    rejectAdminVenue: vi.fn(),
  };
});

const mockedListAdminVenues = vi.mocked(listAdminVenues);
const mockedListAdminReviews = vi.mocked(listAdminReviews);
const mockedGetFinancialReport = vi.mocked(getFinancialReport);
const mockedApproveAdminVenue = vi.mocked(approveAdminVenue);
const mockedRejectAdminVenue = vi.mocked(rejectAdminVenue);

const SAMPLE_VENUES: VenueAdminItemOut[] = [
  {
    id: 1,
    name: "کافه پاییز",
    slug: "cafe-paeez",
    is_approved: false,
    review_status: "PENDING_REVIEW",
  },
  {
    id: 2,
    name: "رستوران بهار",
    slug: "rest-bahar",
    is_approved: true,
    review_status: "APPROVED",
  },
];

describe("Admin hub & /admin/venues page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuthState = {
      user: { id: 1, phone: "09120000000", role: "ADMIN" },
      loading: false,
      logout: vi.fn(),
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("renders Header admin links and live KPI stats on AdminDashboardPage", async () => {
    mockedListAdminVenues.mockResolvedValue(SAMPLE_VENUES);
    mockedListAdminReviews.mockResolvedValue([]);
    mockedGetFinancialReport.mockResolvedValue({
      payments: { total_toman: 250_000, count: 1, counts_by_status: {}, rows: [] },
      wallet: { total_credit_toman: 0, total_debit_toman: 0, count: 0, rows: [] },
      subscriptions: { total_toman: 0, count: 0, rows: [] },
    });

    render(React.createElement(Header));
    expect(screen.getByRole("link", { name: "پنل مدیریت" })).toHaveAttribute("href", "/admin");
    expect(screen.queryByRole("link", { name: "مدیریت کافه‌ها" })).not.toBeInTheDocument();

    cleanup();
    render(React.createElement(AdminDashboardPage));
    expect(await screen.findByText("صف بررسی فوری کافه‌ها")).toBeInTheDocument();
    expect(screen.getByText("1 مجموعه")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "ناوبری پنل مدیریت" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ورود به صف بررسی کافه‌ها" })).toHaveAttribute(
      "href",
      "/admin/venues"
    );
    expect(screen.getAllByRole("link", { name: "مدیریت نظرها" })[0]).toHaveAttribute(
      "href",
      "/admin/reviews"
    );
    expect(screen.getByRole("link", { name: "مشاهده گزارش مالی" })).toHaveAttribute(
      "href",
      "/admin/financial-report"
    );
  });

  it("filters venues by review status and supports approve and reject with reason", async () => {
    const user = userEvent.setup();
    mockedListAdminVenues.mockResolvedValue(SAMPLE_VENUES);
    mockedApproveAdminVenue.mockResolvedValue({
      id: 1,
      slug: "cafe-paeez",
      is_approved: true,
      review_status: "APPROVED",
      rejection_reason: "",
      message: "Venue approved successfully.",
    });
    mockedRejectAdminVenue.mockResolvedValue({
      id: 2,
      slug: "rest-bahar",
      is_approved: false,
      review_status: "REJECTED",
      rejection_reason: "نیاز به اصلاح تصویر",
      message: "Venue unapproved/rejected.",
    });

    render(React.createElement(AdminVenuesPage));
    expect(await screen.findByText("کافه پاییز")).toBeInTheDocument();
    expect(screen.getByText("رستوران بهار")).toBeInTheDocument();

    // Filter to PENDING_REVIEW via custom Select
    await user.click(screen.getByLabelText("فیلتر وضعیت بررسی"));
    await user.click(await screen.findByRole("option", { name: "در انتظار بررسی" }));

    expect(screen.getByText("کافه پاییز")).toBeInTheDocument();
    expect(screen.queryByText("رستوران بهار")).not.toBeInTheDocument();

    // Approve کافه پاییز
    await user.click(screen.getByRole("button", { name: "تایید" }));
    await waitFor(() => expect(mockedApproveAdminVenue).toHaveBeenCalledWith(1));
    expect(await screen.findByText(/کافه «کافه پاییز»|مجموعه «کافه پاییز» با موفقیت تایید شد/)).toBeInTheDocument();

    // Switch back to all and reject رستوران بهار
    await user.click(screen.getByLabelText("فیلتر وضعیت بررسی"));
    await user.click(await screen.findByRole("option", { name: "همه وضعیت‌ها" }));

    const rejectButtons = await screen.findAllByRole("button", { name: "رد با دلیل" });
    await user.click(rejectButtons[1]!);

    // Blank reason rejected client-side
    await user.click(screen.getByRole("button", { name: "ثبت رد مجموعه" }));
    expect(mockedRejectAdminVenue).not.toHaveBeenCalled();
    expect(screen.getByText("دلیل رد مجموعه نمی‌تواند خالی باشد.")).toBeInTheDocument();

    await user.type(screen.getByLabelText("دلیل رد رستوران بهار"), "نیاز به اصلاح تصویر");
    await user.click(screen.getByRole("button", { name: "ثبت رد مجموعه" }));
    await waitFor(() => expect(mockedRejectAdminVenue).toHaveBeenCalledWith(2, "نیاز به اصلاح تصویر"));
  });

  it("shows forbidden message on 403 error", async () => {
    mockedListAdminVenues.mockRejectedValueOnce(new ApiError(403, "FORBIDDEN", "Forbidden"));
    render(React.createElement(AdminVenuesPage));
    expect(
      await screen.findByText("فقط مدیران پلتفرم به مدیریت مجموعه‌ها دسترسی دارند.")
    ).toBeInTheDocument();
  });

  it("blocks non-admin users before fetching or displaying the venues list", async () => {
    mockAuthState = {
      user: { id: 2, phone: "09121111111", role: "CUSTOMER" },
      loading: false,
      logout: vi.fn(),
    };
    render(React.createElement(AdminVenuesPage));
    expect(
      await screen.findByText("فقط مدیران پلتفرم به مدیریت مجموعه‌ها دسترسی دارند.")
    ).toBeInTheDocument();
    expect(mockedListAdminVenues).not.toHaveBeenCalled();
    expect(screen.queryByText("کافه پاییز")).not.toBeInTheDocument();
  });
});
