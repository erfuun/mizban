import { describe, expect, it } from "vitest";
import type { PublicTablePinOut, SlotOut } from "@/lib/api";
import {
  formatToman,
  getPinsWithoutCoordinates,
  mapPinsToHotspots,
  PIN_STATUS_ORDER,
  PIN_STATUS_VISUALS,
  resolvePinAvailabilityStatus,
  smokingStatusLabel,
} from "@/lib/panorama";

function makePin(overrides: Partial<PublicTablePinOut> = {}): PublicTablePinOut {
  return {
    id: 1,
    table_number: "۱",
    capacity: 4,
    pitch: -12.5,
    yaw: 45.25,
    description: "میز کنار پنجره",
    reservation_fee_toman: 150000,
    is_smoking: false,
    ...overrides,
  };
}

describe("mapPinsToHotspots", () => {
  it("maps valid pins with exact pitch/yaw and attaches fee and smoking metadata", () => {
    const pins: PublicTablePinOut[] = [
      makePin({
        id: 10,
        table_number: "A1",
        pitch: -8.75,
        yaw: 120.5,
        reservation_fee_toman: 200000,
        is_smoking: true,
      }),
      makePin({
        id: 11,
        table_number: "B2",
        pitch: 0,
        yaw: -45,
        reservation_fee_toman: 0,
        is_smoking: false,
      }),
    ];

    const hotspots = mapPinsToHotspots(pins);

    expect(hotspots).toHaveLength(2);
    const [first, second] = hotspots;
    expect(first).toEqual({
      id: "pin-10",
      pinId: 10,
      pitch: -8.75,
      yaw: 120.5,
      label: "A1",
      pin: pins[0],
    });
    expect(first?.pin.reservation_fee_toman).toBe(200000);
    expect(first?.pin.is_smoking).toBe(true);

    expect(second?.pitch).toBe(0);
    expect(second?.yaw).toBe(-45);
    expect(second?.pin.reservation_fee_toman).toBe(0);
    expect(second?.pin.is_smoking).toBe(false);
  });

  it("excludes pins missing pitch or yaw coordinates", () => {
    const pins: PublicTablePinOut[] = [
      makePin({ id: 1, pitch: null, yaw: 10 }),
      makePin({ id: 2, pitch: 5, yaw: null }),
      makePin({ id: 3, pitch: null, yaw: null }),
      makePin({ id: 4, pitch: 15, yaw: -30 }),
    ];

    const hotspots = mapPinsToHotspots(pins);

    expect(hotspots).toHaveLength(1);
    expect(hotspots[0]?.pinId).toBe(4);
  });

  it("returns an empty array when there are no pins", () => {
    expect(mapPinsToHotspots([])).toEqual([]);
  });
});

describe("formatToman", () => {
  it("formats numbers in fa-IR with تومان suffix", () => {
    expect(formatToman(150000)).toBe(`${new Intl.NumberFormat("fa-IR").format(150000)} تومان`);
    expect(formatToman(0)).toBe(`${new Intl.NumberFormat("fa-IR").format(0)} تومان`);
  });
});

describe("smokingStatusLabel", () => {
  it("returns Persian smoking status strings", () => {
    expect(smokingStatusLabel(true)).toBe("سیگار آزاد است");
    expect(smokingStatusLabel(false)).toBe("سیگار ممنوع است");
  });
});

describe("getPinsWithoutCoordinates", () => {
  it("m29: returns only pins missing numeric pitch or yaw", () => {
    const pins: PublicTablePinOut[] = [
      makePin({ id: 1, table_number: "A1", pitch: 10, yaw: 20 }),
      makePin({ id: 2, table_number: "B2", pitch: null, yaw: 20 }),
      makePin({ id: 3, table_number: "C3", pitch: 10, yaw: null }),
    ];

    expect(getPinsWithoutCoordinates(pins).map((p) => p.table_number)).toEqual(["B2", "C3"]);
    expect(getPinsWithoutCoordinates([pins[0]!])).toEqual([]);
  });
});

function makeSlot(overrides: Partial<SlotOut> = {}): SlotOut {
  return {
    start: "2099-05-01T14:00:00Z",
    end: "2099-05-01T15:30:00Z",
    is_bookable: true,
    disabled_reason: null,
    start_jalali: "۱۷:۳۰",
    end_jalali: "۱۹:۰۰",
    ...overrides,
  };
}

describe("resolvePinAvailabilityStatus & PIN_STATUS_VISUALS", () => {
  it("resolves available, reserved, and blocked states accurately", () => {
    const bookableVenueSlot = makeSlot({ is_bookable: true, disabled_reason: null });
    const leadBlockedVenueSlot = makeSlot({
      start: "2099-05-01T08:00:00Z",
      end: "2099-05-01T09:30:00Z",
      is_bookable: false,
      disabled_reason: "LEAD_TIME_VIOLATION",
    });

    expect(resolvePinAvailabilityStatus(null, [bookableVenueSlot])).toBeNull();
    expect(resolvePinAvailabilityStatus(bookableVenueSlot, undefined)).toBeNull();

    // Bookable slot present for table -> available
    expect(resolvePinAvailabilityStatus(bookableVenueSlot, [bookableVenueSlot])).toBe("available");

    // Bookable venue slot absent from table's available slots -> reserved
    expect(resolvePinAvailabilityStatus(bookableVenueSlot, [])).toBe("reserved");

    // Lead-time-violating slot -> blocked
    expect(resolvePinAvailabilityStatus(leadBlockedVenueSlot, [leadBlockedVenueSlot])).toBe(
      "blocked"
    );

    // Explicit BLOCKED or RESERVED disabled_reason
    expect(
      resolvePinAvailabilityStatus(bookableVenueSlot, [
        makeSlot({ is_bookable: false, disabled_reason: "BLOCKED" }),
      ])
    ).toBe("blocked");
    expect(
      resolvePinAvailabilityStatus(bookableVenueSlot, [
        makeSlot({ is_bookable: false, disabled_reason: "RESERVED" }),
      ])
    ).toBe("reserved");
  });

  it("defines distinct Persian labels and grayscale-distinguishable border styles for all 3 states", () => {
    const labels = PIN_STATUS_ORDER.map((s) => PIN_STATUS_VISUALS[s].label);
    const borders = PIN_STATUS_ORDER.map((s) => PIN_STATUS_VISUALS[s].borderStyleClass);

    expect(labels).toEqual(["آزاد", "رزروشده", "مسدود"]);
    expect(new Set(borders).size).toBe(3);
  });
});
