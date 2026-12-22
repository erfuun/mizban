// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import PanoramaViewer from "@/components/PanoramaViewer";
import { VenuePanoramaExplorer } from "@/components/VenuePanoramaExplorer";
import {
  getMyWallet,
  listTableReviews,
  listVenueSlots,
  type PublicPanoramaOut,
  type PublicTablePinOut,
  type SlotOut,
  type SpaceOut,
} from "@/lib/api";
import type { PinAvailabilityStatus } from "@/lib/panorama";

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

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { id: 1, phone_number: "09123456789", full_name: "علی", role: "CUSTOMER" },
    loading: false,
  }),
}));

vi.mock("pannellum/build/pannellum.css", () => ({}));
vi.mock("pannellum/build/pannellum.js", () => ({}));

vi.mock("next/dynamic", () => ({
  default: () =>
    function MockPanoramaViewer({
      pins,
      selectedPinId,
      pinStatuses,
      onSelectPin,
    }: {
      imageUrl: string;
      pins: PublicTablePinOut[];
      selectedPinId: number | null;
      pinStatuses?: Record<number, PinAvailabilityStatus>;
      onSelectPin: (pin: PublicTablePinOut | null) => void;
    }) {
      return React.createElement(
        "div",
        { "data-testid": "mock-panorama", "data-selected-pin": selectedPinId ?? "" },
        pins.map((pin) =>
          React.createElement(
            "button",
            {
              key: pin.id,
              type: "button",
              "data-testid": `mock-pin-${pin.id}`,
              "data-pin-status": pinStatuses?.[pin.id] ?? "",
              onClick: () => onSelectPin(pin),
            },
            `میز ${pin.table_number}`
          )
        )
      );
    },
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    getMyWallet: vi.fn(),
    listTableReviews: vi.fn(),
    listVenueSlots: vi.fn(),
  };
});

const mockedGetMyWallet = vi.mocked(getMyWallet);
const mockedListTableReviews = vi.mocked(listTableReviews);
const mockedListVenueSlots = vi.mocked(listVenueSlots);

const SPACE_1: SpaceOut = {
  id: 1,
  venue_id: 10,
  name: "سالن اصلی",
  description: "",
  display_order: 1,
  is_active: true,
  active_panorama_id: "p1",
  panorama_status: "READY",
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
};

function makePin(id: number, tableNumber: string): PublicTablePinOut {
  return {
    id,
    table_number: tableNumber,
    capacity: 4,
    pitch: -5,
    yaw: id * 10,
    description: "",
    reservation_fee_toman: 120_000,
    is_smoking: false,
  };
}

function makePanorama(pins: PublicTablePinOut[]): PublicPanoramaOut {
  return {
    space_id: 1,
    space_name: "سالن اصلی",
    venue_id: 10,
    venue_name: "کافه میزبان",
    panorama_image_id: "pano-1",
    image_url: "https://cdn.example.test/pano-1.jpg",
    thumbnail_url: null,
    width: 4000,
    height: 2000,
    pins,
  };
}

describe("PanoramaViewer 3-state pins (FR-08, NFR-02) and 44x44 touch targets (NFR-03)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    Object.defineProperty(window, "WebGLRenderingContext", {
      value: function WebGLRenderingContext() {},
      configurable: true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
      {} as WebGLRenderingContext
    );
  });

  afterEach(() => {
    cleanup();
  });

  it("renders distinct labels, icons, border styles, attributes, and >=44x44px touch targets on hotspots", async () => {
    let onLoadCallback: (() => void) | undefined;
    const hotSpotDivs: HTMLElement[] = [];

    (window as unknown as { pannellum?: unknown }).pannellum = {
      viewer: (
        container: HTMLElement,
        config: {
          hotSpots?: Array<{ createTooltipFunc?: (div: HTMLElement) => void }>;
        }
      ) => {
        for (const hs of config.hotSpots ?? []) {
          const div = document.createElement("div");
          container.appendChild(div);
          hs.createTooltipFunc?.(div);
          hotSpotDivs.push(div);
        }
        return {
          on: (event: string, cb: () => void) => {
            if (event === "load") {
              onLoadCallback = cb;
            }
          },
          destroy: vi.fn(),
        };
      },
    };

    const pinAvailable = makePin(1, "A1");
    const pinReserved = makePin(2, "A2");
    const pinBlocked = makePin(3, "A3");

    render(
      React.createElement(PanoramaViewer, {
        imageUrl: "https://cdn.example.test/pano-1.jpg",
        pins: [pinAvailable, pinReserved, pinBlocked],
        selectedPinId: null,
        pinStatuses: {
          1: "available",
          2: "reserved",
          3: "blocked",
        },
        onSelectPin: vi.fn(),
      })
    );

    const btnAvailable = await screen.findByRole("button", { name: "میز A1 — آزاد" });
    const btnReserved = screen.getByRole("button", { name: "میز A2 — رزروشده" });
    const btnBlocked = screen.getByRole("button", { name: "میز A3 — مسدود" });

    await act(async () => {
      onLoadCallback?.();
    });

    // FR-08 & NFR-02: distinct status attributes, Persian labels, SVG icons, and border patterns
    expect(btnAvailable).toHaveAttribute("data-pin-status", "available");
    expect(btnAvailable).toHaveTextContent("آزاد");
    expect(btnAvailable.querySelector('[data-pin-status-icon="available"]')).not.toBeNull();
    expect(btnAvailable.className).toContain("border-solid");

    expect(btnReserved).toHaveAttribute("data-pin-status", "reserved");
    expect(btnReserved).toHaveTextContent("رزروشده");
    expect(btnReserved.querySelector('[data-pin-status-icon="reserved"]')).not.toBeNull();
    expect(btnReserved.className).toContain("border-dashed");

    expect(btnBlocked).toHaveAttribute("data-pin-status", "blocked");
    expect(btnBlocked).toHaveTextContent("مسدود");
    expect(btnBlocked.querySelector('[data-pin-status-icon="blocked"]')).not.toBeNull();
    expect(btnBlocked.className).toContain("border-dotted");

    // NFR-03: >=44x44 CSS px touch targets (Tailwind min-h-11 min-w-11) and non-clipping hotspot div
    for (const btn of [btnAvailable, btnReserved, btnBlocked]) {
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).toContain("min-w-11");
    }
    expect(hotSpotDivs).toHaveLength(3);
    for (const div of hotSpotDivs) {
      expect(div.style.pointerEvents).toBe("auto");
      expect(div.style.overflow).toBe("visible");
    }
  });
});

