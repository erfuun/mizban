// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockRouter = {
  push: mockPush,
  replace: mockReplace,
};
const mockRefresh = vi.fn();
let mockAuthUser: { id: number; phone: string; role: string } | null = {
  id: 1,
  phone: "09120000001",
  role: "CUSTOMER",
};
let mockSearchParams = new URLSearchParams();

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
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...rest }, children),
}));

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => React.createElement("img", props),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: mockAuthUser,
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refresh: mockRefresh,
  }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listVenueSlots: vi.fn(),
    initiateBooking: vi.fn(),
    getMyWallet: vi.fn(),
    getBookingReceipt: vi.fn(),
    createOwnerVenue: vi.fn(),
    getOwnerVenue: vi.fn(),
    getOwnerVenueSubscription: vi.fn(),
    listOwnerVenueSpaces: vi.fn(),
    listOwnerVenueBookings: vi.fn(),
    listVenueAddons: vi.fn(),
    listSubscriptionPlans: vi.fn(),
    listVenueSubscriptionHistory: vi.fn(),
    listVenueSubscriptionPayments: vi.fn(),
    uploadVenueAddonImage: vi.fn(),
    listUnreadNotificationsCount: vi.fn().mockResolvedValue({ unread_count: 0 }),
  };
});

import BookingCallbackPage from "@/app/bookings/callback/page";
import NewOwnerVenuePage from "@/app/owner/venues/new/page";
import { BookingFlow } from "@/components/BookingFlow";
import { Header } from "@/components/Header";
import { OwnerVenueDashboard } from "@/components/OwnerVenueDashboard";
import {
  createOwnerVenue,
  getBookingReceipt,
  getMyWallet,
  getOwnerVenue,
  getOwnerVenueSubscription,
  initiateBooking,
  listOwnerVenueBookings,
  listOwnerVenueSpaces,
  listSubscriptionPlans,
  listVenueAddons,
  listVenueSlots,
  listVenueSubscriptionHistory,
  listVenueSubscriptionPayments,
  uploadVenueAddonImage,
} from "@/lib/api";
import { bookingReducer, computeBookingSummary, INITIAL_BOOKING_STATE } from "@/lib/booking";

