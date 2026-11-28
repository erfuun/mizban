// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import AdminVenueReviewDetailPage from "@/app/admin/venues/[id]/page";
import LoginPage from "@/app/login/page";
import MyBookingsPage from "@/app/my-bookings/page";
import { Header } from "@/components/Header";
import { VenueDirectoryClient } from "@/components/VenueDirectoryClient";
import {
  approveAdminVenue,
  getOwnerPanoramaPreview,
  getOwnerVenue,
  getOwnerVenueSubscription,
  listOwnerVenueSpaces,
  otpRequest,
  rejectAdminVenue,
} from "@/lib/api";

const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
};

let mockSearchParams = new URLSearchParams("");
const mockLogin = vi.fn();
let mockAuthState = {
  user: { id: 1, phone: "09120000000", role: "ADMIN" },
  loading: false,
  login: mockLogin,
  logout: vi.fn(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  useParams: () => ({ id: "12" }),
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
    otpRequest: vi.fn(),
    getOwnerVenue: vi.fn(),
    getOwnerVenueSubscription: vi.fn(),
    listOwnerVenueSpaces: vi.fn(),
    getOwnerPanoramaPreview: vi.fn(),
    approveAdminVenue: vi.fn(),
    rejectAdminVenue: vi.fn(),
  };
});