describe("VenuePanoramaExplorer availability bar, 3-state sync, legend & BookingFlow pre-selection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockedListTableReviews.mockResolvedValue({
      average_rating: null,
      review_count: 0,
      reviews: [],
    });
    mockedGetMyWallet.mockResolvedValue({ balance_toman: 0, entries: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders legend and syncs available, reserved, and blocked states to panorama pins and quick-select buttons", async () => {
    const user = userEvent.setup();
    const slotBookable: SlotOut = {
      start: "2099-05-01T14:00:00Z",
      end: "2099-05-01T15:30:00Z",
      is_bookable: true,
      disabled_reason: null,
      start_jalali: "۱۷:۳۰",
      end_jalali: "۱۹:۰۰",
    };
    const slotLeadBlocked: SlotOut = {
      start: "2099-05-01T08:00:00Z",
      end: "2099-05-01T09:30:00Z",
      is_bookable: false,
      disabled_reason: "LEAD_TIME_VIOLATION",
      start_jalali: "۱۱:۳۰",
      end_jalali: "۱۳:۰۰",
    };

    mockedListVenueSlots.mockImplementation(async (_venueId, params) => {
      if (params.table_pin_id === undefined || params.table_pin_id === null) {
        return [slotBookable, slotLeadBlocked];
      }
      if (params.table_pin_id === 11) {
        // Available for bookable slot, blocked for lead-time slot
        return [slotBookable, slotLeadBlocked];
      }
      if (params.table_pin_id === 12) {
        // Reserved for bookable slot (filtered out), blocked for lead-time slot
        return [slotLeadBlocked];
      }
      // Pin 13: explicitly blocked on both slots
      return [
        { ...slotBookable, is_bookable: false, disabled_reason: "BLOCKED" },
        slotLeadBlocked,
      ];
    });

    const pins = [makePin(11, "A1"), makePin(12, "A2"), makePin(13, "A3")];

    render(
      React.createElement(VenuePanoramaExplorer, {
        venueId: 10,
        venueName: "کافه میزبان",
        venueSlug: "mizban-cafe",
        designAddons: [],
        bookingLeadPolicy: "HOURS_BEFORE",
        bookingLeadHours: 12,
        spaces: [SPACE_1],
        initialSpaceId: 1,
        initialPanorama: makePanorama(pins),
      })
    );

    // Legend renders all 3 states with distinct icons and Persian labels
    const legend = screen.getByTestId("pin-status-legend");
    expect(within(legend).getByText("آزاد")).toBeInTheDocument();
    expect(within(legend).getByText("رزروشده")).toBeInTheDocument();
    expect(within(legend).getByText("مسدود")).toBeInTheDocument();
    expect(legend.querySelector('[data-pin-status-icon="available"]')).not.toBeNull();
    expect(legend.querySelector('[data-pin-status-icon="reserved"]')).not.toBeNull();
    expect(legend.querySelector('[data-pin-status-icon="blocked"]')).not.toBeNull();

    // Panorama viewer receives all 3 statuses for the auto-selected bookable slot
    await waitFor(() => {
      expect(screen.getByTestId("mock-pin-11")).toHaveAttribute("data-pin-status", "available");
      expect(screen.getByTestId("mock-pin-12")).toHaveAttribute("data-pin-status", "reserved");
      expect(screen.getByTestId("mock-pin-13")).toHaveAttribute("data-pin-status", "blocked");
    });

    // Quick-select buttons below stay in sync with all 3 states
    const quick11 = screen.getByRole("button", { name: "انتخاب سریع میز A1 — آزاد" });
    const quick12 = screen.getByRole("button", { name: "انتخاب سریع میز A2 — رزروشده" });
    const quick13 = screen.getByRole("button", { name: "انتخاب سریع میز A3 — مسدود" });
    expect(quick11).toHaveAttribute("data-pin-status", "available");
    expect(quick12).toHaveAttribute("data-pin-status", "reserved");
    expect(quick13).toHaveAttribute("data-pin-status", "blocked");

    // Proceeding with the available pin pre-selects the chosen date & slot in BookingFlow
    await user.click(screen.getByTestId("mock-pin-11"));
    await user.click(screen.getByRole("button", { name: "انتخاب این میز" }));
    expect(await screen.findByText("۳. افزودنی‌های طراحی میز (اختیاری)")).toBeInTheDocument();

    // Switching to the lead-time-blocked slot updates pin 11 to blocked (مسدود)
    await user.click(screen.getByRole("button", { name: /۱۱:۳۰ تا ۱۳:۰۰/ }));
    await waitFor(() => {
      expect(screen.getByTestId("mock-pin-11")).toHaveAttribute("data-pin-status", "blocked");
    });
  });
});
