import type { PublicTablePinOut, SlotOut } from "@/lib/api";

export type PinAvailabilityStatus = "available" | "reserved" | "blocked";

export interface PinStatusVisualMeta {
  status: PinAvailabilityStatus;
  label: string;
  pillClassName: string;
  dotClassName: string;
  badgeClassName: string;
  borderStyleClass: string;
}

export const PIN_STATUS_VISUALS: Record<PinAvailabilityStatus, PinStatusVisualMeta> = {
  available: {
    status: "available",
    label: "آزاد",
    pillClassName: "bg-emerald-100 text-emerald-950 border-emerald-900",
    dotClassName: "bg-emerald-500",
    badgeClassName: "bg-emerald-200 text-emerald-950 border-emerald-900",
    borderStyleClass: "border-solid",
  },
  reserved: {
    status: "reserved",
    label: "رزروشده",
    pillClassName: "bg-amber-200 text-amber-950 border-amber-950",
    dotClassName: "bg-amber-500",
    badgeClassName: "bg-amber-300 text-amber-950 border-amber-950",
    borderStyleClass: "border-dashed",
  },
  blocked: {
    status: "blocked",
    label: "مسدود",
    pillClassName: "bg-stone-200 text-stone-800 border-stone-700",
    dotClassName: "bg-stone-500",
    badgeClassName: "bg-stone-300 text-stone-900 border-stone-700",
    borderStyleClass: "border-dotted",
  },
};

export const PIN_STATUS_ORDER: ReadonlyArray<PinAvailabilityStatus> = [
  "available",
  "reserved",
  "blocked",
];

/**
 * Derive a table pin's live availability status for a selected venue slot.
 * - "available" (آزاد): slot exists for table and is bookable
 * - "reserved" (رزروشده): bookable venue slot is occupied for this table (or marked reserved)
 * - "blocked" (مسدود): slot violates venue booking lead policy or is blocked
 */
export function resolvePinAvailabilityStatus(
  venueSlot: SlotOut | null,
  tableSlots: ReadonlyArray<SlotOut> | undefined
): PinAvailabilityStatus | null {
  if (!venueSlot || !tableSlots) {
    return null;
  }

  const matched = tableSlots.find((slot) => slot.start === venueSlot.start);
  if (matched) {
    if (matched.is_bookable) {
      return "available";
    }
    if (
      matched.disabled_reason === "RESERVED" ||
      matched.disabled_reason === "SLOT_ALREADY_RESERVED" ||
      matched.disabled_reason === "BOOKED"
    ) {
      return "reserved";
    }
    return "blocked";
  }

  if (!venueSlot.is_bookable) {
    return "blocked";
  }

  return "reserved";
}

export interface PanoramaHotspot {
  id: string;
  pinId: number;
  pitch: number;
  yaw: number;
  label: string;
  pin: PublicTablePinOut;
}

/**
 * Convert PublicTablePinOut records into Pannellum hotspot payloads.
 * Preserves exact pitch/yaw coordinates and excludes pins missing coordinates.
 */
export function mapPinsToHotspots(pins: PublicTablePinOut[]): PanoramaHotspot[] {
  return pins
    .filter(
      (pin): pin is PublicTablePinOut & { pitch: number; yaw: number } =>
        typeof pin.pitch === "number" && typeof pin.yaw === "number"
    )
    .map((pin) => ({
      id: `pin-${pin.id}`,
      pinId: pin.id,
      pitch: pin.pitch,
      yaw: pin.yaw,
      label: pin.table_number,
      pin,
    }));
}

export function getPinsWithoutCoordinates(pins: PublicTablePinOut[]): PublicTablePinOut[] {
  return pins.filter((pin) => typeof pin.pitch !== "number" || typeof pin.yaw !== "number");
}

export function formatToman(amount: number): string {
  return `${new Intl.NumberFormat("fa-IR").format(amount)} تومان`;
}

export function smokingStatusLabel(isSmoking: boolean): string {
  return isSmoking ? "سیگار آزاد است" : "سیگار ممنوع است";
}
