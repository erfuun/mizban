const TEHRAN_TZ = "Asia/Tehran";

export interface FormatJalaliOptions {
  includeTime?: boolean;
  latinDigits?: boolean;
}

/**
 * Format an ISO UTC timestamp (or Date) into Jalali (Solar Hijri) for display only.
 * The backend stores and exchanges UTC ISO timestamps (ARCH-006).
 */
export function formatJalaliDate(
  isoInput: string | Date,
  options: FormatJalaliOptions = {}
): string {
  const date = typeof isoInput === "string" ? new Date(isoInput) : isoInput;
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid date input: ${String(isoInput)}`);
  }

  const locale = options.latinDigits ? "fa-IR-u-ca-persian-nu-latn" : "fa-IR-u-ca-persian";

  const formatOpts: Intl.DateTimeFormatOptions = {
    timeZone: TEHRAN_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  };

  if (options.includeTime) {
    formatOpts.hour = "2-digit";
    formatOpts.minute = "2-digit";
    formatOpts.hour12 = false;
  }

  return new Intl.DateTimeFormat(locale, formatOpts).format(date);
}

const MS_PER_DAY = 86_400_000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

/**
 * Return the current (or offset) calendar date in Asia/Tehran as YYYY-MM-DD.
 */
export function getTehranDateIso(offsetDays = 0, nowMs: number = Date.now()): string {
  const target = new Date(nowMs + offsetDays * MS_PER_DAY);
  if (Number.isNaN(target.getTime())) {
    throw new RangeError(`Invalid nowMs/offsetDays: ${nowMs}, ${offsetDays}`);
  }

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TEHRAN_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(target);

  const year = parts.find((p) => p.type === "year")?.value;
  const month = parts.find((p) => p.type === "month")?.value;
  const day = parts.find((p) => p.type === "day")?.value;

  if (!year || !month || !day) {
    throw new RangeError("Failed to format Tehran date parts");
  }

  return `${year}-${month}-${day}`;
}

/**
 * Format a YYYY-MM-DD calendar date into Jalali (Solar Hijri) for display only.
 */
export function formatJalaliFromIsoDate(
  isoDate: string,
  options: FormatJalaliOptions = {}
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new RangeError(`Invalid ISO date (expected YYYY-MM-DD): ${isoDate}`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcNoon = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));

  if (
    Number.isNaN(utcNoon.getTime()) ||
    utcNoon.getUTCFullYear() !== year ||
    utcNoon.getUTCMonth() !== month - 1 ||
    utcNoon.getUTCDate() !== day
  ) {
    throw new RangeError(`Invalid calendar date: ${isoDate}`);
  }

  return formatJalaliDate(utcNoon, options);
}

/**
 * Enforce the 24-hour lead-time rule (BR-001): returns true iff slotStartIso is at least 24 hours ahead of nowMs.
 */
export function isSlotAtLeast24HoursAhead(
  slotStartIso: string,
  nowMs: number = Date.now()
): boolean {
  const slotMs = Date.parse(slotStartIso);
  if (Number.isNaN(slotMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  return slotMs - nowMs >= TWENTY_FOUR_HOURS_MS;
}

export const JALALI_MONTH_NAMES = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
] as const;

export const JALALI_WEEKDAY_SHORT = ["ش", "ی", "د", "س", "چ", "پ", "ج"] as const;

export interface JalaliDateParts {
  jy: number;
  jm: number;
  jd: number;
}

function div(a: number, b: number): number {
  return Math.trunc(a / b);
}

function jalCal(jy: number): { leap: number; gy: number; march: number } {
  const breaks = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394,
    2456, 3178,
  ];
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0]!;
  let jm = 0;
  let jump = 0;

  for (let i = 1; i < breaks.length; i += 1) {
    jm = breaks[i]!;
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(jump % 33, 4);
    jp = jm;
  }

  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div((n % 33) + 3, 4);
  if (jump % 33 === 4 && jump - n === 4) {
    leapJ += 1;
  }

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  if (jump - n < 6) {
    n = n - jump + div(jump + 4, 33) * 33;
  }
  let leap = (((n + 1) % 33) - 1) % 4;
  if (leap === -1) leap = 4;

  return { leap, gy, march };
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * ((gm + 9) % 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(j % 1461, 4) * 5 + 308;
  const gd = div(i % 153, 5) + 1;
  const gm = (div(i, 153) % 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn: number): JalaliDateParts {
  const { gy } = d2g(jdn);
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  let jm = 0;
  let jd = 0;

  if (k >= 0) {
    if (k <= 185) {
      jm = 1 + div(k, 31);
      jd = (k % 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }

  jm = 7 + div(k, 30);
  jd = (k % 30) + 1;
  return { jy, jm, jd };
}

export function isJalaliLeapYear(jy: number): boolean {
  return jalCal(jy).leap === 0;
}

export function getJalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

/** Convert a Gregorian YYYY-MM-DD calendar date to Jalali { jy, jm, jd }. */
export function getJalaliPartsFromIsoDate(isoDate: string): JalaliDateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new RangeError(`Invalid ISO date (expected YYYY-MM-DD): ${isoDate}`);
  }
  const gy = Number(match[1]);
  const gm = Number(match[2]);
  const gd = Number(match[3]);
  return d2j(g2d(gy, gm, gd));
}

/** Convert a Jalali (jy, jm, jd) calendar date to Gregorian YYYY-MM-DD. */
export function jalaliToIsoDate(jy: number, jm: number, jd: number): string {
  const { gy, gm, gd } = d2g(j2d(jy, jm, jd));
  const y = String(gy).padStart(4, "0");
  const m = String(gm).padStart(2, "0");
  const d = String(gd).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Return 0..6 for Saturday..Friday of the 1st day of a Jalali month. */
export function getJalaliMonthStartWeekday(jy: number, jm: number): number {
  const { gy, gm, gd } = d2g(j2d(jy, jm, 1));
  const jsDay = new Date(Date.UTC(gy, gm - 1, gd)).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 1) % 7; // 0=Sat..6=Fri
}

export function formatPersianDigits(value: number | string): string {
  return String(value).replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)] ?? digit);
}

/** Localize fallback/generic reviewer names (e.g. backend "Customer") for Persian UI. */
export function formatReviewerDisplayName(name: string | null | undefined): string {
  const cleaned = name?.trim() ?? "";
  if (!cleaned || cleaned.toLowerCase() === "customer") {
    return "مشتری";
  }
  return cleaned;
}
