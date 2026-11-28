import {
  ApiError,
  type OperatingHoursOut,
  type VenueSubscriptionHistoryOut,
  type VenueSubscriptionOut,
} from "@/lib/api";

export const OWNER_EMPTY_VENUES_TEXT = "هنوز ونیویی ثبت نکرده‌اید";
export const OWNER_FORBIDDEN_TEXT = "دسترسی ندارید";

export interface SubscriptionBadge {
  code: "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "INACTIVE" | "UNKNOWN";
  label: string;
  detail: string;
  tone: "emerald" | "amber" | "red" | "neutral";
}

export const UNKNOWN_SUBSCRIPTION_BADGE: SubscriptionBadge = {
  code: "UNKNOWN",
  label: "نامشخص",
  detail: "اطلاعات اشتراک در دسترس نیست",
  tone: "neutral",
};

export function getSubscriptionBadge(
  sub:
    | Pick<VenueSubscriptionOut, "is_active" | "days_remaining" | "has_ever_subscribed">
    | null
    | undefined
): SubscriptionBadge {
  if (!sub) {
    return UNKNOWN_SUBSCRIPTION_BADGE;
  }
  if (sub.is_active) {
    if (sub.days_remaining <= 7) {
      return {
        code: "EXPIRING_SOON",
        label: "در حال انقضا",
        detail: `${sub.days_remaining} روز باقی‌مانده`,
        tone: "amber",
      };
    }
    return {
      code: "ACTIVE",
      label: "فعال",
      detail: `${sub.days_remaining} روز باقی‌مانده`,
      tone: "emerald",
    };
  }

  if (sub.has_ever_subscribed) {
    return {
      code: "EXPIRED",
      label: "منقضی‌شده",
      detail: "اشتراک منقضی شده است",
      tone: "red",
    };
  }

  return {
    code: "INACTIVE",
    label: "غیرفعال",
    detail: "اشتراک فعال نیست",
    tone: "red",
  };
}

export function getPanoramaStatusLabel(status: string | null): string {
  switch (status) {
    case "READY":
      return "آماده نمایش";
    case "PROCESSING":
      return "در حال پردازش";
    case "UPLOADED":
      return "بارگذاری‌شده";
    case "FAILED":
      return "خطا در پردازش";
    default:
      return "بدون تصویر ۳۶۰";
  }
}

export function getBookingStatusLabel(status: string): string {
  switch (status) {
    case "CONFIRMED":
      return "تایید شده";
    case "PENDING_PAYMENT":
      return "در انتظار پرداخت";
    case "CANCELLED":
      return "لغو شده";
    case "EXPIRED":
      return "منقضی شده";
    case "COMPLETED":
      return "تکمیل شده";
    case "INITIATED":
      return "آغاز شده";
    default:
      return status;
  }
}

export function getBookingStatusBadge(status: string): {
  label: string;
  toneClass: string;
} {
  const label = getBookingStatusLabel(status);
  switch (status) {
    case "CONFIRMED":
      return { label, toneClass: "bg-main text-main-foreground" };
    case "PENDING_PAYMENT":
      return { label, toneClass: "bg-amber-300 text-foreground" };
    case "COMPLETED":
      return { label, toneClass: "bg-emerald-200 text-emerald-950" };
    case "CANCELLED":
      return { label, toneClass: "bg-red-200 text-red-950" };
    case "EXPIRED":
    case "INITIATED":
    default:
      return { label, toneClass: "bg-stone-200 text-foreground" };
  }
}

export function formatMaskedPhone(phone: string | null | undefined): string {
  if (!phone) return "***";
  const trimmed = phone.trim();
  if (!trimmed) return "***";
  if (trimmed.includes("*")) return trimmed;
  if (trimmed.length >= 7) {
    return `${trimmed.slice(0, 4)}***${trimmed.slice(-3)}`;
  }
  return "***";
}

const TEHRAN_WEEKDAY_MAP: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
};

function getTehranWeekday(date: Date): number {
  const short = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran",
    weekday: "short",
  }).format(date);
  return TEHRAN_WEEKDAY_MAP[short] ?? 0;
}

function getTehranMinutesFromMidnight(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return (hour === 24 ? 0 : hour) * 60 + minute;
}

function parseHhMmToMinutes(hhmm: string): number | null {
  const match = /^(\d{2}):(\d{2})/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  return h * 60 + m;
}

