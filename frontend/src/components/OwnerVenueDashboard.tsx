"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { CalendarCheck, Clock, FilterX, RefreshCw } from "lucide-react";

import { CityCombobox } from "@/components/CityCombobox";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { OwnerForbidden } from "@/components/OwnerForbidden";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  createOwnerSpace,
  createPinBlockedSlot,
  createVenueAddon,
  deleteBlockedSlot,
  deleteVenueAddon,
  getOwnerVenue,
  getOwnerVenueSubscription,
  initiateSubscriptionPayment,
  listOwnerVenueBookings,
  listOwnerVenueSpaces,
  listPinBlockedSlots,
  listSpaceTablePins,
  listSubscriptionPlans,
  listVenueAddons,
  listVenueSlots,
  listVenueSubscriptionHistory,
  listVenueSubscriptionPayments,
  submitVenueForReview,
  updateOwnerOperatingHours,
  updateOwnerVenue,
  updateTablePin,
  updateVenueAddon,
  uploadVenueAddonImage,
  type BlockedSlotOut,
  type DesignAddonOut,
  type ListOwnerVenueBookingsParams,
  type OperatingHoursItemIn,
  type OperatingHoursOut,
  type OwnerBookingOut,
  type SlotOut,
  type SpaceOut,
  type SubscriptionPaymentOut,
  type SubscriptionPlanOut,
  type TablePinOut,
  type VenueOwnerOut,
  type VenueSubscriptionHistoryOut,
  type VenueSubscriptionOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatJalaliDate, formatJalaliFromIsoDate, getTehranDateIso } from "@/lib/jalali";
import {
  formatMaskedPhone,
  getBookingStatusBadge,
  getBookingStatusLabel,
  getPanoramaStatusLabel,
  getReviewStatusBadge,
  getSubscriptionBadge,
  getSubscriptionHistoryNoteLabel,
  getSubscriptionPaymentStatusLabel,
  getSubscriptionSourceLabel,
  getSubscriptionWindowStatus,
  getVenueTypeLabel,
  isForbiddenError,
  mapSubscriptionErrorToPersian,
  validateBlockedSlotInput,
} from "@/lib/owner";
export { getReviewStatusBadge };
import { formatToman } from "@/lib/panorama";

export interface OwnerVenueDashboardProps {
  venueId: number;
}

function validateAddonInput(
  titleInput: string,
  feeInput: string
): { valid: true; title: string; fee: number } | { valid: false; error: string } {
  const title = titleInput.trim();
  if (!title) {
    return { valid: false, error: "عنوان افزودنی طراحی الزامی است." };
  }
  if (title.length > 200) {
    return { valid: false, error: "عنوان افزودنی طراحی نباید بیش از ۲۰۰ کاراکتر باشد." };
  }
  const trimmedFee = feeInput.trim();
  if (!/^\d+$/.test(trimmedFee)) {
    return { valid: false, error: "هزینه افزودنی باید عدد صحیح نامنفی (به تومان) باشد." };
  }
  const fee = Number(trimmedFee);
  if (!Number.isSafeInteger(fee) || fee < 0) {
    return { valid: false, error: "هزینه افزودنی باید عدد صحیح نامنفی (به تومان) باشد." };
  }
  return { valid: true, title, fee };
}

const OWNER_BOOKINGS_PAGE_SIZE = 50;
const BOOKING_STATUS_OPTIONS = [
  "CONFIRMED",
  "PENDING_PAYMENT",
  "COMPLETED",
  "CANCELLED",
  "EXPIRED",
] as const;

const WEEKDAYS_IR: ReadonlyArray<{ weekday: number; label: string }> = [
  { weekday: 5, label: "شنبه" },
  { weekday: 6, label: "یکشنبه" },
  { weekday: 0, label: "دوشنبه" },
  { weekday: 1, label: "سه‌شنبه" },
  { weekday: 2, label: "چهارشنبه" },
  { weekday: 3, label: "پنج‌شنبه" },
  { weekday: 4, label: "جمعه" },
];

interface OperatingHoursDayDraft {
  isOpen: boolean;
  openTime: string;
  closeTime: string;
}

function normalizeTimeToHHMM(value: string): string {
  const match = /^(\d{2}:\d{2})/.exec(value.trim());
  return match ? match[1]! : "09:00";
}

function buildOperatingHoursDraft(
  hours: OperatingHoursOut[]
): Record<number, OperatingHoursDayDraft> {
  const byWeekday = new Map<number, OperatingHoursOut>();
  for (const row of hours) {
    byWeekday.set(row.weekday, row);
  }
  const draft: Record<number, OperatingHoursDayDraft> = {};
  for (const { weekday } of WEEKDAYS_IR) {
    const existing = byWeekday.get(weekday);
    if (existing) {
      draft[weekday] = {
        isOpen: true,
        openTime: normalizeTimeToHHMM(existing.open_time),
        closeTime: normalizeTimeToHHMM(existing.close_time),
      };
    } else {
      draft[weekday] = {
        isOpen: false,
        openTime: "09:00",
        closeTime: "23:00",
      };
    }
  }
  return draft;
}

function generateSubscriptionIdempotencyKey(venueId: number, planId: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mizban-sub-${venueId}-${planId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

type AddonOperation = "create" | "update" | "delete" | "deactivate" | "upload";

function mapAddonErrorToPersian(
  err: unknown,
  operation: AddonOperation,
  fallback: string
): string {
  if (err instanceof ApiError) {
    if (err.errorCode === "FILE_TOO_LARGE") {
      return "حجم تصویر نباید بیشتر از ۵ مگابایت باشد.";
    }
    if (err.errorCode === "INVALID_IMAGE" || err.errorCode === "IMAGE_DECOMPRESSION_BOMB") {
      return "فرمت تصویر معتبر نیست؛ لطفاً یک تصویر سالم با فرمت JPEG، PNG یا WebP انتخاب کنید.";
    }
    if (err.status === 409 || err.errorCode === "ADDON_IN_USE") {
      if (operation === "delete") {
        return "این افزودنی در رزروهای ثبت‌شده استفاده شده و قابل حذف نیست؛ می‌توانید آن را غیرفعال کنید.";
      }
      return fallback;
    }
    if (err.errorCode === "VALIDATION_ERROR") {
      return "اطلاعات واردشده معتبر نیست؛ لطفاً عنوان و هزینه را بررسی کنید.";
    }
    if (err.status === 403 || err.errorCode === "FORBIDDEN") {
      return "شما دسترسی لازم برای مدیریت افزودنی‌های این مجموعه را ندارید.";
    }
    if (err.status === 404 || err.errorCode === "NOT_FOUND") {
      return "افزودنی مورد نظر یافت نشد.";
    }
  }
  return fallback;
}

function mapBlockSlotErrorToPersian(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 409 || err.errorCode === "SLOT_ALREADY_RESERVED") {
      return "این اسلات قبلاً رزرو یا مسدود شده است.";
    }
    if (err.errorCode === "INVALID_SLOT") {
      return "زمان انتخاب‌شده برای مسدودسازی معتبر نیست (اسلات گذشته یا نامعتبر).";
    }
    if (err.status === 422 || err.errorCode === "VALIDATION_ERROR") {
      return "زمان انتخاب‌شده با برنامه اسلات‌های این میز مطابقت ندارد.";
    }
    if (err.status === 403 || err.errorCode === "FORBIDDEN") {
      return "شما دسترسی لازم برای مسدودسازی اسلات‌های این مجموعه را ندارید.";
    }
    if (err.status === 404 || err.errorCode === "NOT_FOUND") {
      return "میز مورد نظر یافت نشد.";
    }
  }
  return "مسدودسازی اسلات با خطا مواجه شد.";
}

function mapReviewSubmitErrorToPersian(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 409 || err.errorCode === "VENUE_NOT_SUBMITTABLE") {
      return "وضعیت فعلی مجموعه امکان ارسال برای بررسی را ندارد؛ اطلاعات وضعیت به‌روزرسانی شد.";
    }
    if (err.status === 403 || err.errorCode === "FORBIDDEN") {
      return "شما دسترسی لازم برای ارسال این مجموعه را ندارید.";
    }
    if (err.status === 404 || err.errorCode === "NOT_FOUND") {
      return "مجموعه مورد نظر یافت نشد.";
    }
  }
  return "ارسال مجموعه برای بررسی با خطا مواجه شد.";
}

