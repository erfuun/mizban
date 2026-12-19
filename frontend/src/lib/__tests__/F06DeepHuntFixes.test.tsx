// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import BookingCallbackPage from "@/app/bookings/callback/page";
import { getCancelConfirmationSummary } from "@/lib/my-bookings";

let mockSearchParams = new URLSearchParams("");

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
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
  useAuth: () => ({
    user: { id: 1, phone: "09123456789", role: "CUSTOMER" },
    loading: false,
  }),
}));

describe("F-06 frontend deep-hunt fixes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockSearchParams = new URLSearchParams("");
  });

  afterEach(() => {
    cleanup();
  });

  it("item 3: bookings/callback renders red cancelled card with /my-bookings link for CANCELLED", async () => {
    mockSearchParams = new URLSearchParams(
      "venue=firoozeh-cafe&booking_id=42&payment_status=CANCELLED"
    );

    render(React.createElement(BookingCallbackPage));

    expect(await screen.findByText("پرداخت لغو شد.")).toBeInTheDocument();
    const retryLink = screen.getByRole("link", { name: "تلاش دوباره در رزروهای من" });
    expect(retryLink).toHaveAttribute("href", "/my-bookings");
  });

  it("item 15 (m-B9): zero-refund CONFIRMED booking cancel summary states no refund clearly", () => {
    const summary = getCancelConfirmationSummary({
      status: "CONFIRMED",
      is_cancellable: true,
      cancel_refund_toman: 0,
    });
    expect(summary.hasRefund).toBe(false);
    expect(summary.refundText).toContain("هیچ وجهی");
    expect(summary.refundText).not.toContain("امکان‌پذیر نیست");
  });
});