export interface BlockedSlotValidationResult {
  valid: boolean;
  error: string | null;
}

export type BlockedSlotOperatingHoursInput = Pick<OperatingHoursOut, "open_time"> &
  Partial<Pick<OperatingHoursOut, "weekday" | "close_time" | "crosses_midnight">>;

/**
 * Validate a BlockedSlot start instant against past-time, weekday operating hours,
 * close_time / crosses_midnight bounds, and 120-minute (90+30) grid alignment.
 */
export function validateBlockedSlotInput(
  slotStartIso: string,
  operatingHours: BlockedSlotOperatingHoursInput[] = [],
  nowMs: number = Date.now()
): BlockedSlotValidationResult {
  const startMs = Date.parse(slotStartIso);
  if (Number.isNaN(startMs)) {
    return { valid: false, error: "زمان اسلات معتبر نیست." };
  }

  if (startMs <= nowMs) {
    return { valid: false, error: "امکان مسدود کردن اسلات گذشته وجود ندارد." };
  }

  const startDate = new Date(startMs);
  if (startDate.getUTCSeconds() !== 0 || startDate.getUTCMilliseconds() !== 0) {
    return { valid: false, error: "زمان اسلات با بازه کاری تراز نیست." };
  }

  const tehranMinutes = getTehranMinutesFromMidnight(startDate);
  if (operatingHours.length > 0) {
    const tehranWeekday = getTehranWeekday(startDate);
    const prevWeekday = (tehranWeekday + 6) % 7;
    const hasWeekdayInfo = operatingHours.some((oh) => oh.weekday !== undefined);
    const matchingDayHours = hasWeekdayInfo
      ? operatingHours.filter(
          (oh) =>
            oh.weekday === tehranWeekday ||
            (oh.crosses_midnight === true && oh.weekday === prevWeekday)
        )
      : operatingHours;

    if (matchingDayHours.length === 0) {
      return { valid: false, error: "مجموعه در این روز هفته فعال نیست." };
    }

    const matchesOpening = matchingDayHours.some((oh) => {
      const openMinutes = parseHhMmToMinutes(oh.open_time);
      if (openMinutes === null) return false;

      const isPrevDayCrossMidnight =
        hasWeekdayInfo && oh.weekday === prevWeekday && oh.crosses_midnight === true;
      const slotRelativeStart = isPrevDayCrossMidnight ? tehranMinutes + 24 * 60 : tehranMinutes;
      const diff = slotRelativeStart - openMinutes;
      if (diff < 0 || diff % 120 !== 0) return false;

      if (oh.close_time !== undefined) {
        const rawCloseMinutes = parseHhMmToMinutes(oh.close_time);
        if (rawCloseMinutes === null) return false;
        const effectiveCloseMinutes =
          oh.crosses_midnight || rawCloseMinutes <= openMinutes
            ? rawCloseMinutes + 24 * 60
            : rawCloseMinutes;
        if (slotRelativeStart + 120 > effectiveCloseMinutes) {
          return false;
        }
      }
      return true;
    });

    if (!matchesOpening) {
      return { valid: false, error: "زمان اسلات با بازه ۱۲۰ دقیقه‌ای مجموعه تراز نیست." };
    }
  } else if (tehranMinutes % 120 !== 0) {
    return { valid: false, error: "زمان اسلات با بازه ۱۲۰ دقیقه‌ای تراز نیست." };
  }

  return { valid: true, error: null };
}

export function isForbiddenError(err: unknown): boolean {
  return err instanceof ApiError && err.status === 403;
}

export function getVenueTypeLabel(venueType: string): string {
  switch (venueType) {
    case "CAFE":
      return "کافه";
    case "RESTAURANT":
      return "رستوران";
    default:
      return venueType || "نامشخص";
  }
}

export function getReviewStatusBadge(reviewStatus: string): {
  label: string;
  toneClass: string;
} {
  switch (reviewStatus) {
    case "APPROVED":
      return { label: "تایید شده", toneClass: "bg-main text-main-foreground" };
    case "PENDING_REVIEW":
      return { label: "در انتظار بررسی", toneClass: "bg-amber-300 text-foreground" };
    case "REJECTED":
      return { label: "رد شده", toneClass: "bg-red-200 text-red-950" };
    case "DRAFT":
      return { label: "پیش‌نویس", toneClass: "bg-stone-200 text-foreground" };
    default:
      return { label: "نامشخص", toneClass: "bg-stone-200 text-foreground" };
  }
}

