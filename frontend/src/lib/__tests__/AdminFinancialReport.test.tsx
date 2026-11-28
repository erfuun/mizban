// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import AdminFinancialReportPage from "@/app/admin/financial-report/page";
import { Header } from "@/components/Header";
import { ApiError, getFinancialReport, type FinancialReportOut } from "@/lib/api";
import {
  formatPersianDigits,
  getJalaliPartsFromIsoDate,
  getTehranDateIso,
  JALALI_MONTH_NAMES,
  jalaliToIsoDate,
} from "@/lib/jalali";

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
    getFinancialReport: vi.fn(),
    getUnreadCount: vi.fn().mockResolvedValue({ unread_count: 0 }),
  };
});

const mockedGetFinancialReport = vi.mocked(getFinancialReport);

function makeReport(overrides: Partial<FinancialReportOut> = {}): FinancialReportOut {
  return {
    payments: {
      total_toman: 300_000,
      count: 3,
      counts_by_status: {
        INITIATED: 0,
        PENDING: 0,
        SUCCESS: 2,
        FAILED: 1,
        TIMEOUT: 0,
      },
      rows: [
        {
          id: 1,
          booking_id: 10,
          customer_id: 5,
          provider_name: "sandbox",
          amount_toman: 100_000,
          status: "SUCCESS",
          created_at: "2026-11-28T08:00:00Z",
        },
        {
          id: 2,
          booking_id: 11,
          customer_id: 6,
          provider_name: "wallet",
          amount_toman: 200_000,
          status: "SUCCESS",
          created_at: "2026-11-28T09:00:00Z",
        },
      ],
    },
    wallet: {
      total_credit_toman: 150_000,
      total_debit_toman: 40_000,
      count: 1,
      rows: [
        {
          id: 9,
          user_id: 5,
          type: "CREDIT",
          amount_toman: 150_000,
          balance_after_toman: 150_000,
          reason: "BOOKING_CANCEL_REFUND",
          booking_id: 10,
          created_at: "2026-11-28T08:30:00Z",
        },
      ],
    },
    subscriptions: {
      total_toman: 0,
      count: 0,
      rows: [],
    },
    ...overrides,
  };
}