describe("Batch B Compliance (FR-12, FR-32, AMB-09, BR-13)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
    mockAuthUser = { id: 1, phone: "09120000001", role: "CUSTOMER" };
  });

  afterEach(() => {
    cleanup();
  });

  it("computes booking summary and reducer quantities accurately (FR-12)", () => {
    let state = bookingReducer(INITIAL_BOOKING_STATE, { type: "START" });
    state = bookingReducer(state, { type: "SELECT_TABLE", tablePinId: 7 });
    state = bookingReducer(state, {
      type: "SELECT_SLOT",
      slotDate: "2026-06-10",
      slotStartIso: "2026-06-10T10:00:00Z",
      slotEndIso: "2026-06-10T11:30:00Z",
    });
    state = bookingReducer(state, { type: "TOGGLE_ADDON", addonId: 10 });
    expect(state.addonIds).toEqual([10]);
    expect(state.addonQuantities).toEqual({ 10: 1 });

    state = bookingReducer(state, { type: "SET_ADDON_QUANTITY", addonId: 10, quantity: 3 });
    expect(state.addonQuantities[10]).toBe(3);

    // Upper clamp at 20
    state = bookingReducer(state, { type: "SET_ADDON_QUANTITY", addonId: 10, quantity: 99 });
    expect(state.addonQuantities[10]).toBe(20);

    const summary = computeBookingSummary(100_000, [
      { fee: 50_000, quantity: 3 },
      { fee: 20_000, quantity: 2 },
    ]);
    expect(summary.onlineTotalToman).toBe(100_000);
    expect(summary.inPersonTotalToman).toBe(190_000);
    expect(summary.grandTotalToman).toBe(290_000);
    expect(summary.addonCount).toBe(5);
  });

  it("renders addon photo & stepper in BookingFlow and sends addons with quantity (FR-12 & FR-32)", async () => {
    const user = userEvent.setup();
    vi.mocked(listVenueSlots).mockResolvedValueOnce([
      {
        start: "2026-06-10T10:00:00Z",
        end: "2026-06-10T11:30:00Z",
        is_bookable: true,
        disabled_reason: null,
        start_jalali: "۱۳:۳۰",
        end_jalali: "۱۵:۰۰",
      },
    ]);
    vi.mocked(initiateBooking).mockResolvedValueOnce({
      booking_id: 99,
      id: 99,
      status: "PENDING_PAYMENT",
      venue_id: 1,
      table_pin_id: 5,
      start_at: "2026-06-10T10:00:00Z",
      end_at: "2026-06-10T11:30:00Z",
      slot_date: "2026-06-10",
      slot_start_time: "13:30:00",
      locked_at: "2026-06-09T10:00:00Z",
      lock_expires_at: "2099-06-09T10:10:00Z",
      amount_online_toman: 80_000,
      amount_in_person_toman: 300_000,
      start_jalali: "۱۴۰۵/۰۳/۲۰ ۱۳:۳۰",
      end_jalali: "۱۴۰۵/۰۳/۲۰ ۱۵:۰۰",
      jalali_start_datetime: "۱۴۰۵/۰۳/۲۰ ۱۳:۳۰",
      jalali_end_datetime: "۱۴۰۵/۰۳/۲۰ ۱۵:۰۰",
      jalali_date: "۱۴۰۵/۰۳/۲۰",
    });
    vi.mocked(getMyWallet).mockResolvedValueOnce({ balance_toman: 0, entries: [] });

    render(
      React.createElement(BookingFlow, {
        venueId: 1,
        venueName: "کافه تست",
        venueSlug: "test-cafe",
        designAddons: [
          {
            id: 42,
            title: "گل‌آرایی ویژه",
            fee: 150_000,
            is_active: true,
            image_url: "/media/addons/flowers.png",
          },
        ],
        selectedPin: {
          id: 5,
          table_number: "T1",
          capacity: 4,
          pitch: 0,
          yaw: 0,
          description: "",
          reservation_fee_toman: 80_000,
          is_smoking: false,
        },
      })
    );

    await user.click(await screen.findByText(/۱۳:۳۰ تا ۱۵:۰۰/));

    // Addon thumbnail rendered (FR-32)
    const thumb = screen.getByRole("img", { name: "گل‌آرایی ویژه" });
    expect(thumb).toHaveAttribute("src", "/media/addons/flowers.png");

    // Select addon and increment quantity to 2 (FR-12)
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "افزایش تعداد گل‌آرایی ویژه" }));
    expect(screen.getByTestId("addon-qty-42")).toHaveTextContent("۲");

    await user.click(screen.getByRole("button", { name: "ادامه به مرور و تایید" }));
    expect(screen.getByText(/گل‌آرایی ویژه × ۲/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /تایید و قفل موقت میز/ }));

    await waitFor(() =>
      expect(initiateBooking).toHaveBeenCalledWith(
        expect.objectContaining({
          table_pin_id: 5,
          venue_id: 1,
          addons: [{ addon_id: 42, quantity: 2 }],
        })
      )
    );
  });

  it("displays addon quantity on callback split receipt (FR-12)", async () => {
    mockSearchParams = new URLSearchParams("booking_id=77&venue=test-cafe");
    vi.mocked(getBookingReceipt).mockResolvedValueOnce({
      booking_id: 77,
      status: "CONFIRMED",
      venue_name: "کافه تست",
      venue_slug: "test-cafe",
      table_number: "T1",
      start_at: "2026-06-10T10:00:00Z",
      end_at: "2026-06-10T11:30:00Z",
      slot_date: "2026-06-10",
      slot_start_time: "13:30:00",
      jalali_date: "1405/03/20",
      jalali_start_datetime: "1405/03/20 13:30",
      jalali_end_datetime: "1405/03/20 15:00",
      paid_online: {
        label: "Paid online (100% platform share)",
        description: "Table reservation fee (T1)",
        amount_online_toman: 80_000,
        provider_name: "sandbox",
        card_pan_masked: "603799******1234",
      },
      payable_in_person: {
        label: "Payable in person at the venue",
        items: [
          {
            addon_id: 42,
            title: "گل‌آرایی ویژه",
            quantity: 2,
            unit_fee_toman: 150_000,
            line_total_toman: 300_000,
          },
        ],
        total_in_person_toman: 300_000,
      },
      total_online_toman: 80_000,
      total_in_person_toman: 300_000,
      grand_total_toman: 380_000,
    });

    render(React.createElement(BookingCallbackPage));
    expect(await screen.findByText(/گل‌آرایی ویژه × ۲/)).toBeInTheDocument();
  });

  it("allows CUSTOMER to see Header link and self-upgrade on /owner/venues/new (AMB-09)", async () => {
    const user = userEvent.setup();
    mockAuthUser = { id: 10, phone: "09123334455", role: "CUSTOMER" };

    const { unmount } = render(React.createElement(Header));
    const link = screen.getByRole("link", { name: "ثبت کافه من" });
    expect(link).toHaveAttribute("href", "/owner/venues/new");
    unmount();

    vi.mocked(createOwnerVenue).mockResolvedValueOnce({
      id: 88,
      name: "کافه تازه",
      slug: "new-cafe",
      city: "تهران",
      venue_type: "CAFE",
      address: "ولیعصر",
      description: "",
      operating_hours: [],
      design_addons: [],
      is_approved: false,
      review_status: "DRAFT",
      rejection_reason: "",
      submitted_for_review_at: null,
      subscription_status: "INACTIVE",
      is_publicly_visible: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    mockRefresh.mockResolvedValueOnce(undefined);

    render(React.createElement(NewOwnerVenuePage));
    await user.type(screen.getByLabelText("نام مجموعه"), "کافه تازه");
    await user.type(screen.getByLabelText("شهر"), "تهران");
    await user.click(await screen.findByRole("option", { name: /تهران/ }));
    await user.type(screen.getByLabelText("آدرس"), "ولیعصر");
    await user.click(screen.getByRole("button", { name: "ثبت مجموعه" }));

    await waitFor(() => expect(createOwnerVenue).toHaveBeenCalled());
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith("/owner/venues/88");
  });

  it("shows full customer_phone only on CONFIRMED bookings and uploads addon photo in OwnerVenueDashboard (BR-13 & FR-32)", async () => {
    mockAuthUser = { id: 2, phone: "09120000002", role: "VENUE_OWNER" };

    vi.mocked(getOwnerVenue).mockResolvedValue({
      id: 1,
      name: "کافه مالک",
      slug: "owner-cafe",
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
      subscription_status: "ACTIVE",
      is_publicly_visible: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(getOwnerVenueSubscription).mockResolvedValue({
      is_active: true,
      plan_name: "ماهانه",
      starts_at: "2026-01-01T00:00:00Z",
      expires_at: "2026-12-31T00:00:00Z",
      jalali_expires_at: "1405/10/10",
      days_remaining: 30,
      has_ever_subscribed: true,
    });
    vi.mocked(listOwnerVenueSpaces).mockResolvedValue([]);
    vi.mocked(listSubscriptionPlans).mockResolvedValue([]);
    vi.mocked(listVenueSubscriptionHistory).mockResolvedValue([]);
    vi.mocked(listVenueSubscriptionPayments).mockResolvedValue([]);
    vi.mocked(listOwnerVenueBookings).mockResolvedValue([
      {
        booking_id: 101,
        status: "CONFIRMED",
        table_number: "T1",
        slot_date: "2026-06-10",
        jalali_date: "1405/03/20",
        slot_start_time: "18:00:00",
        start_at: "2026-06-10T14:30:00Z",
        end_at: "2026-06-10T16:00:00Z",
        start_jalali: "1405/03/20 18:00",
        end_jalali: "1405/03/20 19:30",
        amount_online_toman: 80_000,
        amount_in_person_toman: 0,
        customer_phone: "09123456789",
        customer_phone_masked: "0912***789",
        created_at: "2026-06-08T10:00:00Z",
      },
      {
        booking_id: 102,
        status: "PENDING_PAYMENT",
        table_number: "T2",
        slot_date: "2026-06-11",
        jalali_date: "1405/03/21",
        slot_start_time: "18:00:00",
        start_at: "2026-06-11T14:30:00Z",
        end_at: "2026-06-11T16:00:00Z",
        start_jalali: "1405/03/21 18:00",
        end_jalali: "1405/03/21 19:30",
        amount_online_toman: 80_000,
        amount_in_person_toman: 0,
        customer_phone: null,
        customer_phone_masked: null,
        created_at: "2026-06-08T11:00:00Z",
      },
    ]);
    vi.mocked(listVenueAddons).mockResolvedValueOnce([
      {
        id: 15,
        title: "کیک تولد",
        fee: 250_000,
        is_active: true,
        image_url: null,
      },
    ]);
    vi.mocked(uploadVenueAddonImage).mockResolvedValueOnce({
      id: 15,
      title: "کیک تولد",
      fee: 250_000,
      is_active: true,
      image_url: "/media/addons/cake.png",
    });

    render(React.createElement(OwnerVenueDashboard, { venueId: 1 }));

    // BR-13: CONFIRMED booking shows full phone, PENDING_PAYMENT shows ***
    expect(await screen.findByText("09123456789")).toBeInTheDocument();
    expect(screen.getByText("***")).toBeInTheDocument();

    // FR-32: Upload addon photo and see preview
    const fileInput = screen.getByLabelText("آپلود تصویر کیک تولد");
    const file = new File(["fake-png"], "cake.png", { type: "image/png" });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => expect(uploadVenueAddonImage).toHaveBeenCalledWith(1, 15, file));
    const img = await screen.findByRole("img", { name: "کیک تولد" });
    expect(img).toHaveAttribute("src", "/media/addons/cake.png");
  });
});