describe("Navigation & User/Admin Flow UX", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockSearchParams = new URLSearchParams("");
    mockAuthState = {
      user: { id: 1, phone: "09120000000", role: "ADMIN" },
      loading: false,
      login: mockLogin,
      logout: vi.fn(),
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("filters public venues by search query and venue type on Home directory", async () => {
    const user = userEvent.setup();
    render(
      React.createElement(VenueDirectoryClient, {
        venues: [
          {
            id: 1,
            name: "کافه لمیز",
            slug: "lamiz",
            city: "تهران",
            venue_type: "CAFE",
            address: "ولیعصر",
            description: "قهوه تخصصی",
          },
          {
            id: 2,
            name: "رستوران البرز",
            slug: "alborz",
            city: "شیراز",
            venue_type: "RESTAURANT",
            address: "چمران",
            description: "غذاهای ایرانی",
          },
        ],
      })
    );

    expect(screen.getByText("کافه لمیز")).toBeInTheDocument();
    expect(screen.getByText("رستوران البرز")).toBeInTheDocument();

    await user.click(screen.getByLabelText("فیلتر نوع"));
    await user.click(await screen.findByRole("option", { name: "رستوران" }));
    expect(screen.queryByText("کافه لمیز")).not.toBeInTheDocument();
    expect(screen.getByText("رستوران البرز")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "پاک کردن فیلترها" }));
    await user.type(screen.getByLabelText("جستجوی کافه یا رستوران"), "لمیز");
    expect(screen.getByText("کافه لمیز")).toBeInTheDocument();
    expect(screen.queryByText("رستوران البرز")).not.toBeInTheDocument();
  });

  it("redirects ADMIN to /admin after login when no next parameter is provided", async () => {
    const user = userEvent.setup();
    vi.mocked(otpRequest).mockResolvedValueOnce({ sent: true, expires_in_seconds: 120 });
    mockLogin.mockResolvedValueOnce({ id: 9, phone: "09129990000", role: "ADMIN" });

    render(React.createElement(LoginPage));

    await user.type(screen.getByLabelText("شماره موبایل"), "09129990000");
    await user.click(screen.getByRole("button", { name: "دریافت کد تایید" }));
    await user.type(await screen.findByLabelText("کد تایید ۵ رقمی"), "12345");
    await user.click(screen.getByRole("button", { name: "ورود" }));

    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/admin"));
  });

  it("inspects venue details, spaces, and approves or rejects in /admin/venues/[id]", async () => {
    const user = userEvent.setup();
    vi.mocked(getOwnerVenue).mockResolvedValue({
      id: 12,
      name: "کافه نمونه",
      slug: "sample-cafe",
      city: "تهران",
      venue_type: "CAFE",
      address: "بلوار کشاورز",
      description: "توضیح تست",
      operating_hours: [],
      design_addons: [],
      is_approved: false,
      review_status: "PENDING_REVIEW",
      rejection_reason: "",
      submitted_for_review_at: null,
      subscription_status: "INACTIVE",
      is_publicly_visible: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(getOwnerVenueSubscription).mockResolvedValue({
      is_active: false,
      plan_name: null,
      starts_at: null,
      expires_at: null,
      jalali_expires_at: null,
      days_remaining: 0,
      has_ever_subscribed: false,
    });
    vi.mocked(listOwnerVenueSpaces).mockResolvedValue([
      {
        id: 100,
        venue_id: 12,
        name: "تراس",
        description: "",
        display_order: 0,
        is_active: true,
        active_panorama_id: null,
        panorama_status: "READY",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ]);
    vi.mocked(getOwnerPanoramaPreview).mockResolvedValue({
      space_id: 100,
      space_name: "تراس",
      venue_id: 12,
      venue_name: "کافه نمونه",
      panorama_image_id: null,
      status: "READY",
      image_url: null,
      thumbnail_url: null,
      width: null,
      height: null,
      pins: [],
    });
    vi.mocked(rejectAdminVenue).mockResolvedValue({
      id: 12,
      slug: "sample-cafe",
      is_approved: false,
      review_status: "REJECTED",
      rejection_reason: "تصویر واضح نیست",
      message: "rejected",
    });
    vi.mocked(approveAdminVenue).mockResolvedValue({
      id: 12,
      slug: "sample-cafe",
      is_approved: true,
      review_status: "APPROVED",
      rejection_reason: "",
      message: "approved",
    });

    render(React.createElement(AdminVenueReviewDetailPage));
    expect(
      await screen.findByRole("heading", { name: /بررسی مجموعه:\s*کافه نمونه/ })
    ).toBeInTheDocument();
    expect(screen.getByText(/بلوار کشاورز/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "رد با دلیل" }));
    await user.type(screen.getByLabelText("دلیل رد مجموعه «کافه نمونه»"), "تصویر واضح نیست");
    await user.click(screen.getByRole("button", { name: "ثبت رد مجموعه" }));
    await waitFor(() => expect(rejectAdminVenue).toHaveBeenCalledWith(12, "تصویر واضح نیست"));

    await user.click(screen.getByRole("button", { name: "تایید و انتشار مجموعه" }));
    await waitFor(() => expect(approveAdminVenue).toHaveBeenCalledWith(12));
  });

  it("Header shows رزروهای من only for CUSTOMER and hides it for ADMIN, VENUE_OWNER, and guests", () => {
    mockAuthState = {
      user: { id: 1, phone: "09120000000", role: "ADMIN" },
      loading: false,
      login: mockLogin,
      logout: vi.fn(),
    };
    const { rerender } = render(React.createElement(Header));
    expect(screen.queryByRole("link", { name: "رزروهای من" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "پنل مدیریت" })).toHaveAttribute("href", "/admin");

    mockAuthState = {
      user: { id: 2, phone: "09120000001", role: "VENUE_OWNER" },
      loading: false,
      login: mockLogin,
      logout: vi.fn(),
    };
    rerender(React.createElement(Header));
    expect(screen.queryByRole("link", { name: "رزروهای من" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "پنل کافه‌دار" })).toHaveAttribute("href", "/owner");

    mockAuthState = {
      user: { id: 3, phone: "09120000002", role: "CUSTOMER" },
      loading: false,
      login: mockLogin,
      logout: vi.fn(),
    };
    rerender(React.createElement(Header));
    expect(screen.getByRole("link", { name: "رزروهای من" })).toHaveAttribute("href", "/my-bookings");

    mockAuthState = {
      user: null as unknown as typeof mockAuthState.user,
      loading: false,
      login: mockLogin,
      logout: vi.fn(),
    };
    rerender(React.createElement(Header));
    expect(screen.queryByRole("link", { name: "رزروهای من" })).not.toBeInTheDocument();
  });

  it("redirects ADMIN to /admin and VENUE_OWNER to /owner on /my-bookings without showing customer-only error", async () => {
    mockAuthState = {
      user: { id: 1, phone: "09120000000", role: "ADMIN" },
      loading: false,
      login: mockLogin,
      logout: vi.fn(),
    };
    const { rerender } = render(React.createElement(MyBookingsPage));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/admin"));
    expect(screen.queryByText("دسترسی مشتری")).not.toBeInTheDocument();

    mockAuthState = {
      user: { id: 2, phone: "09120000001", role: "VENUE_OWNER" },
      loading: false,
      login: mockLogin,
      logout: vi.fn(),
    };
    rerender(React.createElement(MyBookingsPage));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/owner"));
    expect(screen.queryByText("دسترسی مشتری")).not.toBeInTheDocument();
  });
});