export function OwnerVenueDashboard({ venueId }: OwnerVenueDashboardProps) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const isOwnerRole = user?.role === "VENUE_OWNER" || user?.role === "ADMIN";

  const [loadedVenueId, setLoadedVenueId] = useState<number | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [notFoundError, setNotFoundError] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loading = Boolean(
    user && isOwnerRole && loadedVenueId !== venueId && !forbidden && !notFoundError && !loadError
  );

  const [venue, setVenue] = useState<VenueOwnerOut | null>(null);
  const [subscription, setSubscription] = useState<VenueSubscriptionOut | null>(null);
  const [subscriptionError, setSubscriptionError] = useState<string | null>(null);
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlanOut[]>([]);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [subscriptionHistory, setSubscriptionHistory] = useState<VenueSubscriptionHistoryOut[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [subscriptionPayments, setSubscriptionPayments] = useState<SubscriptionPaymentOut[]>([]);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [subscriptionTab, setSubscriptionTab] = useState<"history" | "payments">("history");
  const [purchasingPlanId, setPurchasingPlanId] = useState<number | null>(null);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const [purchaseSuccess, setPurchaseSuccess] = useState<string | null>(null);
  const purchaseIdempotencyRef = useRef<{ venueId: number; planId: number; key: string } | null>(
    null
  );
  const purchaseInFlightRef = useRef(false);
  const [spaces, setSpaces] = useState<SpaceOut[]>([]);
  const [spacesError, setSpacesError] = useState<string | null>(null);
  const [pins, setPins] = useState<TablePinOut[]>([]);
  const [pinErrorsBySpaceId, setPinErrorsBySpaceId] = useState<Record<number, string>>({});
  const [addons, setAddons] = useState<DesignAddonOut[]>([]);
  const [addonsError, setAddonsError] = useState<string | null>(null);
  const [bookings, setBookings] = useState<OwnerBookingOut[]>([]);
  const [bookingsError, setBookingsError] = useState<string | null>(null);
  const [hasMoreBookings, setHasMoreBookings] = useState(false);
  const [loadingMoreBookings, setLoadingMoreBookings] = useState(false);
  const [bookingStatusFilter, setBookingStatusFilter] = useState<string>("");
  const [bookingFromDate, setBookingFromDate] = useState<string>("");
  const [bookingToDate, setBookingToDate] = useState<string>("");
  const [loadingBookingsFilter, setLoadingBookingsFilter] = useState(false);
  const bookingsRequestGenRef = useRef(0);

  // Section (b): Pin edit state
  const [editingPinId, setEditingPinId] = useState<number | null>(null);
  const [editFee, setEditFee] = useState<string>("");
  const [editCapacity, setEditCapacity] = useState<string>("");
  const [editSmoking, setEditSmoking] = useState<boolean>(false);
  const [savingPin, setSavingPin] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSuccess, setPinSuccess] = useState<string | null>(null);

  // Section (b2): Design add-ons manager state
  const [showCreateAddon, setShowCreateAddon] = useState(false);
  const [newAddonTitle, setNewAddonTitle] = useState("");
  const [newAddonFee, setNewAddonFee] = useState("");
  const [newAddonActive, setNewAddonActive] = useState(true);
  const [newAddonImageFile, setNewAddonImageFile] = useState<File | null>(null);
  const [creatingAddon, setCreatingAddon] = useState(false);
  const [uploadingAddonImageId, setUploadingAddonImageId] = useState<number | null>(null);
  const [editingAddonId, setEditingAddonId] = useState<number | null>(null);
  const [editAddonTitle, setEditAddonTitle] = useState("");
  const [editAddonFee, setEditAddonFee] = useState("");
  const [editAddonActive, setEditAddonActive] = useState(true);
  const [savingAddon, setSavingAddon] = useState(false);
  const [confirmDeleteAddonId, setConfirmDeleteAddonId] = useState<number | null>(null);
  const [deletingAddonId, setDeletingAddonId] = useState<number | null>(null);
  const [inUseAddonId, setInUseAddonId] = useState<number | null>(null);
  const [addonError, setAddonError] = useState<string | null>(null);
  const [addonSuccess, setAddonSuccess] = useState<string | null>(null);

  // Review status submit state
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null);

  // Venue metadata edit state
  const [editingVenue, setEditingVenue] = useState(false);
  const [editVenueName, setEditVenueName] = useState("");
  const [editVenueCity, setEditVenueCity] = useState("");
  const [editVenueType, setEditVenueType] = useState("CAFE");
  const [editVenueAddress, setEditVenueAddress] = useState("");
  const [editVenueDescription, setEditVenueDescription] = useState("");
  const [editBookingLeadPolicy, setEditBookingLeadPolicy] = useState<"HOURS_BEFORE" | "PREVIOUS_MIDNIGHT">("HOURS_BEFORE");
  const [editBookingLeadHours, setEditBookingLeadHours] = useState("12");
  const [editCancellationPolicy, setEditCancellationPolicy] = useState<"HOURS_BEFORE" | "PREVIOUS_MIDNIGHT">("HOURS_BEFORE");
  const [editCancellationHours, setEditCancellationHours] = useState("12");
  const [savingVenue, setSavingVenue] = useState(false);
  const [venueEditError, setVenueEditError] = useState<string | null>(null);
  const [venueEditSuccess, setVenueEditSuccess] = useState<string | null>(null);

  // Create Space inline state
  const [showCreateSpace, setShowCreateSpace] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [newSpaceDesc, setNewSpaceDesc] = useState("");
  const [newSpaceOrder, setNewSpaceOrder] = useState("0");
  const [creatingSpace, setCreatingSpace] = useState(false);
  const [createSpaceError, setCreateSpaceError] = useState<string | null>(null);

  // Operating hours editor state (MIZBAN-65)
  const [hoursDraft, setHoursDraft] = useState<Record<number, OperatingHoursDayDraft>>(() =>
    buildOperatingHoursDraft([])
  );
  const [savingHours, setSavingHours] = useState(false);
  const [hoursError, setHoursError] = useState<string | null>(null);
  const [hoursSuccess, setHoursSuccess] = useState<string | null>(null);

  const bookingsSummary = useMemo(() => {
    let confirmed = 0;
    let pendingPayment = 0;
    let completed = 0;
    let inPersonTotalToman = 0;
    for (const b of bookings) {
      if (b.status === "CONFIRMED") {
        confirmed += 1;
        inPersonTotalToman += b.amount_in_person_toman;
      } else if (b.status === "PENDING_PAYMENT") {
        pendingPayment += 1;
      } else if (b.status === "COMPLETED") {
        completed += 1;
        inPersonTotalToman += b.amount_in_person_toman;
      }
    }
    return {
      total: bookings.length,
      confirmed,
      pendingPayment,
      completed,
      inPersonTotalToman,
    };
  }, [bookings]);

  // Section (c): BlockedSlot manager state
  const dateOptions = useMemo(
    () => Array.from({ length: 14 }, (_, idx) => getTehranDateIso(idx)),
    []
  );
  const [selectedPinId, setSelectedPinId] = useState<number | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTehranDateIso(1));
  const [scheduleRefreshNonce, setScheduleRefreshNonce] = useState(0);
  const currentScheduleKey =
    selectedPinId !== null ? `${selectedPinId}:${selectedDate}:${scheduleRefreshNonce}` : "";
  const [scheduleState, setScheduleState] = useState<{
    key: string;
    slots: SlotOut[];
    blocks: BlockedSlotOut[];
    fetchError: string | null;
  }>({
    key: "",
    slots: [],
    blocks: [],
    fetchError: null,
  });
  const loadingSchedule = Boolean(
    selectedPinId !== null && venue && scheduleState.key !== currentScheduleKey
  );
  const daySlots = scheduleState.key === currentScheduleKey ? scheduleState.slots : [];
  const blockedSlots = scheduleState.key === currentScheduleKey ? scheduleState.blocks : [];
  const [blockReason, setBlockReason] = useState<string>("");
  const [blockError, setBlockError] = useState<string | null>(null);
  const [blockSuccess, setBlockSuccess] = useState<string | null>(null);
  const [mutatingBlockKey, setMutatingBlockKey] = useState<string | null>(null);

  async function fetchSpacePins(spaceList: SpaceOut[]) {
    const results = await Promise.allSettled(
      spaceList.map((space) => listSpaceTablePins(space.id))
    );
    const flatPins: TablePinOut[] = [];
    const nextErrors: Record<number, string> = {};
    results.forEach((res, index) => {
      const space = spaceList[index]!;
      if (res.status === "fulfilled") {
        flatPins.push(...res.value);
      } else {
        nextErrors[space.id] = `دریافت میزهای فضای «${space.name}» با خطا مواجه شد.`;
      }
    });
    setPins(flatPins);
    setPinErrorsBySpaceId(nextErrors);
    setSelectedPinId((prev) =>
      prev && flatPins.some((p) => p.id === prev) ? prev : (flatPins[0]?.id ?? null)
    );
  }

  async function retrySpacePins(space: SpaceOut) {
    try {
      const spacePins = await listSpaceTablePins(space.id);
      setPins((prev) => [
        ...prev.filter((p) => p.space_id !== space.id),
        ...spacePins,
      ]);
      setPinErrorsBySpaceId((prev) => {
        const next = { ...prev };
        delete next[space.id];
        return next;
      });
      setSelectedPinId((prev) => prev ?? spacePins[0]?.id ?? null);
    } catch {
      setPinErrorsBySpaceId((prev) => ({
        ...prev,
        [space.id]: `دریافت میزهای فضای «${space.name}» با خطا مواجه شد.`,
      }));
    }
  }

  async function retrySubscription() {
    setSubscriptionError(null);
    try {
      const subData = await getOwnerVenueSubscription(venueId);
      setSubscription(subData);
    } catch {
      setSubscription(null);
      setSubscriptionError("دریافت اطلاعات اشتراک با خطا مواجه شد.");
    }
  }

  async function retrySubscriptionPlans() {
    setPlansError(null);
    try {
      const planList = await listSubscriptionPlans();
      setSubscriptionPlans(planList);
    } catch {
      setPlansError("دریافت فهرست طرح‌های اشتراک با خطا مواجه شد.");
    }
  }

  async function retrySubscriptionHistory() {
    setHistoryError(null);
    try {
      const historyList = await listVenueSubscriptionHistory(venueId);
      setSubscriptionHistory(historyList);
    } catch {
      setHistoryError("دریافت سوابق اشتراک با خطا مواجه شد.");
    }
  }

  async function retrySubscriptionPayments() {
    setPaymentsError(null);
    try {
      const paymentList = await listVenueSubscriptionPayments(venueId);
      setSubscriptionPayments(paymentList);
    } catch {
      setPaymentsError("دریافت تراکنش‌های پرداخت اشتراک با خطا مواجه شد.");
    }
  }

  async function refreshSubscriptionSection() {
    const [subRes, historyRes, paymentsRes] = await Promise.allSettled([
      getOwnerVenueSubscription(venueId),
      listVenueSubscriptionHistory(venueId),
      listVenueSubscriptionPayments(venueId),
    ]);
    if (subRes.status === "fulfilled") {
      setSubscription(subRes.value);
      setSubscriptionError(null);
    }
    if (historyRes.status === "fulfilled") {
      setSubscriptionHistory(historyRes.value);
      setHistoryError(null);
    }
    if (paymentsRes.status === "fulfilled") {
      setSubscriptionPayments(paymentsRes.value);
      setPaymentsError(null);
    }
  }

  async function retrySpaces() {
    setSpacesError(null);
    try {
      const spaceList = await listOwnerVenueSpaces(venueId);
      setSpaces(spaceList);
      await fetchSpacePins(spaceList);
    } catch {
      setSpacesError("دریافت فهرست فضاها با خطا مواجه شد.");
    }
  }

  function buildBookingQueryParams(
    statusVal: string,
    fromVal: string,
    toVal: string,
    offset = 0
  ): ListOwnerVenueBookingsParams {
    const params: ListOwnerVenueBookingsParams = {
      limit: OWNER_BOOKINGS_PAGE_SIZE,
      offset,
    };
    if (statusVal) params.status = statusVal;
    if (fromVal) params.from_date = fromVal;
    if (toVal) params.to_date = toVal;
    return params;
  }

  async function fetchBookingsWithFilters(
    statusVal: string,
    fromVal: string,
    toVal: string
  ) {
    if (fromVal && toVal && fromVal > toVal) {
      return;
    }
    const reqGen = ++bookingsRequestGenRef.current;
    setLoadingBookingsFilter(true);
    setBookingsError(null);
    try {
      const bookingList = await listOwnerVenueBookings(
        venueId,
        buildBookingQueryParams(statusVal, fromVal, toVal, 0)
      );
      if (bookingsRequestGenRef.current !== reqGen) return;
      setBookings(bookingList);
      setHasMoreBookings(bookingList.length >= OWNER_BOOKINGS_PAGE_SIZE);
    } catch {
      if (bookingsRequestGenRef.current !== reqGen) return;
      setBookingsError("دریافت فهرست رزروها با خطا مواجه شد.");
    } finally {
      if (bookingsRequestGenRef.current === reqGen) {
        setLoadingBookingsFilter(false);
      }
    }
  }

  function handleBookingStatusChange(nextStatus: string) {
    setBookingStatusFilter(nextStatus);
    void fetchBookingsWithFilters(nextStatus, bookingFromDate, bookingToDate);
  }

  function handleBookingFromDateChange(nextFrom: string) {
    setBookingFromDate(nextFrom);
    void fetchBookingsWithFilters(bookingStatusFilter, nextFrom, bookingToDate);
  }

  function handleBookingToDateChange(nextTo: string) {
    setBookingToDate(nextTo);
    void fetchBookingsWithFilters(bookingStatusFilter, bookingFromDate, nextTo);
  }

  function handleSelectTodayBookings() {
    const todayIso = getTehranDateIso(0);
    setBookingFromDate(todayIso);
    setBookingToDate(todayIso);
    void fetchBookingsWithFilters(bookingStatusFilter, todayIso, todayIso);
  }

  function handleResetBookingFilters() {
    setBookingStatusFilter("");
    setBookingFromDate("");
    setBookingToDate("");
    void fetchBookingsWithFilters("", "", "");
  }

  async function retryBookings() {
    await fetchBookingsWithFilters(bookingStatusFilter, bookingFromDate, bookingToDate);
  }

  async function handleLoadMoreBookings() {
    if (loadingMoreBookings || !hasMoreBookings) return;
    if (bookingFromDate && bookingToDate && bookingFromDate > bookingToDate) return;
    const reqGen = bookingsRequestGenRef.current;
    setLoadingMoreBookings(true);
    try {
      const nextPage = await listOwnerVenueBookings(
        venueId,
        buildBookingQueryParams(bookingStatusFilter, bookingFromDate, bookingToDate, bookings.length)
      );
      if (bookingsRequestGenRef.current !== reqGen) return;
      setBookings((prev) => [...prev, ...nextPage]);
      setHasMoreBookings(nextPage.length >= OWNER_BOOKINGS_PAGE_SIZE);
    } catch {
      if (bookingsRequestGenRef.current !== reqGen) return;
      setBookingsError("دریافت رزروهای بیشتر با خطا مواجه شد.");
    } finally {
      if (bookingsRequestGenRef.current === reqGen) {
        setLoadingMoreBookings(false);
      }
    }
  }

  async function retryAddons() {
    setAddonsError(null);
    try {
      const addonList = await listVenueAddons(venueId);
      setAddons(addonList);
    } catch {
      setAddonsError("دریافت فهرست افزودنی‌ها با خطا مواجه شد.");
    }
  }

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(`/owner/venues/${venueId}`)}`);
      return;
    }
    if (!isOwnerRole) return;

    let active = true;

    async function loadDashboard() {
      let venueData: VenueOwnerOut;
      try {
        venueData = await getOwnerVenue(venueId);
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(`/owner/venues/${venueId}`)}`);
          return;
        }
        if (isForbiddenError(err)) {
          setForbidden(true);
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setNotFoundError(true);
          return;
        }
        setLoadError("دریافت اطلاعات مجموعه با خطا مواجه شد.");
        return;
      }

      if (!active) return;
      setVenue(venueData);
      setHoursDraft(buildOperatingHoursDraft(venueData.operating_hours ?? []));
      setLoadError(null);
      setForbidden(false);
      setNotFoundError(false);
      setLoadedVenueId(venueId);

      const [subRes, spacesRes, bookingsRes, addonsRes, plansRes, historyRes, paymentsRes] =
        await Promise.allSettled([
          getOwnerVenueSubscription(venueId),
          listOwnerVenueSpaces(venueId),
          listOwnerVenueBookings(venueId, { limit: OWNER_BOOKINGS_PAGE_SIZE, offset: 0 }),
          listVenueAddons(venueId),
          listSubscriptionPlans(),
          listVenueSubscriptionHistory(venueId),
          listVenueSubscriptionPayments(venueId),
        ]);

      if (!active) return;

      if (subRes.status === "fulfilled") {
        setSubscription(subRes.value);
        setSubscriptionError(null);
      } else {
        setSubscription(null);
        setSubscriptionError("دریافت اطلاعات اشتراک با خطا مواجه شد.");
      }

      if (plansRes.status === "fulfilled") {
        setSubscriptionPlans(plansRes.value);
        setPlansError(null);
      } else {
        setSubscriptionPlans([]);
        setPlansError("دریافت فهرست طرح‌های اشتراک با خطا مواجه شد.");
      }

      if (historyRes.status === "fulfilled") {
        setSubscriptionHistory(historyRes.value);
        setHistoryError(null);
      } else {
        setSubscriptionHistory([]);
        setHistoryError("دریافت سوابق اشتراک با خطا مواجه شد.");
      }

      if (paymentsRes.status === "fulfilled") {
        setSubscriptionPayments(paymentsRes.value);
        setPaymentsError(null);
      } else {
        setSubscriptionPayments([]);
        setPaymentsError("دریافت تراکنش‌های پرداخت اشتراک با خطا مواجه شد.");
      }

      if (spacesRes.status === "fulfilled") {
        setSpaces(spacesRes.value);
        setSpacesError(null);
        await fetchSpacePins(spacesRes.value);
      } else {
        setSpaces([]);
        setPins([]);
        setPinErrorsBySpaceId({});
        setSpacesError("دریافت فهرست فضاها با خطا مواجه شد.");
      }

      if (!active) return;

      if (bookingsRes.status === "fulfilled") {
        setBookings(bookingsRes.value);
        setHasMoreBookings(bookingsRes.value.length >= OWNER_BOOKINGS_PAGE_SIZE);
        setBookingsError(null);
      } else {
        setBookings([]);
        setHasMoreBookings(false);
        setBookingsError("دریافت فهرست رزروها با خطا مواجه شد.");
      }

      if (addonsRes.status === "fulfilled") {
        setAddons(addonsRes.value);
        setAddonsError(null);
      } else {
        setAddons([]);
        setAddonsError("دریافت فهرست افزودنی‌ها با خطا مواجه شد.");
      }
    }

    void loadDashboard();

    return () => {
      active = false;
    };
  }, [authLoading, user, isOwnerRole, venueId, router]);

  useEffect(() => {
    if (selectedPinId === null || !venue) return;
    let active = true;
    const reqKey = currentScheduleKey;

    Promise.all([
      listVenueSlots(venueId, { date: selectedDate, table_pin_id: selectedPinId }),
      listPinBlockedSlots(selectedPinId),
    ])
      .then(([slotsRes, blocksRes]) => {
        if (!active) return;
        setScheduleState({ key: reqKey, slots: slotsRes, blocks: blocksRes, fetchError: null });
      })
      .catch(() => {
        if (!active) return;
        setScheduleState({
          key: reqKey,
          slots: [],
          blocks: [],
          fetchError: "دریافت وضعیت اسلات‌های این روز با خطا مواجه شد.",
        });
      });

    return () => {
      active = false;
    };
  }, [selectedPinId, selectedDate, venue, venueId, currentScheduleKey]);

  function startEditPin(pin: TablePinOut) {
    setEditingPinId(pin.id);
    setEditFee(String(pin.reservation_fee_toman));
    setEditCapacity(String(pin.capacity));
    setEditSmoking(pin.is_smoking);
    setPinError(null);
    setPinSuccess(null);
  }

  async function handleSavePin(pinId: number) {
    const trimmedFee = editFee.trim();
    if (!/^\d+$/.test(trimmedFee)) {
      setPinError("هزینه رزرو را وارد کنید.");
      return;
    }
    const parsedFee = Number(trimmedFee);
    const parsedCapacity = Number(editCapacity);
    if (!Number.isInteger(parsedFee) || parsedFee < 0) {
      setPinError("هزینه رزرو باید عدد صحیح نامنفی باشد.");
      return;
    }
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1) {
      setPinError("ظرفیت میز باید حداقل ۱ نفر باشد.");
      return;
    }

    setSavingPin(true);
    setPinError(null);
    setPinSuccess(null);
    try {
      const updated = await updateTablePin(pinId, {
        reservation_fee_toman: parsedFee,
        capacity: parsedCapacity,
        is_smoking: editSmoking,
      });
      setPins((prev) => prev.map((p) => (p.id === pinId ? updated : p)));
      setEditingPinId(null);
      setPinSuccess(`تغییرات میز «${updated.table_number}» ذخیره شد.`);
    } catch {
      setPinError("ذخیره تغییرات میز با خطا مواجه شد.");
    } finally {
      setSavingPin(false);
    }
  }

  function startEditAddon(addon: DesignAddonOut) {
    setEditingAddonId(addon.id);
    setEditAddonTitle(addon.title);
    setEditAddonFee(String(addon.fee));
    setEditAddonActive(addon.is_active);
    setConfirmDeleteAddonId(null);
    setInUseAddonId(null);
    setAddonError(null);
    setAddonSuccess(null);
  }

  async function handleCreateAddon(e: React.FormEvent) {
    e.preventDefault();
    setAddonError(null);
    setAddonSuccess(null);
    const validation = validateAddonInput(newAddonTitle, newAddonFee);
    if (!validation.valid) {
      setAddonError(validation.error);
      return;
    }

    setCreatingAddon(true);
    try {
      let created = await createVenueAddon(venueId, {
        title: validation.title,
        fee: validation.fee,
        is_active: newAddonActive,
      });
      if (newAddonImageFile) {
        try {
          created = await uploadVenueAddonImage(venueId, created.id, newAddonImageFile);
        } catch (uploadErr) {
          const refreshedAfterCreate = await listVenueAddons(venueId).catch(() =>
            [...addons, created].sort((a, b) => a.title.localeCompare(b.title))
          );
          setAddons(refreshedAfterCreate);
          setNewAddonTitle("");
          setNewAddonFee("");
          setNewAddonActive(true);
          setNewAddonImageFile(null);
          setShowCreateAddon(false);
          setAddonError(
            mapAddonErrorToPersian(
              uploadErr,
              "upload",
              "افزودنی ایجاد شد اما بارگذاری تصویر با خطا مواجه شد."
            )
          );
          return;
        }
      }
      const refreshed = await listVenueAddons(venueId).catch(() =>
        [...addons, created].sort((a, b) => a.title.localeCompare(b.title))
      );
      setAddons(refreshed);
      setNewAddonTitle("");
      setNewAddonFee("");
      setNewAddonActive(true);
      setNewAddonImageFile(null);
      setShowCreateAddon(false);
      setAddonSuccess(`افزودنی «${created.title}» با موفقیت ایجاد شد.`);
    } catch (err) {
      setAddonError(mapAddonErrorToPersian(err, "create", "ایجاد افزودنی طراحی با خطا مواجه شد."));
    } finally {
      setCreatingAddon(false);
    }
  }

  async function handleUploadAddonImage(addon: DesignAddonOut, file: File) {
    setAddonError(null);
    setAddonSuccess(null);
    setUploadingAddonImageId(addon.id);
    try {
      const updated = await uploadVenueAddonImage(venueId, addon.id, file);
      setAddons((prev) => prev.map((a) => (a.id === addon.id ? updated : a)));
      setAddonSuccess(`تصویر افزودنی «${updated.title}» با موفقیت بارگذاری شد.`);
    } catch (err) {
      setAddonError(mapAddonErrorToPersian(err, "upload", "بارگذاری تصویر افزودنی با خطا مواجه شد."));
    } finally {
      setUploadingAddonImageId(null);
    }
  }

  async function handleSaveAddon(addonId: number) {
    setAddonError(null);
    setAddonSuccess(null);
    const validation = validateAddonInput(editAddonTitle, editAddonFee);
    if (!validation.valid) {
      setAddonError(validation.error);
      return;
    }

    setSavingAddon(true);
    try {
      const updated = await updateVenueAddon(venueId, addonId, {
        title: validation.title,
        fee: validation.fee,
        is_active: editAddonActive,
      });
      setAddons((prev) => prev.map((a) => (a.id === addonId ? updated : a)));
      setEditingAddonId(null);
      setInUseAddonId(null);
      setAddonSuccess(`تغییرات افزودنی «${updated.title}» ذخیره شد.`);
    } catch (err) {
      setAddonError(mapAddonErrorToPersian(err, "update", "ذخیره تغییرات افزودنی با خطا مواجه شد."));
    } finally {
      setSavingAddon(false);
    }
  }

  async function handleDeleteAddon(addon: DesignAddonOut) {
    setAddonError(null);
    setAddonSuccess(null);
    setInUseAddonId(null);
    setDeletingAddonId(addon.id);
    try {
      await deleteVenueAddon(venueId, addon.id);
      setAddons((prev) => prev.filter((a) => a.id !== addon.id));
      setConfirmDeleteAddonId(null);
      setAddonSuccess(`افزودنی «${addon.title}» حذف شد.`);
    } catch (err) {
      setConfirmDeleteAddonId(null);
      if (err instanceof ApiError && (err.status === 409 || err.errorCode === "ADDON_IN_USE")) {
        setInUseAddonId(addon.id);
      }
      setAddonError(mapAddonErrorToPersian(err, "delete", "حذف افزودنی طراحی با خطا مواجه شد."));
    } finally {
      setDeletingAddonId(null);
    }
  }

  async function handleDeactivateAddon(addon: DesignAddonOut) {
    setAddonError(null);
    setAddonSuccess(null);
    setSavingAddon(true);
    try {
      const updated = await updateVenueAddon(venueId, addon.id, {
        title: addon.title,
        fee: addon.fee,
        is_active: false,
      });
      setAddons((prev) => prev.map((a) => (a.id === addon.id ? updated : a)));
      setInUseAddonId(null);
      setAddonSuccess(`افزودنی «${updated.title}» غیرفعال شد.`);
    } catch (err) {
      setAddonError(mapAddonErrorToPersian(err, "deactivate", "غیرفعال‌سازی افزودنی با خطا مواجه شد."));
    } finally {
      setSavingAddon(false);
    }
  }

  async function handleBlockSlot(slotStartIso: string) {
    if (selectedPinId === null || !venue) return;
    setBlockError(null);
    setBlockSuccess(null);

    const validation = validateBlockedSlotInput(slotStartIso, venue.operating_hours);
    if (!validation.valid) {
      setBlockError(validation.error);
      return;
    }

    setMutatingBlockKey(slotStartIso);
    try {
      await createPinBlockedSlot(selectedPinId, {
        start_at: slotStartIso,
        reason: blockReason.trim(),
      });
      setBlockReason("");
      setBlockSuccess("اسلات انتخاب‌شده با موفقیت مسدود شد.");
      setScheduleRefreshNonce((prev) => prev + 1);
    } catch (err) {
      setBlockError(mapBlockSlotErrorToPersian(err));
    } finally {
      setMutatingBlockKey(null);
    }
  }

  async function handleUnblockSlot(blockId: number) {
    if (selectedPinId === null) return;
    setBlockError(null);
    setBlockSuccess(null);
    setMutatingBlockKey(`del-${blockId}`);
    try {
      await deleteBlockedSlot(blockId);
      setBlockSuccess("مسدودیت اسلات برداشته شد.");
      setScheduleRefreshNonce((prev) => prev + 1);
    } catch {
      setBlockError("حذف مسدودیت اسلات با خطا مواجه شد.");
    } finally {
      setMutatingBlockKey(null);
    }
  }

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        <div className="h-48 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
      </div>
    );
  }

  if (!isOwnerRole || forbidden) {
    return <OwnerForbidden />;
  }

  if (notFoundError) {
    return (
      <Card className="mx-auto max-w-lg bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">مجموعه یافت نشد</CardTitle>
        </CardHeader>
        <CardContent>
          <Link href="/owner" className={buttonVariants({ variant: "default" })}>
            بازگشت به فهرست مجموعه‌ها
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        <div className="h-48 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        <div className="h-48 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
      </div>
    );
  }

  if (loadError || !venue) {
    return (
      <Card className="mx-auto max-w-lg bg-red-100 text-red-950">
        <CardContent className="space-y-4 p-6">
          <p className="text-sm font-heading">{loadError ?? "بارگذاری داشبورد ناموفق بود."}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              onClick={() => {
                setLoadError(null);
                setLoadedVenueId(null);
              }}
            >
              تلاش دوباره
            </Button>
            <Link href="/owner" className={buttonVariants({ variant: "neutral" })}>
              بازگشت به پنل مالک
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  const subBadge = subscription ? getSubscriptionBadge(subscription) : null;
  const blockedByStartMs = new Map<number, BlockedSlotOut>();
  for (const b of blockedSlots) {
    blockedByStartMs.set(Date.parse(b.start_at), b);
  }
  const dayBlocks = blockedSlots.filter((b) => {
    const tehranDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tehran",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(b.start_at));
    return tehranDate === selectedDate;
  });

  async function handleSubmitForReview() {
    setSubmittingReview(true);
    setReviewError(null);
    setReviewSuccess(null);
    try {
      const updatedVenue = await submitVenueForReview(venueId);
      setVenue(updatedVenue);
      setReviewSuccess("مجموعه با موفقیت برای بررسی مدیر پلتفرم ارسال شد.");
    } catch (err) {
      setReviewError(mapReviewSubmitErrorToPersian(err));
      if (err instanceof ApiError && (err.status === 409 || err.errorCode === "VENUE_NOT_SUBMITTABLE")) {
        const refreshed = await getOwnerVenue(venueId).catch(() => null);
        if (refreshed) {
          setVenue(refreshed);
        }
      }
    } finally {
      setSubmittingReview(false);
    }
  }

  async function handleSaveVenueProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!venue) return;
    setVenueEditError(null);
    setVenueEditSuccess(null);

    const cleanedName = editVenueName.trim();
    const cleanedCity = editVenueCity.trim();
    const cleanedAddress = editVenueAddress.trim();
    if (!cleanedName || !cleanedCity || !cleanedAddress) {
      setVenueEditError("نام مجموعه، شهر و آدرس الزامی هستند.");
      return;
    }

    const parsedLeadHours = Number(editBookingLeadHours.trim());
    const parsedCancelHours = Number(editCancellationHours.trim());
    if (
      editBookingLeadPolicy === "HOURS_BEFORE" &&
      (!Number.isInteger(parsedLeadHours) || parsedLeadHours < 0 || parsedLeadHours > 168)
    ) {
      setVenueEditError("ساعت مهلت ثبت رزرو باید عددی صحیح بین ۰ تا ۱۶۸ باشد.");
      return;
    }
    if (
      editCancellationPolicy === "HOURS_BEFORE" &&
      (!Number.isInteger(parsedCancelHours) || parsedCancelHours < 0 || parsedCancelHours > 168)
    ) {
      setVenueEditError("ساعت مهلت لغو رزرو باید عددی صحیح بین ۰ تا ۱۶۸ باشد.");
      return;
    }

    setSavingVenue(true);
    try {
      const updated = await updateOwnerVenue(venue.id, {
        name: cleanedName,
        city: cleanedCity,
        venue_type: editVenueType,
        address: cleanedAddress,
        description: editVenueDescription.trim(),
        booking_lead_policy: editBookingLeadPolicy,
        booking_lead_hours:
          editBookingLeadPolicy === "HOURS_BEFORE"
            ? parsedLeadHours
            : (venue.booking_lead_hours ?? 12),
        cancellation_policy: editCancellationPolicy,
        cancellation_hours:
          editCancellationPolicy === "HOURS_BEFORE"
            ? parsedCancelHours
            : (venue.cancellation_hours ?? 12),
      });
      setVenue(updated);
      setEditingVenue(false);
      setVenueEditSuccess("مشخصات مجموعه با موفقیت به‌روزرسانی شد.");
    } catch (err) {
      setVenueEditError("ذخیره مشخصات مجموعه با خطا مواجه شد.");
    } finally {
      setSavingVenue(false);
    }
  }

  async function handleCreateSpace(e: React.FormEvent) {
    e.preventDefault();
    if (!venue) return;
    setCreateSpaceError(null);
    const cleanedName = newSpaceName.trim();
    if (!cleanedName) {
      setCreateSpaceError("نام فضا الزامی است.");
      return;
    }
    const orderNum = Number(newSpaceOrder.trim() || "0");
    if (!Number.isInteger(orderNum) || orderNum < 0) {
      setCreateSpaceError("ترتیب نمایش باید عدد صحیح نامنفی باشد.");
      return;
    }
    setCreatingSpace(true);
    try {
      const created = await createOwnerSpace(venue.id, {
        name: cleanedName,
        description: newSpaceDesc.trim(),
        display_order: orderNum,
      });
      setSpaces((prev) => [...prev, created]);
      setSpacesError(null);
      setNewSpaceName("");
      setNewSpaceDesc("");
      setNewSpaceOrder("0");
      setShowCreateSpace(false);
    } catch (err) {
      setCreateSpaceError("ثبت فضا با خطا مواجه شد.");
    } finally {
      setCreatingSpace(false);
    }
  }

  function updateOperatingHourDay(
    weekday: number,
    patch: Partial<OperatingHoursDayDraft>
  ) {
    setHoursDraft((prev) => {
      const current = prev[weekday] ?? { isOpen: false, openTime: "09:00", closeTime: "23:00" };
      return {
        ...prev,
        [weekday]: { ...current, ...patch },
      };
    });
    setHoursError(null);
    setHoursSuccess(null);
  }

  async function handleSaveOperatingHours(e: React.FormEvent) {
    e.preventDefault();
    if (!venue) return;
    setHoursError(null);
    setHoursSuccess(null);

    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
    const items: OperatingHoursItemIn[] = [];
    for (const { weekday, label } of WEEKDAYS_IR) {
      const day = hoursDraft[weekday];
      if (!day || !day.isOpen) continue;
      if (!timePattern.test(day.openTime) || !timePattern.test(day.closeTime)) {
        setHoursError(`ساعت شروع یا پایان روز ${label} معتبر نیست (قالب HH:MM).`);
        return;
      }
      items.push({
        weekday,
        open_time: day.openTime,
        close_time: day.closeTime,
      });
    }

    setSavingHours(true);
    try {
      const saved = await updateOwnerOperatingHours(venue.id, items);
      setVenue((prev) => (prev ? { ...prev, operating_hours: saved } : prev));
      setHoursDraft(buildOperatingHoursDraft(saved));
      setScheduleRefreshNonce((n) => n + 1);
      setHoursSuccess("ساعات کاری مجموعه با موفقیت ذخیره شد.");
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
        setHoursError("شما دسترسی لازم برای ویرایش ساعات کاری این مجموعه را ندارید.");
      } else if (err instanceof ApiError && err.status === 422) {
        setHoursError("اطلاعات ساعات کاری واردشده معتبر نیست؛ لطفاً زمان‌ها را بررسی کنید.");
      } else {
        setHoursError("ذخیره ساعات کاری با خطا مواجه شد.");
      }
    } finally {
      setSavingHours(false);
    }
  }

  async function handlePurchasePlan(plan: SubscriptionPlanOut) {
    if (!venue || !venue.is_approved || purchaseInFlightRef.current) return;
    purchaseInFlightRef.current = true;
    setPurchasingPlanId(plan.id);
    setPurchaseError(null);
    setPurchaseSuccess(null);

    try {
      if (
        purchaseIdempotencyRef.current?.venueId !== venueId ||
        purchaseIdempotencyRef.current?.planId !== plan.id
      ) {
        purchaseIdempotencyRef.current = {
          venueId,
          planId: plan.id,
          key: generateSubscriptionIdempotencyKey(venueId, plan.id),
        };
      }
      const callbackUrl = `${window.location.origin}/owner/subscriptions/callback?venue_id=${venueId}`;
      const res = await initiateSubscriptionPayment({
        venue_id: venueId,
        plan_id: plan.id,
        idempotency_key: purchaseIdempotencyRef.current.key,
        callback_url: callbackUrl,
      });

      if (res.activated_immediately) {
        purchaseIdempotencyRef.current = null;
        setPurchaseSuccess(`اشتراک «${plan.name}» با موفقیت فعال شد.`);
        await refreshSubscriptionSection();
        return;
      }

      if (!res.redirect_url) {
        purchaseIdempotencyRef.current = null;
        setPurchaseError("دریافت آدرس درگاه پرداخت با خطا مواجه شد؛ لطفاً دوباره تلاش کنید.");
        return;
      }

      window.location.assign(res.redirect_url);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === "PAYMENT_ALREADY_PROCESSED") {
        purchaseIdempotencyRef.current = null;
      }
      setPurchaseError(mapSubscriptionErrorToPersian(err));
    } finally {
      setPurchasingPlanId(null);
      purchaseInFlightRef.current = false;
    }
  }

  const claimedPlanIds = new Set(subscriptionHistory.map((item) => item.plan_id));
  const historyMayBeTruncated = subscriptionHistory.length >= 50;

  const reviewBadge = getReviewStatusBadge(venue.review_status);
  const hasReadyPanorama = spaces.some((s) => s.panorama_status === "READY");
  const hasActivePin = pins.some((p) => p.is_active);
  const showSetupChecklist = venue.review_status === "DRAFT" || venue.review_status === "REJECTED";
  const hasActiveBookingFilters = Boolean(bookingStatusFilter || bookingFromDate || bookingToDate);
  const bookingDateRangeError =
    bookingFromDate && bookingToDate && bookingFromDate > bookingToDate
      ? "بازه تاریخ معتبر نیست؛ «از تاریخ» نمی‌تواند بعد از «تا تاریخ» باشد."
      : null;

  return (
    <section className="space-y-8">
      {/* Breadcrumb + Quick Jump */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-secondary-background px-4 py-2.5 shadow-shadow">
        <nav aria-label="مسیر صفحه" className="flex flex-wrap items-center gap-1.5 text-xs font-heading">
          <Link href="/owner" className="underline hover:opacity-75">
            پنل کافه‌دار
          </Link>
          <span className="text-foreground/60">/</span>
          <span aria-current="page">داشبورد مجموعه</span>
        </nav>

        <div className="flex flex-wrap items-center gap-1.5 text-xs font-heading">
          <a href="#section-bookings" className="rounded-base border border-border bg-main/40 px-2.5 py-1 hover:bg-main">
            رزروها ({bookings.length})
          </a>
          <a href="#section-status" className="rounded-base border border-border bg-background px-2.5 py-1 hover:bg-main">
            وضعیت و اشتراک
          </a>
          <a href="#section-spaces" className="rounded-base border border-border bg-background px-2.5 py-1 hover:bg-main">
            فضاها و ۳۶۰° ({spaces.length})
          </a>
          <a href="#section-pins" className="rounded-base border border-border bg-background px-2.5 py-1 hover:bg-main">
            میزها ({pins.length})
          </a>
          <a href="#section-addons" className="rounded-base border border-border bg-background px-2.5 py-1 hover:bg-main">
            افزودنی‌ها ({addons.length})
          </a>
          <a href="#section-hours" className="rounded-base border border-border bg-background px-2.5 py-1 hover:bg-main">
            ساعات کاری
          </a>
          <a href="#section-blocks" className="rounded-base border border-border bg-background px-2.5 py-1 hover:bg-main">
            مسدودیت‌ها
          </a>
        </div>
      </div>

      {/* Header */}
      <Card className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-start justify-between gap-4 sm:flex-row">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-2xl">
                <bdi>{venue.name}</bdi>
              </CardTitle>
              <Badge variant="default" className="bg-stone-200 text-foreground">
                {getVenueTypeLabel(venue.venue_type)}
              </Badge>
              <Badge variant="default" className={`${reviewBadge.toneClass} font-heading`}>
                {reviewBadge.label}
              </Badge>
            </div>
            <CardDescription className="text-foreground/80">
              {venue.city}، {venue.address}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="neutral"
              size="sm"
              onClick={() => {
                if (!editingVenue) {
                  setEditVenueName(venue.name);
                  setEditVenueCity(venue.city);
                  setEditVenueType(venue.venue_type || "CAFE");
                  setEditVenueAddress(venue.address);
                  setEditVenueDescription(venue.description ?? "");
                  setEditBookingLeadPolicy(venue.booking_lead_policy ?? "HOURS_BEFORE");
                  setEditBookingLeadHours(String(venue.booking_lead_hours ?? 12));
                  setEditCancellationPolicy(venue.cancellation_policy ?? "HOURS_BEFORE");
                  setEditCancellationHours(String(venue.cancellation_hours ?? 12));
                  setVenueEditError(null);
                }
                setEditingVenue((prev) => !prev);
              }}
            >
              {editingVenue ? "بستن ویرایش مشخصات" : "ویرایش مشخصات مجموعه"}
            </Button>
            <Link href="/owner" className={buttonVariants({ variant: "neutral", size: "sm" })}>
              بازگشت به مجموعه‌های من
            </Link>
          </div>
        </CardHeader>

        {venueEditSuccess || editingVenue ? (
          <CardContent className="space-y-4">
            {venueEditSuccess ? (
              <Alert role="status" className="bg-main/30 text-xs">
                <AlertDescription>{venueEditSuccess}</AlertDescription>
              </Alert>
            ) : null}

            {editingVenue ? (
              <form
                onSubmit={(e) => void handleSaveVenueProfile(e)}
                className="space-y-3 rounded-base border-2 border-border bg-background p-4"
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="edit-venue-name" className="text-xs">
                      نام مجموعه
                    </Label>
                    <Input
                      id="edit-venue-name"
                      value={editVenueName}
                      onChange={(e) => setEditVenueName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="edit-venue-city" className="text-xs">
                      شهر
                    </Label>
                    <CityCombobox
                      id="edit-venue-city"
                      value={editVenueCity}
                      onChange={setEditVenueCity}
                      placeholder="تهران"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="edit-venue-type" className="text-xs">
                      نوع مجموعه
                    </Label>
                    <Select
                      value={editVenueType}
                      onValueChange={(value) => setEditVenueType(value ?? "CAFE")}
                    >
                      <SelectTrigger id="edit-venue-type" aria-label="نوع مجموعه" className="w-full">
                        <SelectValue>{getVenueTypeLabel(editVenueType)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="CAFE">کافه</SelectItem>
                        <SelectItem value="RESTAURANT">رستوران</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-venue-address" className="text-xs">
                    آدرس
                  </Label>
                  <Input
                    id="edit-venue-address"
                    value={editVenueAddress}
                    onChange={(e) => setEditVenueAddress(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-venue-description" className="text-xs">
                    توضیحات
                  </Label>
                  <Textarea
                    id="edit-venue-description"
                    rows={2}
                    value={editVenueDescription}
                    onChange={(e) => setEditVenueDescription(e.target.value)}
                  />
                </div>
                <div className="grid gap-3 rounded-base border-2 border-border/50 bg-secondary-background/50 p-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="edit-booking-lead-policy" className="text-xs font-heading">
                      قانون مهلت ثبت رزرو
                    </Label>
                    <Select
                      value={editBookingLeadPolicy}
                      onValueChange={(value) =>
                        setEditBookingLeadPolicy(
                          value === "PREVIOUS_MIDNIGHT" ? "PREVIOUS_MIDNIGHT" : "HOURS_BEFORE"
                        )
                      }
                    >
                      <SelectTrigger
                        id="edit-booking-lead-policy"
                        aria-label="قانون مهلت ثبت رزرو"
                        className="w-full"
                      >
                        <SelectValue>
                          {editBookingLeadPolicy === "PREVIOUS_MIDNIGHT"
                            ? "تا نیمه‌شب روز قبل از رزرو (۰۰:۰۰)"
                            : "چند ساعت قبل از شروع اسلات"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="HOURS_BEFORE">چند ساعت قبل از شروع اسلات</SelectItem>
                        <SelectItem value="PREVIOUS_MIDNIGHT">
                          تا نیمه‌شب روز قبل از رزرو (۰۰:۰۰)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {editBookingLeadPolicy === "HOURS_BEFORE" ? (
                      <div className="space-y-1">
                        <Label htmlFor="edit-booking-lead-hours" className="text-xs">
                          حداقل ساعت قبل از شروع (۰ تا ۱۶۸)
                        </Label>
                        <Input
                          id="edit-booking-lead-hours"
                          type="number"
                          min={0}
                          max={168}
                          value={editBookingLeadHours}
                          onChange={(e) => setEditBookingLeadHours(e.target.value)}
                        />
                      </div>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="edit-cancellation-policy" className="text-xs font-heading">
                      قانون مهلت لغو رایگان رزرو
                    </Label>
                    <Select
                      value={editCancellationPolicy}
                      onValueChange={(value) =>
                        setEditCancellationPolicy(
                          value === "PREVIOUS_MIDNIGHT" ? "PREVIOUS_MIDNIGHT" : "HOURS_BEFORE"
                        )
                      }
                    >
                      <SelectTrigger
                        id="edit-cancellation-policy"
                        aria-label="قانون مهلت لغو رایگان رزرو"
                        className="w-full"
                      >
                        <SelectValue>
                          {editCancellationPolicy === "PREVIOUS_MIDNIGHT"
                            ? "تا نیمه‌شب روز قبل از رزرو (۰۰:۰۰)"
                            : "چند ساعت قبل از شروع اسلات"}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="HOURS_BEFORE">چند ساعت قبل از شروع اسلات</SelectItem>
                        <SelectItem value="PREVIOUS_MIDNIGHT">
                          تا نیمه‌شب روز قبل از رزرو (۰۰:۰۰)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    {editCancellationPolicy === "HOURS_BEFORE" ? (
                      <div className="space-y-1">
                        <Label htmlFor="edit-cancellation-hours" className="text-xs">
                          حداقل ساعت قبل از شروع (۰ تا ۱۶۸)
                        </Label>
                        <Input
                          id="edit-cancellation-hours"
                          type="number"
                          min={0}
                          max={168}
                          value={editCancellationHours}
                          onChange={(e) => setEditCancellationHours(e.target.value)}
                        />
                      </div>
                    ) : null}
                  </div>
                </div>
                {venueEditError ? (
                  <Alert className="bg-red-100 text-xs text-red-950">
                    <AlertDescription>{venueEditError}</AlertDescription>
                  </Alert>
                ) : null}
                <div className="flex items-center gap-2">
                  <Button type="submit" size="sm" disabled={savingVenue}>
                    {savingVenue ? "در حال ذخیره..." : "ذخیره تغییرات مجموعه"}
                  </Button>
                </div>
              </form>
            ) : null}
          </CardContent>
        ) : null}
      </Card>

      {/* (e) Bookings Overview — Primary Operational Section */}
      <Card id="section-bookings" className="border-2 border-border bg-secondary-background pt-0">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border bg-main/20 py-5 sm:flex-row">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarCheck className="size-5 text-foreground" strokeWidth={1.75} />
              <CardTitle className="text-xl">نمای کلی رزروها</CardTitle>
              <Badge variant="default" className="bg-background font-heading tabular-nums">
                {bookingsSummary.total}
                {hasMoreBookings ? "+" : ""} رزرو
              </Badge>
            </div>
            <CardDescription className="text-foreground/80">
              مشاهده و فیلتر رزروهای میزهای مجموعه بر اساس بازه تاریخ و وضعیت پرداخت
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="neutral"
            size="sm"
            disabled={loadingBookingsFilter}
            onClick={() => void retryBookings()}
            className="gap-1.5"
          >
            <RefreshCw className={`size-4 ${loadingBookingsFilter ? "animate-spin" : ""}`} strokeWidth={1.5} />
            {loadingBookingsFilter ? "در حال به‌روزرسانی..." : "به‌روزرسانی"}
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Summary Data Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-base border-2 border-border bg-background p-3">
              <div className="text-xs text-foreground/75">کل رزروهای فهرست</div>
              <div className="mt-1 text-lg font-heading tabular-nums">
                {bookingsSummary.total}
                {hasMoreBookings ? "+" : ""}
              </div>
            </div>
            <div className="rounded-base border-2 border-border bg-main/25 p-3">
              <div className="text-xs text-foreground/75">رزروهای تایید شده</div>
              <div className="mt-1 text-lg font-heading tabular-nums">{bookingsSummary.confirmed}</div>
            </div>
            <div className="rounded-base border-2 border-border bg-amber-100 p-3">
              <div className="text-xs text-foreground/75">رزروهای در انتظار پرداخت</div>
              <div className="mt-1 text-lg font-heading tabular-nums">
                {bookingsSummary.pendingPayment}
              </div>
            </div>
            <div className="rounded-base border-2 border-border bg-background p-3">
              <div className="text-xs text-foreground/75">
                جمع پرداخت حضوری (تایید و تکمیل){hasMoreBookings ? " — ۵۰ رزروی اول" : ""}
              </div>
              <div className="mt-1 text-lg font-heading tabular-nums">
                {formatToman(bookingsSummary.inPersonTotalToman)}
                {hasMoreBookings ? "+" : ""}
              </div>
            </div>
          </div>

          {/* Date & Status Filters */}
          <div
            role="region"
            aria-label="فیلترهای رزروها"
            className="flex flex-wrap items-end gap-3 rounded-base border-2 border-border bg-background p-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="owner-bookings-status-filter" className="text-xs">
                وضعیت رزرو
              </Label>
              <Select
                value={bookingStatusFilter || "all"}
                onValueChange={(val) =>
                  handleBookingStatusChange(!val || val === "all" ? "" : val)
                }
              >
                <SelectTrigger
                  id="owner-bookings-status-filter"
                  aria-label="فیلتر وضعیت رزرو"
                  className="min-w-[170px]"
                >
                  <SelectValue>
                    {bookingStatusFilter
                      ? getBookingStatusLabel(bookingStatusFilter)
                      : "همه وضعیت‌ها"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">همه وضعیت‌ها</SelectItem>
                  {BOOKING_STATUS_OPTIONS.map((statusCode) => (
                    <SelectItem key={statusCode} value={statusCode}>
                      {getBookingStatusLabel(statusCode)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="owner-bookings-from-date" className="text-xs">
                از تاریخ
              </Label>
              <JalaliDatePicker
                id="owner-bookings-from-date"
                ariaLabel="از تاریخ رزرو"
                value={bookingFromDate}
                onChange={handleBookingFromDateChange}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="owner-bookings-to-date" className="text-xs">
                تا تاریخ
              </Label>
              <JalaliDatePicker
                id="owner-bookings-to-date"
                ariaLabel="تا تاریخ رزرو"
                value={bookingToDate}
                onChange={handleBookingToDateChange}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="neutral"
                size="sm"
                onClick={handleSelectTodayBookings}
              >
                رزروهای امروز
              </Button>
              {hasActiveBookingFilters ? (
                <Button
                  type="button"
                  variant="neutral"
                  size="sm"
                  onClick={handleResetBookingFilters}
                  className="gap-1.5 bg-red-100 text-red-950"
                >
                  <FilterX className="size-4" strokeWidth={1.5} />
                  پاک کردن فیلترها
                </Button>
              ) : null}
            </div>
          </div>

          {bookingDateRangeError ? (
            <Alert className="bg-red-100 p-3 text-xs text-red-950">
              <AlertDescription>{bookingDateRangeError}</AlertDescription>
            </Alert>
          ) : null}

          {bookingsError ? (
            <Alert className="flex flex-wrap items-center justify-between gap-2 bg-red-100 p-3 text-xs text-red-950">
              <AlertDescription>{bookingsError}</AlertDescription>
              <Button
                type="button"
                variant="neutral"
                size="xs"
                onClick={() => void retryBookings()}
              >
                تلاش مجدد رزروها
              </Button>
            </Alert>
          ) : loadingBookingsFilter ? (
            <p className="text-sm font-heading text-foreground/75">در حال بارگذاری رزروها...</p>
          ) : bookings.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-background p-4">
              <p className="text-sm text-foreground/75">
                {hasActiveBookingFilters
                  ? "رزروی با فیلترهای انتخاب‌شده یافت نشد."
                  : "هنوز رزروی برای این مجموعه ثبت نشده است."}
              </p>
              {hasActiveBookingFilters ? (
                <Button
                  type="button"
                  variant="neutral"
                  size="xs"
                  onClick={handleResetBookingFilters}
                >
                  نمایش همه رزروها
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <Table>
                <TableHeader>
                  <TableRow className="bg-main/25">
                    <TableHead>شناسه</TableHead>
                    <TableHead>وضعیت</TableHead>
                    <TableHead>میز</TableHead>
                    <TableHead>تاریخ و ساعت</TableHead>
                    <TableHead>پرداخت آنلاین</TableHead>
                    <TableHead>پرداخت حضوری</TableHead>
                    <TableHead>شماره مشتری</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bookings.map((b) => {
                    const statusBadge = getBookingStatusBadge(b.status);
                    return (
                      <TableRow key={b.booking_id} className="bg-secondary-background">
                        <TableCell className="font-heading">#{b.booking_id}</TableCell>
                        <TableCell>
                          <Badge variant="default" className={statusBadge.toneClass}>
                            {statusBadge.label}
                          </Badge>
                        </TableCell>
                        <TableCell>{b.table_number}</TableCell>
                        <TableCell className="text-xs tabular-nums">
                          {b.start_jalali || formatJalaliDate(b.start_at, { includeTime: true })}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {formatToman(b.amount_online_toman)}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {formatToman(b.amount_in_person_toman)}
                        </TableCell>
                        <TableCell className="text-xs font-mono" dir="ltr">
                          {b.customer_phone ?? formatMaskedPhone(b.customer_phone_masked)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-border pt-3 text-xs">
                <span className="font-heading">نمایش {bookings.length} رزرو</span>
                {hasMoreBookings ? (
                  <Button
                    type="button"
                    variant="neutral"
                    size="xs"
                    disabled={loadingMoreBookings}
                    onClick={() => void handleLoadMoreBookings()}
                  >
                    {loadingMoreBookings ? "در حال بارگذاری..." : "نمایش بیشتر"}
                  </Button>
                ) : null}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Review Status Panel */}
      <Card id="section-status" className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
          <CardTitle className="text-lg">وضعیت بررسی مجموعه</CardTitle>
          {venue.review_status === "DRAFT" || venue.review_status === "REJECTED" ? (
            <Button
              type="button"
              size="sm"
              disabled={submittingReview}
              onClick={() => void handleSubmitForReview()}
            >
              {submittingReview
                ? "در حال ارسال..."
                : venue.review_status === "REJECTED"
                  ? "ارسال دوباره برای بررسی"
                  : "ارسال برای بررسی"}
            </Button>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-3">
          {reviewError ? (
            <Alert className="bg-red-100 p-3 text-xs text-red-950">
              <AlertDescription>{reviewError}</AlertDescription>
            </Alert>
          ) : null}
          {reviewSuccess ? (
            <Alert role="status" className="bg-main/30 p-3 text-xs">
              <AlertDescription>{reviewSuccess}</AlertDescription>
            </Alert>
          ) : null}

          {venue.review_status === "DRAFT" ? (
            <p className="text-sm text-foreground/85">
              این مجموعه در حالت پیش‌نویس قرار دارد و هنوز برای بررسی مدیر ارسال نشده است.
            </p>
          ) : null}

          {venue.review_status === "PENDING_REVIEW" ? (
            <div className="space-y-1 rounded-base border-2 border-border bg-amber-100 p-3 text-sm text-amber-950">
              <p className="font-heading">مجموعه شما ارسال شده و در انتظار بررسی مدیر پلتفرم است.</p>
              {venue.submitted_for_review_at ? (
                <p className="text-xs">
                  زمان ارسال:{" "}
                  {formatJalaliDate(venue.submitted_for_review_at, { includeTime: true })}
                </p>
              ) : null}
            </div>
          ) : null}

          {venue.review_status === "APPROVED" ? (
            <p className="text-sm font-heading text-emerald-900">
              مجموعه شما توسط مدیر پلتفرم تایید شده است.
            </p>
          ) : null}

          {venue.review_status === "REJECTED" ? (
            <div className="space-y-2 text-sm">
              <p className="font-heading text-red-900">
                درخواست بررسی مجموعه رد شده است. پس از اصلاح موارد زیر می‌توانید دوباره ارسال
                کنید.
              </p>
              {venue.rejection_reason ? (
                <div className="rounded-base border-2 border-border bg-red-100 p-3 text-xs text-red-950">
                  <div className="mb-1 font-heading">دلیل رد:</div>
                  <p className="whitespace-pre-wrap">{venue.rejection_reason}</p>
                </div>
              ) : null}
              {venue.submitted_for_review_at ? (
                <p className="text-xs text-foreground/75">
                  زمان آخرین ارسال:{" "}
                  {formatJalaliDate(venue.submitted_for_review_at, { includeTime: true })}
                </p>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* (d) Subscription Management, Purchase & History */}
      <Card id="section-subscription" className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">مدیریت و خرید اشتراک</CardTitle>
          <CardDescription>
            وضعیت اشتراک فعلی مجموعه، خرید یا تمدید طرح‌های اشتراک و تاریخچه فعال‌سازی‌ها
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {subscription && subBadge ? (
            <div className="grid gap-3 text-sm sm:grid-cols-4">
              <div className="rounded-base border-2 border-border bg-background p-3">
                <div className="text-xs text-foreground/75">وضعیت</div>
                <div className="mt-1 font-heading">{subBadge.label}</div>
              </div>
              <div className="rounded-base border-2 border-border bg-background p-3">
                <div className="text-xs text-foreground/75">طرح</div>
                <div className="mt-1 font-heading">{subscription.plan_name ?? "بدون طرح"}</div>
              </div>
              <div className="rounded-base border-2 border-border bg-background p-3">
                <div className="text-xs text-foreground/75">روزهای باقی‌مانده</div>
                <div className="mt-1 font-heading">{subBadge.detail}</div>
              </div>
              <div className="rounded-base border-2 border-border bg-background p-3">
                <div className="text-xs text-foreground/75">تاریخ انقضا</div>
                <div className="mt-1 font-heading">{subscription.jalali_expires_at ?? "—"}</div>
              </div>
            </div>
          ) : subscriptionError ? (
            <Alert className="flex flex-wrap items-center justify-between gap-2 bg-red-100 text-red-950">
              <AlertDescription>اطلاعات اشتراک در دسترس نیست.</AlertDescription>
              <Button
                type="button"
                variant="neutral"
                size="xs"
                onClick={() => void retrySubscription()}
              >
                تلاش مجدد
              </Button>
            </Alert>
          ) : (
            <p className="text-sm text-foreground/70">اطلاعات اشتراک در دسترس نیست.</p>
          )}

          {!venue.is_approved ? (
            <Alert className="bg-amber-100 text-xs text-amber-950">
              <AlertDescription>
                این مجموعه هنوز توسط مدیر پلتفرم تایید نشده است؛ پس از تایید مجموعه می‌توانید اشتراک
                تهیه یا فعال کنید.
              </AlertDescription>
            </Alert>
          ) : null}

          {purchaseError ? (
            <Alert className="bg-red-100 p-3 text-xs text-red-950">
              <AlertDescription>{purchaseError}</AlertDescription>
            </Alert>
          ) : null}

          {purchaseSuccess ? (
            <Alert role="status" className="bg-main/30 p-3 text-xs">
              <AlertDescription>{purchaseSuccess}</AlertDescription>
            </Alert>
          ) : null}

          {/* Available Subscription Plans */}
          <div className="space-y-3">
            <h3 className="text-sm font-heading">طرح‌های اشتراک قابل خرید</h3>
            {plansError ? (
              <Alert className="flex flex-wrap items-center justify-between gap-2 bg-red-100 p-3 text-xs text-red-950">
                <AlertDescription>{plansError}</AlertDescription>
                <Button
                  type="button"
                  variant="neutral"
                  size="xs"
                  onClick={() => void retrySubscriptionPlans()}
                >
                  تلاش مجدد طرح‌ها
                </Button>
              </Alert>
            ) : subscriptionPlans.length === 0 ? (
              <p className="text-sm text-foreground/70">
                در حال حاضر طرح اشتراکی برای خرید فعال نیست.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {subscriptionPlans.map((plan) => {
                  const isZeroPlan = plan.price_toman === 0;
                  const isZeroClaimed = isZeroPlan && claimedPlanIds.has(plan.id);
                  const isZeroStatusUnknown =
                    isZeroPlan && !isZeroClaimed && (historyError !== null || historyMayBeTruncated);
                  const isPurchasingThis = purchasingPlanId === plan.id;
                  const isDisabled =
                    !venue.is_approved ||
                    isZeroClaimed ||
                    isZeroStatusUnknown ||
                    purchasingPlanId !== null;
                  const actionLabel = isPurchasingThis
                    ? "در حال پردازش..."
                    : isZeroClaimed
                      ? "قبلاً استفاده شده"
                      : isZeroStatusUnknown
                        ? historyError !== null
                          ? "وضعیت سوابق نامشخص"
                          : "در دسترس نیست (سوابق بیش از ۵۰ مورد)"
                        : isZeroPlan
                          ? "فعال‌سازی رایگان"
                          : subscription?.is_active
                            ? "تمدید اشتراک"
                            : "خرید اشتراک";

                  return (
                    <div
                      key={plan.id}
                      className="flex flex-col justify-between gap-3 rounded-base border-2 border-border bg-background p-4 shadow-shadow"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-heading text-sm">{plan.name}</span>
                          <Badge variant="neutral" className="text-xs tabular-nums">
                            {plan.duration_days} روز
                          </Badge>
                        </div>
                        <div className="text-base font-heading tabular-nums">
                          {isZeroPlan ? "رایگان" : formatToman(plan.price_toman)}
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={isZeroClaimed || isZeroStatusUnknown ? "neutral" : "default"}
                        disabled={isDisabled}
                        onClick={() => void handlePurchasePlan(plan)}
                      >
                        {actionLabel}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Subscription History & Payments Tabs */}
          <div className="space-y-3 border-t-2 border-border pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant={subscriptionTab === "history" ? "default" : "neutral"}
                onClick={() => setSubscriptionTab("history")}
              >
                سوابق اشتراک ({subscriptionHistory.length}
                {subscriptionHistory.length >= 50 ? " — ۵۰ مورد اخیر" : ""})
              </Button>
              <Button
                type="button"
                size="xs"
                variant={subscriptionTab === "payments" ? "default" : "neutral"}
                onClick={() => setSubscriptionTab("payments")}
              >
                تراکنش‌های پرداخت ({subscriptionPayments.length})
              </Button>
            </div>

            {subscriptionTab === "history" ? (
              historyError ? (
                <Alert className="flex flex-wrap items-center justify-between gap-2 bg-red-100 p-3 text-xs text-red-950">
                  <AlertDescription>{historyError}</AlertDescription>
                  <Button
                    type="button"
                    variant="neutral"
                    size="xs"
                    onClick={() => void retrySubscriptionHistory()}
                  >
                    تلاش مجدد سوابق
                  </Button>
                </Alert>
              ) : subscriptionHistory.length === 0 ? (
                <p className="text-sm text-foreground/70">
                  هنوز سابقه اشتراکی برای این مجموعه ثبت نشده است.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-main/25">
                      <TableHead>طرح</TableHead>
                      <TableHead>روش</TableHead>
                      <TableHead>مبلغ پرداختی</TableHead>
                      <TableHead>تاریخ شروع</TableHead>
                      <TableHead>تاریخ انقضا</TableHead>
                      <TableHead>وضعیت</TableHead>
                      <TableHead>توضیحات / کد پیگیری</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {subscriptionHistory.map((item) => {
                      const windowStatus = getSubscriptionWindowStatus(item);
                      return (
                        <TableRow key={item.id} className="bg-secondary-background">
                          <TableCell className="font-heading">{item.plan_name}</TableCell>
                          <TableCell className="text-xs">
                            {getSubscriptionSourceLabel(item.source)}
                          </TableCell>
                          <TableCell className="tabular-nums">
                            {item.amount_paid_toman === 0
                              ? "رایگان"
                              : formatToman(item.amount_paid_toman)}
                          </TableCell>
                          <TableCell className="text-xs">{item.jalali_starts_at}</TableCell>
                          <TableCell className="text-xs">{item.jalali_expires_at}</TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                windowStatus.isActive || windowStatus.isUpcoming
                                  ? "default"
                                  : "neutral"
                              }
                              className={
                                windowStatus.isActive
                                  ? "bg-main font-heading"
                                  : windowStatus.isUpcoming
                                    ? "bg-amber-300 text-foreground font-heading"
                                    : ""
                              }
                            >
                              {windowStatus.label}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs">
                            {item.tracking_code ? (
                              <bdi dir="ltr" className="font-mono">
                                {item.tracking_code}
                              </bdi>
                            ) : (
                              getSubscriptionHistoryNoteLabel(item.note)
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )
            ) : paymentsError ? (
              <Alert className="flex flex-wrap items-center justify-between gap-2 bg-red-100 p-3 text-xs text-red-950">
                <AlertDescription>{paymentsError}</AlertDescription>
                <Button
                  type="button"
                  variant="neutral"
                  size="xs"
                  onClick={() => void retrySubscriptionPayments()}
                >
                  تلاش مجدد تراکنش‌ها
                </Button>
              </Alert>
            ) : subscriptionPayments.length === 0 ? (
              <p className="text-sm text-foreground/70">
                هنوز تراکنش پرداخت اشتراکی ثبت نشده است.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-main/25">
                    <TableHead>طرح</TableHead>
                    <TableHead>مبلغ</TableHead>
                    <TableHead>وضعیت</TableHead>
                    <TableHead>روش / درگاه</TableHead>
                    <TableHead>کد پیگیری</TableHead>
                    <TableHead>تاریخ</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {subscriptionPayments.map((payment) => (
                    <TableRow key={payment.id} className="bg-secondary-background">
                      <TableCell className="font-heading">{payment.plan_name}</TableCell>
                      <TableCell className="tabular-nums">
                        {payment.amount_toman === 0
                          ? "رایگان"
                          : formatToman(payment.amount_toman)}
                      </TableCell>
                      <TableCell className="text-xs font-heading">
                        {getSubscriptionPaymentStatusLabel(payment.status)}
                      </TableCell>
                      <TableCell className="text-xs">
                        {payment.provider_name === "direct"
                          ? "فعال‌سازی مستقیم"
                          : payment.provider_name}
                      </TableCell>
                      <TableCell className="text-xs">
                        {payment.tracking_code ? (
                          <bdi dir="ltr" className="font-mono">
                            {payment.tracking_code}
                          </bdi>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-foreground/75">
                        {formatJalaliDate(payment.created_at, { includeTime: true })}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </CardContent>
      </Card>

      {showSetupChecklist ? (
        <Card className="bg-background">
          <CardHeader>
            <CardTitle className="text-base">مسیر آماده‌سازی مجموعه برای انتشار</CardTitle>
            <CardDescription>
              پیش از ارسال نهایی برای بررسی مدیر پلتفرم، این مراحل را تکمیل کنید:
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3 text-xs">
            <div className="rounded-base border-2 border-border bg-main/30 p-3">
              <div className="font-heading">۱. ثبت مشخصات مجموعه ✓</div>
              <p className="mt-1 text-foreground/80">نام، شهر و آدرس مجموعه ثبت شده است.</p>
            </div>
            <div
              className={`rounded-base border-2 border-border p-3 ${
                hasReadyPanorama ? "bg-main/30" : "bg-secondary-background"
              }`}
            >
              <div className="font-heading">
                ۲. فضا و تصویر ۳۶۰° {hasReadyPanorama ? "✓" : "(در انتظار تکمیل)"}
              </div>
              <p className="mt-1 text-foreground/80">
                حداقل یک فضا بسازید و تصویر ۳۶۰ درجه بارگذاری کنید.
              </p>
              {!hasReadyPanorama ? (
                <a href="#section-spaces" className="mt-2 inline-block font-heading underline">
                  رفتن به بخش فضاها
                </a>
              ) : null}
            </div>
            <div
              className={`rounded-base border-2 border-border p-3 ${
                hasActivePin ? "bg-main/30" : "bg-secondary-background"
              }`}
            >
              <div className="font-heading">
                ۳. ثبت پین میزها {hasActivePin ? "✓" : "(در انتظار تکمیل)"}
              </div>
              <p className="mt-1 text-foreground/80">
                میزها را داخل استودیوی ۳۶۰° علامت‌گذاری و قیمت‌گذاری کنید.
              </p>
              {spaces[0] && !hasActivePin ? (
                <Link
                  href={`/owner/venues/${venue.id}/spaces/${spaces[0].id}`}
                  className="mt-2 inline-block font-heading underline"
                >
                  ورود به استودیوی {spaces[0].name}
                </Link>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* (a) Spaces & Panorama Status */}
      <Card id="section-spaces" className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
          <CardTitle className="text-lg">فضاها و وضعیت پانوراما ۳۶۰ درجه</CardTitle>
          <Button
            type="button"
            size="sm"
            variant={showCreateSpace ? "neutral" : "default"}
            onClick={() => {
              setShowCreateSpace((prev) => !prev);
              setCreateSpaceError(null);
            }}
          >
            {showCreateSpace ? "انصراف" : "افزودن فضا"}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {showCreateSpace ? (
            <form
              onSubmit={(e) => void handleCreateSpace(e)}
              className="space-y-3 rounded-base border-2 border-border bg-background p-4"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="new-space-name" className="text-xs">
                    نام فضا
                  </Label>
                  <Input
                    id="new-space-name"
                    value={newSpaceName}
                    onChange={(e) => setNewSpaceName(e.target.value)}
                    placeholder="مثلاً تراس یا سالن اصلی"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="new-space-order" className="text-xs">
                    ترتیب نمایش
                  </Label>
                  <Input
                    id="new-space-order"
                    type="number"
                    min={0}
                    value={newSpaceOrder}
                    onChange={(e) => setNewSpaceOrder(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="new-space-desc" className="text-xs">
                    توضیح کوتاه (اختیاری)
                  </Label>
                  <Input
                    id="new-space-desc"
                    value={newSpaceDesc}
                    onChange={(e) => setNewSpaceDesc(e.target.value)}
                    placeholder="فضای روباز و نورگیر"
                  />
                </div>
              </div>
              {createSpaceError ? (
                <Alert className="bg-red-100 text-xs text-red-950">
                  <AlertDescription>{createSpaceError}</AlertDescription>
                </Alert>
              ) : null}
              <Button type="submit" size="sm" disabled={creatingSpace}>
                {creatingSpace ? "در حال ایجاد..." : "ایجاد فضا"}
              </Button>
            </form>
          ) : null}

          {spacesError ? (
            <Alert className="flex flex-wrap items-center justify-between gap-2 bg-red-100 text-xs text-red-950">
              <AlertDescription>{spacesError}</AlertDescription>
              <Button
                type="button"
                variant="neutral"
                size="xs"
                onClick={() => void retrySpaces()}
              >
                تلاش مجدد فضاها
              </Button>
            </Alert>
          ) : spaces.length === 0 ? (
            <p className="text-sm text-foreground/70">هنوز فضایی برای این مجموعه ثبت نشده است.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {spaces.map((space) => (
                <div
                  key={space.id}
                  className="flex flex-col justify-between gap-3 rounded-base border-2 border-border bg-background p-3 text-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-heading">{space.name}</div>
                      <div className="text-xs text-foreground/75">
                        {space.is_active ? "فعال" : "غیرفعال"}
                      </div>
                    </div>
                    <Badge
                      variant="default"
                      className={
                        space.panorama_status === "READY"
                          ? "bg-main font-heading"
                          : space.panorama_status === "FAILED"
                            ? "bg-red-200 text-red-950 font-heading"
                            : "bg-stone-200"
                      }
                    >
                      {getPanoramaStatusLabel(space.panorama_status)}
                    </Badge>
                  </div>
                  <Link
                    href={`/owner/venues/${venue.id}/spaces/${space.id}`}
                    className={buttonVariants({ variant: "neutral", size: "xs", className: "w-full" })}
                  >
                    مدیریت فضا، ۳۶۰° و پین‌ها
                  </Link>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* (b) Table Pins Manager (Edit only) */}
      <Card id="section-pins" className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">مدیریت میزها (ویرایش تعرفه و ظرفیت)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {pinError ? (
            <Alert className="bg-red-100 p-3 text-xs text-red-950">
              <AlertDescription>{pinError}</AlertDescription>
            </Alert>
          ) : null}
          {pinSuccess ? (
            <Alert role="status" className="bg-main/30 p-3 text-xs">
              <AlertDescription>{pinSuccess}</AlertDescription>
            </Alert>
          ) : null}
          {Object.entries(pinErrorsBySpaceId).map(([spaceIdStr, msg]) => {
            const targetSpace = spaces.find((s) => s.id === Number(spaceIdStr));
            return (
              <Alert
                key={spaceIdStr}
                className="flex flex-wrap items-center justify-between gap-2 bg-red-100 p-3 text-xs text-red-950"
              >
                <AlertDescription>{msg}</AlertDescription>
                {targetSpace ? (
                  <Button
                    type="button"
                    variant="neutral"
                    size="xs"
                    onClick={() => void retrySpacePins(targetSpace)}
                  >
                    تلاش مجدد میزهای {targetSpace.name}
                  </Button>
                ) : null}
              </Alert>
            );
          })}

          {pins.length === 0 ? (
            <p className="text-sm text-foreground/70">هنوز میزی برای این مجموعه ثبت نشده است.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-main/25">
                  <TableHead>شماره میز</TableHead>
                  <TableHead>ظرفیت</TableHead>
                  <TableHead>هزینه رزرو آنلاین</TableHead>
                  <TableHead>دخانیات</TableHead>
                  <TableHead>عملیات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pins.map((pin) => {
                  const isEditing = editingPinId === pin.id;
                  return (
                    <TableRow key={pin.id} className="bg-secondary-background">
                      <TableCell className="font-heading">{pin.table_number}</TableCell>
                      <TableCell>
                        {isEditing ? (
                          <Input
                            type="number"
                            min={1}
                            value={editCapacity}
                            onChange={(e) => setEditCapacity(e.target.value)}
                            aria-label={`ظرفیت ${pin.table_number}`}
                            className="h-8 w-20"
                          />
                        ) : (
                          `${pin.capacity} نفر`
                        )}
                      </TableCell>
                      <TableCell>
                        {isEditing ? (
                          <Input
                            type="number"
                            min={0}
                            step={1000}
                            value={editFee}
                            onChange={(e) => setEditFee(e.target.value)}
                            aria-label={`هزینه رزرو ${pin.table_number}`}
                            className="h-8 w-32"
                          />
                        ) : (
                          formatToman(pin.reservation_fee_toman)
                        )}
                      </TableCell>
                      <TableCell>
                        {isEditing ? (
                          <label className="inline-flex items-center gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              checked={editSmoking}
                              onChange={(e) => setEditSmoking(e.target.checked)}
                              className="accent-black"
                            />
                            سیگار آزاد
                          </label>
                        ) : pin.is_smoking ? (
                          "آزاد"
                        ) : (
                          "ممنوع"
                        )}
                      </TableCell>
                      <TableCell>
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="xs"
                              disabled={savingPin}
                              onClick={() => void handleSavePin(pin.id)}
                            >
                              {savingPin ? "در حال ذخیره..." : "ذخیره"}
                            </Button>
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              onClick={() => setEditingPinId(null)}
                            >
                              انصراف
                            </Button>
                          </div>
                        ) : (
                          <Button
                            type="button"
                            variant="neutral"
                            size="xs"
                            onClick={() => startEditPin(pin)}
                          >
                            ویرایش
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* (b2) Design Add-ons Manager */}
      <Card id="section-addons" className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
          <CardTitle className="text-lg">مدیریت افزودنی‌های طراحی</CardTitle>
          {!showCreateAddon ? (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setShowCreateAddon(true);
                setAddonError(null);
                setAddonSuccess(null);
              }}
            >
              افزودن افزودنی جدید
            </Button>
          ) : null}
        </CardHeader>

        <CardContent className="space-y-4">
          {addonsError ? (
            <Alert className="flex flex-wrap items-center justify-between gap-2 bg-red-100 p-3 text-xs text-red-950">
              <AlertDescription>{addonsError}</AlertDescription>
              <Button
                type="button"
                variant="neutral"
                size="xs"
                onClick={() => void retryAddons()}
              >
                تلاش مجدد افزودنی‌ها
              </Button>
            </Alert>
          ) : null}
          {addonError ? (
            <Alert className="bg-red-100 p-3 text-xs text-red-950">
              <AlertDescription>{addonError}</AlertDescription>
            </Alert>
          ) : null}
          {addonSuccess ? (
            <Alert role="status" className="bg-main/30 p-3 text-xs">
              <AlertDescription>{addonSuccess}</AlertDescription>
            </Alert>
          ) : null}

          {showCreateAddon ? (
            <form
              onSubmit={(e) => void handleCreateAddon(e)}
              className="space-y-3 rounded-base border-2 border-border bg-background p-4"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">عنوان افزودنی</Label>
                  <Input
                    type="text"
                    maxLength={200}
                    value={newAddonTitle}
                    onChange={(e) => setNewAddonTitle(e.target.value)}
                    aria-label="عنوان افزودنی جدید"
                    placeholder="مثلاً گل‌آرایی میز"
                    className="h-9"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">هزینه (تومان)</Label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={newAddonFee}
                    onChange={(e) => setNewAddonFee(e.target.value)}
                    aria-label="هزینه افزودنی جدید"
                    placeholder="مثلاً 150000"
                    className="h-9"
                  />
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2 text-xs font-heading">
                    <input
                      type="checkbox"
                      checked={newAddonActive}
                      onChange={(e) => setNewAddonActive(e.target.checked)}
                      aria-label="وضعیت فعال افزودنی جدید"
                      className="accent-black"
                    />
                    فعال برای انتخاب مشتری
                  </label>
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-addon-image" className="text-xs">
                  تصویر افزودنی (اختیاری — JPEG، PNG یا WebP حداکثر ۵ مگابایت)
                </Label>
                <Input
                  id="new-addon-image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="تصویر افزودنی جدید"
                  onChange={(e) => setNewAddonImageFile(e.target.files?.[0] ?? null)}
                  className="h-9 cursor-pointer text-xs"
                />
              </div>
              <div className="flex items-center gap-2">
                <Button type="submit" size="sm" disabled={creatingAddon}>
                  {creatingAddon ? "در حال ثبت..." : "ثبت افزودنی"}
                </Button>
                <Button
                  type="button"
                  variant="neutral"
                  size="sm"
                  onClick={() => {
                    setShowCreateAddon(false);
                    setNewAddonImageFile(null);
                    setAddonError(null);
                  }}
                >
                  انصراف
                </Button>
              </div>
            </form>
          ) : null}

          {addons.length === 0 ? (
            <div className="space-y-2 py-2">
              <p className="text-sm text-foreground/70">
                هنوز افزودنی طراحی برای این مجموعه ثبت نشده است.
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-main/25">
                  <TableHead>تصویر</TableHead>
                  <TableHead>عنوان</TableHead>
                  <TableHead>هزینه (پرداخت در محل)</TableHead>
                  <TableHead>وضعیت</TableHead>
                  <TableHead>عملیات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {addons.map((addon) => {
                  const isEditing = editingAddonId === addon.id;
                  const isConfirmingDelete = confirmDeleteAddonId === addon.id;
                  const isInUse = inUseAddonId === addon.id;
                  const isUploadingImage = uploadingAddonImageId === addon.id;
                  return (
                    <TableRow key={addon.id} className="bg-secondary-background">
                      <TableCell>
                        <div className="flex items-center gap-2">
                          {addon.image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={addon.image_url}
                              alt={addon.title}
                              className="size-11 shrink-0 rounded-base border-2 border-border object-cover"
                            />
                          ) : (
                            <div className="flex size-11 shrink-0 items-center justify-center rounded-base border-2 border-dashed border-border bg-background text-[10px] text-foreground/60">
                              بدون عکس
                            </div>
                          )}
                          <label className="cursor-pointer rounded-base border-2 border-border bg-secondary-background px-2 py-1 text-[11px] font-heading hover:bg-background">
                            {isUploadingImage
                              ? "در حال آپلود..."
                              : addon.image_url
                                ? "تغییر تصویر"
                                : "آپلود تصویر"}
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              aria-label={`آپلود تصویر ${addon.title}`}
                              disabled={isUploadingImage}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                if (file) {
                                  void handleUploadAddonImage(addon, file);
                                }
                              }}
                              className="sr-only"
                            />
                          </label>
                        </div>
                      </TableCell>
                      <TableCell className="font-heading">
                        {isEditing ? (
                          <div className="space-y-1">
                            <Input
                              type="text"
                              maxLength={200}
                              value={editAddonTitle}
                              onChange={(e) => setEditAddonTitle(e.target.value)}
                              aria-label={`عنوان ${addon.title}`}
                              className="h-8 w-44"
                            />
                            <p className="text-[13px] font-base text-foreground/75">
                              تغییر هزینه فقط برای رزروهای آینده اعمال می‌شود و مبلغ رزروهای قبلی
                              تغییر نمی‌کند.
                            </p>
                          </div>
                        ) : (
                          addon.title
                        )}
                      </TableCell>
                      <TableCell>
                        {isEditing ? (
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={editAddonFee}
                            onChange={(e) => setEditAddonFee(e.target.value)}
                            aria-label={`هزینه ${addon.title}`}
                            className="h-8 w-32"
                          />
                        ) : (
                          formatToman(addon.fee)
                        )}
                      </TableCell>
                      <TableCell>
                        {isEditing ? (
                          <label className="inline-flex items-center gap-1.5 text-xs">
                            <input
                              type="checkbox"
                              checked={editAddonActive}
                              onChange={(e) => setEditAddonActive(e.target.checked)}
                              aria-label={`وضعیت فعال ${addon.title}`}
                              className="accent-black"
                            />
                            فعال
                          </label>
                        ) : addon.is_active ? (
                          <Badge variant="default" className="bg-main font-heading">
                            فعال
                          </Badge>
                        ) : (
                          <Badge variant="neutral">غیرفعال</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="xs"
                              disabled={savingAddon}
                              onClick={() => void handleSaveAddon(addon.id)}
                            >
                              {savingAddon ? "در حال ذخیره..." : "ذخیره"}
                            </Button>
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              onClick={() => setEditingAddonId(null)}
                            >
                              انصراف
                            </Button>
                          </div>
                        ) : isConfirmingDelete ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-heading">حذف شود؟</span>
                            <Button
                              type="button"
                              size="xs"
                              disabled={deletingAddonId === addon.id}
                              onClick={() => void handleDeleteAddon(addon)}
                              className="bg-red-500 text-white"
                            >
                              {deletingAddonId === addon.id ? "در حال حذف..." : "تایید حذف"}
                            </Button>
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              onClick={() => setConfirmDeleteAddonId(null)}
                            >
                              انصراف
                            </Button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              onClick={() => startEditAddon(addon)}
                            >
                              ویرایش
                            </Button>
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              onClick={() => {
                                setConfirmDeleteAddonId(addon.id);
                                setEditingAddonId(null);
                                setInUseAddonId(null);
                                setAddonError(null);
                                setAddonSuccess(null);
                              }}
                              className="bg-red-200 text-red-950"
                            >
                              حذف
                            </Button>
                            {isInUse && addon.is_active ? (
                              <Button
                                type="button"
                                variant="neutral"
                                size="xs"
                                disabled={savingAddon}
                                onClick={() => void handleDeactivateAddon(addon)}
                                className="bg-amber-200"
                              >
                                غیرفعال کردن افزودنی
                              </Button>
                            ) : isInUse && !addon.is_active ? (
                              <span className="text-xs font-heading text-amber-900">
                                این افزودنی هم‌اکنون غیرفعال است و به‌دلیل استفاده در رزروهای قبلی
                                قابل حذف نیست.
                              </span>
                            ) : null}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* (b3) Operating Hours Editor (MIZBAN-65) */}
      <Card id="section-hours" className="bg-secondary-background">
        <CardHeader className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Clock className="size-5 text-foreground" strokeWidth={1.75} />
            <CardTitle className="text-lg">ساعات کاری هفتگی</CardTitle>
          </div>
          <CardDescription>
            ساعت شروع و پایان فعالیت مجموعه را برای هر روز هفته مشخص کنید. اگر ساعت پایان کمتر یا
            مساوی ساعت شروع باشد (مثلاً ۱۸:۰۰ تا ۰۲:۰۰)، بازه کاری به‌صورت خودکار تا بامداد روز بعد
            ادامه می‌یابد.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={(e) => void handleSaveOperatingHours(e)} className="space-y-4">
            <div className="space-y-2.5">
              {WEEKDAYS_IR.map(({ weekday, label }) => {
                const day = hoursDraft[weekday] ?? {
                  isOpen: false,
                  openTime: "09:00",
                  closeTime: "23:00",
                };
                const crossesMidnight = day.isOpen && day.closeTime <= day.openTime;
                return (
                  <div
                    key={weekday}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-background p-3"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-20 text-sm font-heading">{label}</span>
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-heading">
                        <input
                          type="checkbox"
                          checked={day.isOpen}
                          aria-label={`وضعیت فعالیت ${label}`}
                          onChange={(e) =>
                            updateOperatingHourDay(weekday, { isOpen: e.target.checked })
                          }
                          className="size-4 accent-black"
                        />
                        <span>{day.isOpen ? "باز" : "تعطیل"}</span>
                      </label>
                    </div>

                    {day.isOpen ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <Label htmlFor={`hours-open-${weekday}`} className="text-xs">
                            از
                          </Label>
                          <Input
                            id={`hours-open-${weekday}`}
                            type="time"
                            dir="ltr"
                            aria-label={`ساعت شروع ${label}`}
                            value={day.openTime}
                            onChange={(e) =>
                              updateOperatingHourDay(weekday, { openTime: e.target.value })
                            }
                            className="w-32 tabular-nums"
                            required
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Label htmlFor={`hours-close-${weekday}`} className="text-xs">
                            تا
                          </Label>
                          <Input
                            id={`hours-close-${weekday}`}
                            type="time"
                            dir="ltr"
                            aria-label={`ساعت پایان ${label}`}
                            value={day.closeTime}
                            onChange={(e) =>
                              updateOperatingHourDay(weekday, { closeTime: e.target.value })
                            }
                            className="w-32 tabular-nums"
                            required
                          />
                        </div>
                        {crossesMidnight ? (
                          <Badge
                            variant="default"
                            className="bg-amber-200 text-xs font-heading text-amber-950"
                          >
                            تا بامداد روز بعد
                          </Badge>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-xs text-foreground/60">در این روز پذیرش رزرو غیرفعال است</span>
                    )}
                  </div>
                );
              })}
            </div>

            {hoursError ? (
              <Alert className="bg-red-100 p-3 text-xs text-red-950">
                <AlertDescription>{hoursError}</AlertDescription>
              </Alert>
            ) : null}
            {hoursSuccess ? (
              <Alert role="status" className="bg-main/30 p-3 text-xs">
                <AlertDescription>{hoursSuccess}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex items-center justify-end">
              <Button type="submit" size="sm" disabled={savingHours}>
                {savingHours ? "در حال ذخیره..." : "ذخیره ساعات کاری"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* (c) BlockedSlot Manager */}
      <Card id="section-blocks" className="bg-secondary-background">
        <CardHeader className="space-y-1">
          <CardTitle className="text-lg">مسدودسازی اسلات‌ها (BlockedSlot)</CardTitle>
          <CardDescription>
            دلیل مسدودسازی فقط برای مالک قابل مشاهده است و هرگز به مشتریان نمایش داده نمی‌شود.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {pins.length === 0 ? (
            <p className="text-sm text-foreground/70">ابتدا باید میزی برای مجموعه تعریف شده باشد.</p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label className="text-xs">انتخاب میز</Label>
                  <Select
                    value={selectedPinId !== null ? String(selectedPinId) : ""}
                    onValueChange={(val) => {
                      if (val) setSelectedPinId(Number(val));
                    }}
                  >
                    <SelectTrigger aria-label="انتخاب میز">
                      <SelectValue>
                        {pins.find((p) => p.id === selectedPinId)?.table_number ?? "انتخاب میز"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {pins.map((p) => (
                        <SelectItem key={p.id} value={String(p.id)}>
                          {p.table_number}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">تاریخ</Label>
                  <Select
                    value={selectedDate}
                    onValueChange={(val) => {
                      if (val) setSelectedDate(val);
                    }}
                  >
                    <SelectTrigger aria-label="تاریخ">
                      <SelectValue>{formatJalaliFromIsoDate(selectedDate)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {dateOptions.map((d) => (
                        <SelectItem key={d} value={d}>
                          {formatJalaliFromIsoDate(d)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">دلیل مسدودسازی (اختیاری و محرمانه)</Label>
                  <Input
                    type="text"
                    maxLength={255}
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    placeholder="مثلاً: رزرو خصوصی یا تعمیرات"
                  />
                </div>
              </div>

              {blockError || scheduleState.fetchError ? (
                <Alert className="bg-red-100 p-3 text-xs text-red-950">
                  <AlertDescription>{blockError ?? scheduleState.fetchError}</AlertDescription>
                </Alert>
              ) : null}
              {blockSuccess ? (
                <Alert role="status" className="bg-main/30 p-3 text-xs">
                  <AlertDescription>{blockSuccess}</AlertDescription>
                </Alert>
              ) : null}

              {loadingSchedule ? (
                <p className="text-sm text-foreground/70">در حال بارگذاری اسلات‌ها...</p>
              ) : (
                <div className="space-y-4">
                  {dayBlocks.length > 0 ? (
                    <div className="space-y-2">
                      <h3 className="text-sm font-heading">اسلات‌های مسدودشده این روز</h3>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {dayBlocks.map((block) => (
                          <div
                            key={block.id}
                            className="flex items-center justify-between rounded-base border-2 border-border bg-amber-100 p-3 text-xs shadow-shadow"
                          >
                            <div>
                              <div className="font-heading">{block.jalali_start_at}</div>
                              {block.reason ? <div>دلیل: {block.reason}</div> : null}
                            </div>
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              disabled={mutatingBlockKey === `del-${block.id}`}
                              onClick={() => void handleUnblockSlot(block.id)}
                              className="bg-red-200 text-red-950"
                            >
                              {mutatingBlockKey === `del-${block.id}`
                                ? "در حال حذف..."
                                : "رفع مسدودیت"}
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {daySlots.length === 0 ? (
                    <p className="text-sm text-foreground/70">
                      هیچ اسلات فعالی برای این تاریخ و میز باقی نمانده است.
                    </p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-3">
                      {daySlots.map((slot) => {
                        const existingBlock = blockedByStartMs.get(Date.parse(slot.start));
                        return (
                          <div
                            key={slot.start}
                            className="flex items-center justify-between rounded-base border-2 border-border bg-background p-3 text-xs"
                          >
                            <div>
                              <div className="font-heading">
                                {slot.start_jalali} تا {slot.end_jalali}
                              </div>
                              <div className="text-foreground/70">
                                {existingBlock ? "مسدود شده" : "آزاد در دسترس"}
                              </div>
                            </div>
                            {existingBlock ? (
                              <Button
                                type="button"
                                variant="neutral"
                                size="xs"
                                disabled={mutatingBlockKey === `del-${existingBlock.id}`}
                                onClick={() => void handleUnblockSlot(existingBlock.id)}
                                className="bg-red-200 text-red-950"
                              >
                                رفع مسدودیت
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="xs"
                                disabled={mutatingBlockKey === slot.start}
                                onClick={() => void handleBlockSlot(slot.start)}
                              >
                                {mutatingBlockKey === slot.start ? "در حال ثبت..." : "مسدود کن"}
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