describe("T-040 frontend: Admin financial report page & Header", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthState = {
      user: { id: 1, phone: "09120000000", role: "ADMIN" },
      loading: false,
      logout: vi.fn(),
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("Header shows پنل مدیریت link only when user.role is ADMIN and hides it for VENUE_OWNER, CUSTOMER, and logged-out users", () => {
    const { rerender } = render(React.createElement(Header));
    const adminLink = screen.getByRole("link", { name: "پنل مدیریت" });
    expect(adminLink).toHaveAttribute("href", "/admin");

    for (const role of ["VENUE_OWNER", "CUSTOMER"]) {
      mockAuthState = { user: { id: 2, phone: "09121111111", role }, loading: false, logout: vi.fn() };
      rerender(React.createElement(Header));
      expect(screen.queryByRole("link", { name: "پنل مدیریت" })).not.toBeInTheDocument();
    }

    mockAuthState = { user: null, loading: false, logout: vi.fn() };
    rerender(React.createElement(Header));
    expect(screen.queryByRole("link", { name: "پنل مدیریت" })).not.toBeInTheDocument();
  });

  it("renders server totals (total_toman, count, counts_by_status), payment rows, wallet section, and empty subscriptions state", async () => {
    mockedGetFinancialReport.mockResolvedValueOnce(makeReport());

    render(React.createElement(AdminFinancialReportPage));

    expect(await screen.findByText("گزارش مالی پلتفرم")).toBeInTheDocument();
    expect(screen.getByText("۳۰۰٬۰۰۰ تومان")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("موفق: 2")).toBeInTheDocument();
    expect(screen.getByText("ناموفق: 1")).toBeInTheDocument();
    expect(screen.getByText("sandbox")).toBeInTheDocument();
    expect(screen.getByText("بازپرداخت لغو رزرو")).toBeInTheDocument();
    expect(
      screen.getByText(/هنوز پرداخت آنلاین اشتراکی ثبت نشده است/)
    ).toBeInTheDocument();
  });

  it("re-fetches on payment_status filter change while displaying server totals rather than summing rows", async () => {
    const user = userEvent.setup();
    mockedGetFinancialReport
      .mockResolvedValueOnce(makeReport())
      .mockResolvedValueOnce(
        makeReport({
          payments: {
            total_toman: 300_000,
            count: 3,
            counts_by_status: {
              INITIATED: 0,
              PENDING: 0,
              SUCCESS: 2,
              FAILED: 1,
              TIMEOUT: 0,
            },
            rows: [
              {
                id: 3,
                booking_id: 12,
                customer_id: 7,
                provider_name: "sandbox",
                amount_toman: 50_000,
                status: "FAILED",
                created_at: "2026-11-28T10:00:00Z",
              },
            ],
          },
        })
      );

    render(React.createElement(AdminFinancialReportPage));
    await screen.findByText("گزارش مالی پلتفرم");

    await user.click(screen.getByLabelText("وضعیت پرداخت"));
    await user.click(await screen.findByRole("option", { name: "ناموفق" }));

    await waitFor(() =>
      expect(mockedGetFinancialReport).toHaveBeenLastCalledWith({
        payment_status: "FAILED",
        limit: 50,
        offset: 0,
      })
    );
    expect(await screen.findByText("#12")).toBeInTheDocument();
    expect(screen.getByText("۳۰۰٬۰۰۰ تومان")).toBeInTheDocument();
    expect(screen.queryByText("۵۰٬۰۰۰ تومان")).toBeInTheDocument();
  });

  it("sends from_date and to_date as picked from Jalali datepicker and omits unset date bounds", async () => {
    const user = userEvent.setup();
    mockedGetFinancialReport.mockResolvedValue(makeReport());

    const todayIso = getTehranDateIso(0);
    const todayParts = getJalaliPartsFromIsoDate(todayIso);
    const firstDayIso = jalaliToIsoDate(todayParts.jy, todayParts.jm, 1);
    const firstDayAria = `${formatPersianDigits(1)} ${JALALI_MONTH_NAMES[todayParts.jm - 1]} ${formatPersianDigits(todayParts.jy)}`;

    render(React.createElement(AdminFinancialReportPage));
    await screen.findByText("گزارش مالی پلتفرم");

    expect(mockedGetFinancialReport).toHaveBeenCalledWith({
      limit: 50,
      offset: 0,
    });

    await user.click(screen.getByLabelText("از تاریخ"));
    await user.click(await screen.findByRole("button", { name: firstDayAria }));
    await waitFor(() =>
      expect(mockedGetFinancialReport).toHaveBeenLastCalledWith({
        from_date: firstDayIso,
        limit: 50,
        offset: 0,
      })
    );

    await user.click(screen.getByLabelText("تا تاریخ"));
    await user.click(await screen.findByRole("button", { name: "امروز" }));
    await waitFor(() =>
      expect(mockedGetFinancialReport).toHaveBeenLastCalledWith({
        from_date: firstDayIso,
        to_date: todayIso,
        limit: 50,
        offset: 0,
      })
    );
  });

  it("shows Persian admin-only message on 403 without raw error_code", async () => {
    mockAuthState = {
      user: { id: 2, phone: "09121111111", role: "VENUE_OWNER" },
      loading: false,
      logout: vi.fn(),
    };
    mockedGetFinancialReport.mockRejectedValueOnce(
      new ApiError(403, "FORBIDDEN", "Forbidden", {})
    );

    render(React.createElement(AdminFinancialReportPage));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("FORBIDDEN");
    expect(alert.textContent).toContain("فقط مدیران کل پلتفرم");
  });

  it("renders report.subscriptions.rows table columns and appends rows on نمایش ردیف‌های بیشتر", async () => {
    const user = userEvent.setup();
    const firstPageSubRows = Array.from({ length: 50 }, (_, idx) => ({
      id: 300 + idx,
      venue_id: 610 + idx,
      plan_id: 1,
      plan_name: idx === 0 ? "طرح طلایی" : `طرح ${idx}`,
      owner_id: 740 + idx,
      provider_name: idx === 0 ? "sandbox" : "direct",
      amount_toman: idx === 0 ? 250_000 : 100_000,
      status: "SUCCESS",
      venue_subscription_id: 700 + idx,
      created_at: "2026-11-28T08:00:00Z",
    }));
    const secondPageSubRows = [
      {
        id: 399,
        venue_id: 699,
        plan_id: 2,
        plan_name: "طرح نقره‌ای صفحه دوم",
        owner_id: 888,
        provider_name: "sandbox",
        amount_toman: 120_000,
        status: "FAILED",
        venue_subscription_id: null,
        created_at: "2026-11-27T08:00:00Z",
      },
    ];

    mockedGetFinancialReport
      .mockResolvedValueOnce(
        makeReport({
          subscriptions: {
            total_toman: 5_150_000,
            count: 51,
            rows: firstPageSubRows,
          },
        })
      )
      .mockResolvedValueOnce(
        makeReport({
          payments: {
            total_toman: 300_000,
            count: 3,
            counts_by_status: {
              INITIATED: 0,
              PENDING: 0,
              SUCCESS: 2,
              FAILED: 1,
              TIMEOUT: 0,
            },
            rows: [],
          },
          wallet: {
            total_credit_toman: 150_000,
            total_debit_toman: 40_000,
            count: 1,
            rows: [],
          },
          subscriptions: {
            total_toman: 5_150_000,
            count: 51,
            rows: secondPageSubRows,
          },
        })
      );

    render(React.createElement(AdminFinancialReportPage));

    expect(await screen.findByText("طرح طلایی")).toBeInTheDocument();
    expect(screen.getByText("شناسه اشتراک")).toBeInTheDocument();
    expect(screen.getByText("300")).toBeInTheDocument();
    expect(screen.getByText("#610")).toBeInTheDocument();
    expect(screen.getByText("740")).toBeInTheDocument();
    expect(screen.getByText("#700")).toBeInTheDocument();
    expect(screen.getByText("۲۵۰٬۰۰۰ تومان")).toBeInTheDocument();
    expect(screen.getByText("۵٬۱۵۰٬۰۰۰ تومان")).toBeInTheDocument();
    // Persian status label (never raw SUCCESS)
    expect(screen.getAllByText("موفق").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toContain("SUCCESS");
    // Jalali timestamp formatted for 2026-11-28T08:00:00Z in Asia/Tehran
    expect(screen.getAllByText(/۱۴۰۵\/۰۹\/۰۷/).length).toBeGreaterThan(0);

    const showMoreBtn = screen.getByRole("button", { name: "نمایش ردیف‌های بیشتر" });
    await user.click(showMoreBtn);

    await waitFor(() =>
      expect(mockedGetFinancialReport).toHaveBeenLastCalledWith({
        limit: 50,
        offset: 50,
      })
    );
    expect(await screen.findByText("طرح نقره‌ای صفحه دوم")).toBeInTheDocument();
    expect(screen.getByText("#699")).toBeInTheDocument();
    expect(screen.getByText("۱۲۰٬۰۰۰ تومان")).toBeInTheDocument();
    expect(screen.getByText("ناموفق")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    // Row from first page is still present (appended, not replaced)
    expect(screen.getByText("طرح طلایی")).toBeInTheDocument();
  });
});