function extractSubscriptionErrorCode(err: unknown): string | null {
  if (err instanceof ApiError) {
    return err.errorCode;
  }
  if (err && typeof err === "object") {
    const record = err as Record<string, unknown>;
    if (typeof record.errorCode === "string") return record.errorCode;
    if (typeof record.error_code === "string") return record.error_code;
  }
  return null;
}

export function mapSubscriptionErrorToPersian(err: unknown): string {
  const code = extractSubscriptionErrorCode(err);

  switch (code) {
    case "VENUE_NOT_APPROVED_FOR_SUBSCRIPTION":
      return "این مجموعه هنوز توسط مدیر پلتفرم تایید نشده است و امکان خرید یا فعال‌سازی اشتراک وجود ندارد.";
    case "FREE_PLAN_ALREADY_CLAIMED":
      return "طرح رایگان این مجموعه قبلاً استفاده شده است و امکان فعال‌سازی مجدد آن وجود ندارد.";
    case "INACTIVE_SUBSCRIPTION_PLAN":
      return "طرح اشتراک انتخاب‌شده در حال حاضر غیرفعال است.";
    case "PAYMENT_GATEWAY_TIMEOUT":
      return "پاسخ از درگاه پرداخت با تاخیر مواجه شد؛ لطفاً دوباره تلاش کنید.";
    case "PAYMENT_GATEWAY_ERROR":
      return "اتصال به درگاه پرداخت با خطا مواجه شد؛ لطفاً دوباره تلاش کنید.";
    case "FORBIDDEN":
      return "شما دسترسی لازم برای مدیریت اشتراک این مجموعه را ندارید.";
    case "NOT_FOUND":
      return "طرح اشتراک یا مجموعه مورد نظر یافت نشد.";
    case "VALIDATION_ERROR":
      return "اطلاعات ارسالی برای خرید اشتراک معتبر نیست.";
    default:
      if (err instanceof ApiError) {
        if (err.status === 403) {
          return "شما دسترسی لازم برای مدیریت اشتراک این مجموعه را ندارید.";
        }
        if (err.status === 404) {
          return "طرح اشتراک یا مجموعه مورد نظر یافت نشد.";
        }
      }
      return "خطایی در پردازش اشتراک رخ داد؛ لطفاً دوباره تلاش کنید.";
  }
}

export function getSubscriptionPaymentStatusLabel(status: string): string {
  switch (status) {
    case "INITIATED":
      return "آغاز شده";
    case "PENDING":
      return "در انتظار پرداخت";
    case "SUCCESS":
      return "موفق";
    case "FAILED":
      return "ناموفق";
    case "TIMEOUT":
      return "منقضی‌شده";
    default:
      return "نامشخص";
  }
}

export function getSubscriptionSourceLabel(source: string): string {
  switch (source) {
    case "ONLINE_PAYMENT":
      return "پرداخت آنلاین";
    case "ADMIN_GRANT":
      return "فعال‌سازی توسط مدیر";
    default:
      return "نامشخص";
  }
}

export function getSubscriptionHistoryNoteLabel(note: string | null | undefined): string {
  const trimmed = (note ?? "").trim();
  if (!trimmed) return "—";
  if (/^Direct plan #\d+$/i.test(trimmed)) {
    return "فعال‌سازی مستقیم رایگان";
  }
  if (/^Online payment #\d+$/i.test(trimmed)) {
    return "پرداخت آنلاین";
  }
  return trimmed;
}

export function getSubscriptionWindowStatus(
  item: Pick<VenueSubscriptionHistoryOut, "is_active_window" | "starts_at">
): { label: string; isUpcoming: boolean; isActive: boolean } {
  if (item.is_active_window) {
    return { label: "فعال", isUpcoming: false, isActive: true };
  }
  const startsAtMs = Date.parse(item.starts_at);
  if (!Number.isNaN(startsAtMs) && startsAtMs > Date.now()) {
    return { label: "در صف فعال‌سازی", isUpcoming: true, isActive: false };
  }
  return { label: "خاتمه‌یافته", isUpcoming: false, isActive: false };
}
