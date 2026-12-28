// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

import WalletPage from "@/app/wallet/page";
import { Header } from "@/components/Header";
import { ApiError, getMyWallet } from "@/lib/api";

const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
};

let mockAuthState: {
  user: { id: number; phone: string; role: string; first_name?: string } | null;
  loading: boolean;
} = {
  user: { id: 1, phone: "09123456789", role: "CUSTOMER", first_name: "سارا" },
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
    getMyWallet: vi.fn(),
  };
});

const mockedGetMyWallet = vi.mocked(getMyWallet);

describe("WalletPage (/wallet)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuthState = {
      user: { id: 1, phone: "09123456789", role: "CUSTOMER", first_name: "سارا" },
      loading: false,
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("renders wallet balance, non-withdrawable notice, and ledger entries with distinct colors", async () => {
    mockedGetMyWallet.mockResolvedValueOnce({
      balance_toman: 120_000,
      entries: [
        {
          id: 1,
          direction: "credit",
          amount_toman: 200_000,
          reason: "بازگشت وجه لغو رزرو #12",
          jalali_date: "1405/09/10",
          created_at: "2026-12-01T10:00:00Z",
        },
        {
          id: 2,
          direction: "debit",
          amount_toman: 80_000,
          reason: "پرداخت رزرو #15",
          jalali_date: "1405/09/11",
          created_at: "2026-12-02T12:00:00Z",
        },
      ],
    });

    render(React.createElement(WalletPage));

    expect(await screen.findByText("۱۲۰٬۰۰۰ تومان")).toBeInTheDocument();
    expect(screen.getByText(/غیرقابل برداشت است/)).toBeInTheDocument();
    expect(screen.getByText("بازگشت وجه لغو رزرو #12")).toBeInTheDocument();
    expect(screen.getByText("پرداخت رزرو #15")).toBeInTheDocument();

    const creditAmount = screen.getByText("+۲۰۰٬۰۰۰ تومان");
    const debitAmount = screen.getByText("-۸۰٬۰۰۰ تومان");
    expect(creditAmount.className).toContain("emerald");
    expect(debitAmount.className).toContain("red");
  });

  it("renders clear Persian empty state when wallet has no transactions", async () => {
    mockedGetMyWallet.mockResolvedValueOnce({
      balance_toman: 0,
      entries: [],
    });

    render(React.createElement(WalletPage));

    expect(
      await screen.findByText("هنوز هیچ تراکنشی در کیف پول شما ثبت نشده است.")
    ).toBeInTheDocument();
    expect(screen.getByText("۰ تومان")).toBeInTheDocument();
  });

  it("redirects unauthenticated user to /login without fetching wallet", async () => {
    mockAuthState = { user: null, loading: false };

    render(React.createElement(WalletPage));

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        `/login?next=${encodeURIComponent("/wallet")}`
      )
    );
    expect(mockedGetMyWallet).not.toHaveBeenCalled();
  });

  it("shows customer-only message without fetching wallet for ADMIN or VENUE_OWNER", async () => {
    mockAuthState = {
      user: { id: 2, phone: "09387995150", role: "ADMIN", first_name: "مدیر" },
      loading: false,
    };

    render(React.createElement(WalletPage));

    expect(
      await screen.findByText("کیف پول فقط برای حساب‌های مشتری در دسترس است.")
    ).toBeInTheDocument();
    expect(mockedGetMyWallet).not.toHaveBeenCalled();
  });

  it("shows customer-only message when wallet API returns 403", async () => {
    mockedGetMyWallet.mockRejectedValueOnce(new ApiError(403, "Forbidden", "FORBIDDEN"));

    render(React.createElement(WalletPage));

    expect(
      await screen.findByText("کیف پول فقط برای حساب‌های مشتری در دسترس است.")
    ).toBeInTheDocument();
  });
});

describe("Header wallet link visibility", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows wallet link for CUSTOMER and hides it for ADMIN and VENUE_OWNER", () => {
    mockAuthState = {
      user: { id: 1, phone: "09123456789", role: "CUSTOMER" },
      loading: false,
    };
    const { rerender } = render(React.createElement(Header));
    expect(screen.getAllByRole("link", { name: "کیف پول" }).length).toBeGreaterThan(0);

    mockAuthState = {
      user: { id: 2, phone: "09387995150", role: "ADMIN" },
      loading: false,
    };
    rerender(React.createElement(Header));
    expect(screen.queryByRole("link", { name: "کیف پول" })).not.toBeInTheDocument();

    mockAuthState = {
      user: { id: 3, phone: "09993351054", role: "VENUE_OWNER" },
      loading: false,
    };
    rerender(React.createElement(Header));
    expect(screen.queryByRole("link", { name: "کیف پول" })).not.toBeInTheDocument();
  });
});
