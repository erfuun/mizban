"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ApiError,
  getMyWallet,
  initiateBooking,
  initiatePayment,
  listVenueSlots,
  payBookingWithWallet,
  type DesignAddonOut,
  type PaymentTransactionOut,
  type PublicTablePinOut,
  type ReservationPolicyMode,
  type SlotOut,
  type WalletMeOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  bookingReducer,
  buildBookingReturnUrl,
  computeBookingSummary,
  computeLockRemainingSeconds,
  computeSlotEndIso,
  formatCountdownMmSs,
  formatReservationPolicyFa,
  getOrCreateBookingIdempotencyKey,
  INITIAL_BOOKING_STATE,
  isInsufficientWalletBalanceError,
  mapBookingErrorToPersian,
  resolveWalletOptionAvailability,
  type BookingResumeParams,
  type BookingStep,
  type PaymentMethodChoice,
} from "@/lib/booking";
import {
  formatJalaliDate,
  formatJalaliFromIsoDate,
  formatPersianDigits,
  getTehranDateIso,
} from "@/lib/jalali";
import { formatToman } from "@/lib/panorama";

export interface PreselectedSlotParams {
  slotDate: string;
  slotStartIso: string;
  slotEndIso: string;
  slotLabel: string;
}

export interface BookingFlowProps {
  venueId: number;
  venueName: string;
  venueSlug: string;
  designAddons: DesignAddonOut[];
  selectedPin: PublicTablePinOut;
  bookingLeadPolicy?: ReservationPolicyMode;
  bookingLeadHours?: number;
  cancellationPolicy?: ReservationPolicyMode;
  cancellationHours?: number;
  onChangeTable?: () => void;
  onStepChange?: (step: BookingStep) => void;
  initialResume?: BookingResumeParams | null;
  preselectedDate?: string | null;
  preselectedSlot?: PreselectedSlotParams | null;
}

function getTehranTimeHhMm(isoUtc: string): string {
  const date = new Date(isoUtc);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Tehran",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === "hour")?.value ?? "00";
  const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${hour === "24" ? "00" : hour}:${minute}`;
}

function generateIdempotencyKey(bookingId: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mizban-${bookingId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function BookingFlow({
  venueId,
  venueName,
  venueSlug,
  designAddons,
  selectedPin,
  bookingLeadPolicy = "HOURS_BEFORE",
  bookingLeadHours = 12,
  cancellationPolicy = "HOURS_BEFORE",
  cancellationHours = 12,
  onChangeTable,
  onStepChange,
  initialResume = null,
  preselectedDate = null,
  preselectedSlot = null,
}: BookingFlowProps) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [state, dispatch] = useReducer(
    bookingReducer,
    { pinId: selectedPin.id, resume: initialResume, preselected: preselectedSlot },
    ({ pinId, resume, preselected }) => {
      let next = bookingReducer(INITIAL_BOOKING_STATE, { type: "START" });
      next = bookingReducer(next, { type: "SELECT_TABLE", tablePinId: pinId });
      if (resume && resume.pinId === pinId) {
        next = bookingReducer(next, {
          type: "SELECT_SLOT",
          slotDate: resume.slotDate,
          slotStartIso: resume.slotStartIso,
          slotEndIso: computeSlotEndIso(resume.slotStartIso),
        });
        for (const addonId of resume.addonIds) {
          next = bookingReducer(next, { type: "TOGGLE_ADDON", addonId });
        }
        if (resume.step === "review") {
          next = bookingReducer(next, { type: "PROCEED_TO_REVIEW" });
        }
      } else if (preselected) {
        next = bookingReducer(next, {
          type: "SELECT_SLOT",
          slotDate: preselected.slotDate,
          slotStartIso: preselected.slotStartIso,
          slotEndIso: preselected.slotEndIso,
        });
      }
      return next;
    }
  );

  const dateOptions = useMemo(
    () => Array.from({ length: 7 }, (_, index) => getTehranDateIso(index + 1)),
    []
  );

  const [activeDate, setActiveDate] = useState<string>(
    () => initialResume?.slotDate ?? preselectedSlot?.slotDate ?? preselectedDate ?? getTehranDateIso(1)
  );
  const [slotsRefreshNonce, setSlotsRefreshNonce] = useState(0);
  const currentRequestKey = `${activeDate}:${selectedPin.id}:${slotsRefreshNonce}`;
  const [slotsState, setSlotsState] = useState<{
    requestKey: string;
    slots: SlotOut[];
    error: string | null;
  }>({
    requestKey: "",
    slots: [],
    error: null,
  });
  const [slotConflictNotice, setSlotConflictNotice] = useState<string | null>(null);
  const [selectedSlotLabel, setSelectedSlotLabel] = useState<string | null>(
    () => initialResume?.slotLabel ?? preselectedSlot?.slotLabel ?? null
  );

  const [submittingLock, setSubmittingLock] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const paymentIdempotencyRef = useRef<{ bookingId: number; key: string } | null>(null);
  const walletIdempotencyRef = useRef<{ bookingId: number; key: string } | null>(null);
  const walletFetchedBookingRef = useRef<number | null>(null);
  const paymentInFlightRef = useRef(false);
  const lockInFlightRef = useRef(false);
  const userSelectedPaymentMethodRef = useRef(false);
  const stepRef = useRef(state.step);

  useEffect(() => {
    stepRef.current = state.step;
    onStepChange?.(state.step);
  }, [onStepChange, state.step]);

  const [walletState, setWalletState] = useState<{
    bookingId: number | null;
    loading: boolean;
    wallet: WalletMeOut | null;
    error: boolean;
    forceInsufficient: boolean;
  }>({
    bookingId: null,
    loading: false,
    wallet: null,
    error: false,
    forceInsufficient: false,
  });
  const [selectedPaymentMethod, setSelectedPaymentMethod] =
    useState<PaymentMethodChoice>("gateway");
  const [walletConfirmedTx, setWalletConfirmedTx] = useState<PaymentTransactionOut | null>(null);

  const loadingSlots = state.step === "slot" && slotsState.requestKey !== currentRequestKey;
  const slots = slotsState.requestKey === currentRequestKey ? slotsState.slots : [];
  const slotsError = slotsState.requestKey === currentRequestKey ? slotsState.error : null;

  useEffect(() => {
    if (state.step === "slot") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setSlotsState((prev) => (prev.requestKey ? { ...prev, requestKey: "" } : prev));
    });
    return () => {
      active = false;
    };
  }, [state.step]);

  useEffect(() => {
    if (state.step !== "slot") return;
    let active = true;
    const reqKey = currentRequestKey;

    listVenueSlots(venueId, {
      date: activeDate,
      table_pin_id: selectedPin.id,
    })
      .then((result) => {
        if (active) {
          setSlotsState({ requestKey: reqKey, slots: result, error: null });
        }
      })
      .catch((err) => {
        if (active) {
          setSlotsState({
            requestKey: reqKey,
            slots: [],
            error: mapBookingErrorToPersian(err),
          });
        }
      });

    return () => {
      active = false;
    };
  }, [state.step, venueId, activeDate, selectedPin.id, currentRequestKey]);

  useEffect(() => {
    if (state.step !== "locked" && state.step !== "paying" && state.step !== "failed") {
      return;
    }

    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (!state.lockExpiresAt || computeLockRemainingSeconds(state.lockExpiresAt, current) <= 0) {
        dispatch({ type: "LOCK_EXPIRED" });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [state.step, state.lockExpiresAt]);

  useEffect(() => {
    if (
      (state.step === "locked" || state.step === "paying" || state.step === "failed") &&
      !state.lockExpiresAt
    ) {
      dispatch({ type: "LOCK_EXPIRED" });
    }
  }, [state.step, state.lockExpiresAt]);

  const authoritativeOnlineToman = state.amountOnlineToman ?? selectedPin.reservation_fee_toman;

  useEffect(() => {
    if ((state.step !== "locked" && state.step !== "failed") || !state.bookingId) {
      return;
    }
    if (walletFetchedBookingRef.current === state.bookingId) {
      return;
    }

    const targetBookingId = state.bookingId;
    walletFetchedBookingRef.current = targetBookingId;
    userSelectedPaymentMethodRef.current = false;
    let active = true;
    setWalletState({
      bookingId: targetBookingId,
      loading: true,
      wallet: null,
      error: false,
      forceInsufficient: false,
    });

    getMyWallet()
      .then((wallet) => {
        if (!active) return;
        const canUseWallet = wallet.balance_toman >= authoritativeOnlineToman;
        setWalletState({
          bookingId: targetBookingId,
          loading: false,
          wallet,
          error: false,
          forceInsufficient: false,
        });
        if (!userSelectedPaymentMethodRef.current) {
          setSelectedPaymentMethod(canUseWallet ? "wallet" : "gateway");
        }
      })
      .catch(() => {
        if (!active) return;
        setWalletState({
          bookingId: targetBookingId,
          loading: false,
          wallet: null,
          error: true,
          forceInsufficient: false,
        });
        if (!userSelectedPaymentMethodRef.current) {
          setSelectedPaymentMethod("gateway");
        }
      });

    return () => {
      active = false;
    };
  }, [state.step, state.bookingId, authoritativeOnlineToman]);

  const walletAvailability = resolveWalletOptionAvailability({
    loading: walletState.loading,
    error: walletState.error,
    balanceToman: walletState.wallet?.balance_toman ?? null,
    reservationFeeToman: authoritativeOnlineToman,
    forceInsufficient: walletState.forceInsufficient,
  });

  const remainingSeconds =
    state.step === "locked" || state.step === "paying" || state.step === "failed"
      ? computeLockRemainingSeconds(state.lockExpiresAt, nowMs)
      : 0;

  const activeAddons = useMemo(
    () => designAddons.filter((addon) => addon.is_active),
    [designAddons]
  );

  const selectedAddons = useMemo(
    () =>
      activeAddons
        .filter((addon) => state.addonIds.includes(addon.id))
        .map((addon) => ({
          ...addon,
          quantity: state.addonQuantities[addon.id] ?? 1,
        })),
    [activeAddons, state.addonIds, state.addonQuantities]
  );

  const summary = useMemo(
    () => computeBookingSummary(selectedPin.reservation_fee_toman, selectedAddons),
    [selectedPin.reservation_fee_toman, selectedAddons]
  );

  if (state.step === "idle") {
    return null;
  }

  async function handleConfirmAndLock() {
    if (authLoading || lockInFlightRef.current) return;
    setSubmitError(null);

    if (!user) {
      const returnPath = buildBookingReturnUrl(venueSlug, {
        pinId: selectedPin.id,
        slotDate: state.slotDate,
        slotStartIso: state.slotStartIso,
        slotLabel: selectedSlotLabel,
        addonIds: state.addonIds,
        step: "review",
      });
      router.push(`/login?next=${encodeURIComponent(returnPath)}`);
      return;
    }

    if (!state.slotDate || !state.slotStartIso) {
      setSubmitError("لطفاً ابتدا تاریخ و ساعت رزرو را انتخاب کنید.");
      return;
    }

    lockInFlightRef.current = true;
    setSubmittingLock(true);
    try {
      const res = await initiateBooking({
        table_pin_id: selectedPin.id,
        slot_date: state.slotDate,
        slot_start_time: getTehranTimeHhMm(state.slotStartIso),
        venue_id: venueId,
        addons: state.addonIds.map((addonId) => ({
          addon_id: addonId,
          quantity: state.addonQuantities[addonId] ?? 1,
        })),
      });

      setSlotConflictNotice(null);
      dispatch({
        type: "LOCK_ACQUIRED",
        bookingId: res.booking_id,
        lockExpiresAt: res.lock_expires_at,
        amountOnlineToman: res.amount_online_toman,
        amountInPersonToman: res.amount_in_person_toman,
      });
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === "SLOT_ALREADY_RESERVED") {
        setSlotConflictNotice("این اسلات همین‌الان رزرو شد؛ یک اسلات دیگر انتخاب کنید");
        dispatch({ type: "BACK_TO_SLOT" });
        setSlotsRefreshNonce((prev) => prev + 1);
      } else {
        setSubmitError(mapBookingErrorToPersian(err));
      }
    } finally {
      lockInFlightRef.current = false;
      setSubmittingLock(false);
    }
  }

  function beginPaymentAttempt() {
    if (state.step === "failed") {
      dispatch({ type: "RETRY_PAYMENT" });
    }
    dispatch({ type: "START_PAYMENT" });
    setSubmittingPayment(true);
    paymentInFlightRef.current = true;
  }

  async function handleStartPayment() {
    if (!state.bookingId) return;

    beginPaymentAttempt();

    try {
      const bookingId = state.bookingId;
      const nextKey = getOrCreateBookingIdempotencyKey(
        paymentIdempotencyRef.current,
        bookingId,
        () => generateIdempotencyKey(bookingId)
      );
      paymentIdempotencyRef.current = nextKey;
      const callbackUrl = `${window.location.origin}/bookings/callback?venue=${encodeURIComponent(venueSlug)}&booking_id=${bookingId}`;
      const res = await initiatePayment({
        booking_id: bookingId,
        idempotency_key: nextKey.key,
        callback_url: callbackUrl,
      });
      if (stepRef.current === "expired") {
        setSubmittingPayment(false);
        paymentInFlightRef.current = false;
        return;
      }
      window.location.assign(res.redirect_url);
    } catch (err) {
      if (stepRef.current !== "expired") {
        dispatch({ type: "PAYMENT_FAILED", error: err });
      }
      setSubmittingPayment(false);
      paymentInFlightRef.current = false;
    }
  }

  async function handlePayWithWallet() {
    if (!state.bookingId || !walletAvailability.enabled) return;

    beginPaymentAttempt();

    try {
      const bookingId = state.bookingId;
      const nextKey = getOrCreateBookingIdempotencyKey(
        walletIdempotencyRef.current,
        bookingId,
        () => generateIdempotencyKey(bookingId)
      );
      walletIdempotencyRef.current = nextKey;
      const tx = await payBookingWithWallet({
        booking_id: bookingId,
        idempotency_key: nextKey.key,
      });
      if (stepRef.current === "expired") {
        setSubmittingPayment(false);
        paymentInFlightRef.current = false;
        return;
      }
      setWalletConfirmedTx(tx);
      dispatch({ type: "PAYMENT_SUCCEEDED" });
      setSubmittingPayment(false);
      paymentInFlightRef.current = false;
    } catch (err) {
      if (stepRef.current !== "expired") {
        dispatch({ type: "PAYMENT_FAILED", error: err });
      }
      setSubmittingPayment(false);
      paymentInFlightRef.current = false;
      if (stepRef.current !== "expired" && isInsufficientWalletBalanceError(err)) {
        setWalletState((prev) => ({ ...prev, forceInsufficient: true }));
        setSelectedPaymentMethod("gateway");
      }
    }
  }

  function handleSubmitPayment() {
    if (
      paymentInFlightRef.current ||
      submittingPayment ||
      state.step === "paying" ||
      remainingSeconds <= 0
    ) {
      return;
    }
    if (selectedPaymentMethod === "wallet") {
      void handlePayWithWallet();
    } else {
      void handleStartPayment();
    }
  }

  function handleRestartBooking() {
    paymentIdempotencyRef.current = null;
    walletIdempotencyRef.current = null;
    walletFetchedBookingRef.current = null;
    paymentInFlightRef.current = false;
    lockInFlightRef.current = false;
    userSelectedPaymentMethodRef.current = false;
    setSlotConflictNotice(null);
    setSubmitError(null);
    setSelectedSlotLabel(null);
    setWalletConfirmedTx(null);
    setWalletState({
      bookingId: null,
      loading: false,
      wallet: null,
      error: false,
      forceInsufficient: false,
    });
    setSelectedPaymentMethod("gateway");
    dispatch({ type: "RESTART" });
    dispatch({ type: "START" });
    dispatch({ type: "SELECT_TABLE", tablePinId: selectedPin.id });
    setSlotsRefreshNonce((prev) => prev + 1);
  }

  return (
    <Card aria-label="فرآیند رزرو میز" className="bg-secondary-background pt-0">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-border bg-main/20 py-(--card-spacing) sm:flex-row">
        <div>
          <CardTitle className="text-lg">
            رزرو میز «{selectedPin.table_number}» در <bdi>{venueName}</bdi>
          </CardTitle>
          <CardDescription className="text-foreground/80 tabular-nums">
            ظرفیت {formatPersianDigits(selectedPin.capacity)} نفر، هزینه رزرو آنلاین:{" "}
            {formatToman(selectedPin.reservation_fee_toman)}
          </CardDescription>
        </div>

        {onChangeTable && state.step !== "locked" && state.step !== "paying" ? (
          <button
            type="button"
            onClick={onChangeTable}
            className="text-[13px] font-heading underline hover:opacity-75"
          >
            تغییر میز از نمای ۳۶۰ درجه
          </button>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5">
        {state.step === "slot" ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <h3 className="text-sm font-heading">۱. انتخاب تاریخ (۷ روز آینده)</h3>
              <div className="flex flex-wrap gap-2">
                {dateOptions.map((dateIso) => {
                  const isSelected = dateIso === activeDate;
                  return (
                    <Button
                      key={dateIso}
                      type="button"
                      variant={isSelected ? "default" : "neutral"}
                      size="sm"
                      onClick={() => {
                        setActiveDate(dateIso);
                        setSlotConflictNotice(null);
                      }}
                      className="min-h-10 text-[13px] tabular-nums"
                    >
                      {formatJalaliFromIsoDate(dateIso)}
                    </Button>
                  );
                })}
              </div>
            </div>

            {slotConflictNotice ? (
              <Alert className="bg-amber-100 text-amber-950">
                <AlertDescription>{slotConflictNotice}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2">
              <h3 className="text-sm font-heading">
                ۲. انتخاب ساعت برای {formatJalaliFromIsoDate(activeDate)}
              </h3>

              {loadingSlots ? (
                <div className="rounded-base border-2 border-border bg-background p-4 text-sm">
                  در حال دریافت زمان‌های قابل رزرو...
                </div>
              ) : slotsError ? (
                <Alert className="flex flex-wrap items-center justify-between gap-3 bg-red-100 text-red-950">
                  <AlertDescription>{slotsError}</AlertDescription>
                  <Button
                    type="button"
                    variant="neutral"
                    size="xs"
                    onClick={() => setSlotsRefreshNonce((prev) => prev + 1)}
                  >
                    تلاش مجدد
                  </Button>
                </Alert>
              ) : slots.length === 0 ? (
                <div className="rounded-base border-2 border-border bg-background p-4 text-sm">
                  در این تاریخ زمانی برای رزرو یافت نشد.
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-foreground/75">
                    مهلت ثبت رزرو: {formatReservationPolicyFa(bookingLeadPolicy, bookingLeadHours)} ·
                    لغو رایگان: {formatReservationPolicyFa(cancellationPolicy, cancellationHours)}
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                  {slots.map((slot) => {
                    const selectable = slot.is_bookable;
                    const isLeadTimeBlocked = slot.disabled_reason === "LEAD_TIME_VIOLATION";
                    const isSelected = state.slotStartIso === slot.start;
                    const jalaliDateLabel = formatJalaliFromIsoDate(activeDate);
                    const timeRangeLabel = `${slot.start_jalali} تا ${slot.end_jalali}`;

                    return (
                      <button
                        key={slot.start}
                        type="button"
                        disabled={!selectable}
                        aria-pressed={isSelected}
                        onClick={() => {
                          setSelectedSlotLabel(`${jalaliDateLabel} — ${timeRangeLabel}`);
                          setSlotConflictNotice(null);
                          dispatch({
                            type: "SELECT_SLOT",
                            slotDate: activeDate,
                            slotStartIso: slot.start,
                            slotEndIso: slot.end,
                          });
                        }}
                        className={`flex flex-col items-start gap-1 rounded-base border-2 border-border p-3 text-start tabular-nums transition-[transform,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                          isSelected
                            ? "bg-main text-main-foreground shadow-shadow"
                            : selectable
                              ? "bg-secondary-background text-foreground shadow-shadow hover:bg-main hover:translate-x-boxShadowX hover:translate-y-boxShadowY hover:shadow-none"
                              : "cursor-not-allowed bg-stone-200 text-foreground/45 opacity-70"
                        }`}
                      >
                        <span className="text-sm font-heading">{timeRangeLabel}</span>
                        <span className="text-[13px]">{jalaliDateLabel}</span>
                        {!selectable ? (
                          <span className="text-[13px] font-heading">
                            {isLeadTimeBlocked ? "خارج از مهلت رزرو" : "غیرقابل رزرو"}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : null}

        {state.step === "addons" ? (
          <div className="space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-heading">۳. افزودنی‌های طراحی میز (اختیاری)</h3>
              <p className="text-xs text-foreground/80">
                هزینه افزودنی‌های انتخابی به‌صورت{" "}
                <strong className="font-heading">پرداخت حضوری در کافه</strong> محاسبه می‌شود و
                در پرداخت آنلاین دریافت نمی‌گردد.
              </p>
            </div>

            {activeAddons.length === 0 ? (
              <div className="rounded-base border-2 border-border bg-background p-4 text-sm">
                افزودنی طراحی برای این مجموعه ثبت نشده است.
              </div>
            ) : (
              <div className="space-y-2.5">
                {activeAddons.map((addon) => {
                  const checked = state.addonIds.includes(addon.id);
                  const qty = state.addonQuantities[addon.id] ?? 1;
                  return (
                    <div
                      key={addon.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border p-3 transition-[background-color,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        checked
                          ? "bg-main/30 shadow-shadow"
                          : "bg-secondary-background hover:bg-background"
                      }`}
                    >
                      <label className="flex flex-1 cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => dispatch({ type: "TOGGLE_ADDON", addonId: addon.id })}
                          className="h-4 w-4 accent-black"
                        />
                        {addon.image_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={addon.image_url}
                            alt={addon.title}
                            className="size-12 shrink-0 rounded-base border-2 border-border object-cover"
                          />
                        ) : null}
                        <div>
                          <div className="text-sm font-heading">{addon.title}</div>
                          <div className="text-[13px] text-foreground/75">پرداخت حضوری در کافه</div>
                        </div>
                      </label>

                      <div className="flex items-center gap-2.5">
                        {checked ? (
                          <div
                            className="inline-flex items-center gap-1 rounded-base border-2 border-border bg-secondary-background p-0.5"
                            role="group"
                            aria-label={`تعداد ${addon.title}`}
                          >
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              aria-label={`کاهش تعداد ${addon.title}`}
                              disabled={qty <= 1}
                              onClick={() =>
                                dispatch({
                                  type: "SET_ADDON_QUANTITY",
                                  addonId: addon.id,
                                  quantity: qty - 1,
                                })
                              }
                              className="h-7 w-7 px-0 text-sm font-heading"
                            >
                              −
                            </Button>
                            <span
                              className="min-w-7 text-center text-xs font-heading tabular-nums"
                              data-testid={`addon-qty-${addon.id}`}
                            >
                              {formatPersianDigits(qty)}
                            </span>
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              aria-label={`افزایش تعداد ${addon.title}`}
                              disabled={qty >= 20}
                              onClick={() =>
                                dispatch({
                                  type: "SET_ADDON_QUANTITY",
                                  addonId: addon.id,
                                  quantity: qty + 1,
                                })
                              }
                              className="h-7 w-7 px-0 text-sm font-heading"
                            >
                              +
                            </Button>
                          </div>
                        ) : null}

                        <Badge variant="neutral" className="font-heading tabular-nums">
                          {formatToman(checked ? addon.fee * qty : addon.fee)}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="neutral"
                onClick={() => dispatch({ type: "BACK_TO_SLOT" })}
              >
                بازگشت به انتخاب زمان
              </Button>
              <Button
                type="button"
                size="lg"
                onClick={() => dispatch({ type: "PROCEED_TO_REVIEW" })}
                className="min-h-11"
              >
                ادامه به مرور و تایید
              </Button>
            </div>
          </div>
        ) : null}

        {state.step === "review" ? (
          <div className="space-y-4">
            <h3 className="text-sm font-heading">۴. مرور اطلاعات و تایید رزرو</h3>

            <div className="space-y-2 rounded-base border-2 border-border bg-background p-4 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-foreground/75">مجموعه:</span>
                <span className="font-heading">{venueName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-foreground/75">میز:</span>
                <span className="font-heading">
                  {selectedPin.table_number} (ظرفیت {formatPersianDigits(selectedPin.capacity)} نفر)
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-foreground/75">تاریخ و ساعت:</span>
                <span className="font-heading">
                  {selectedSlotLabel ??
                    (state.slotStartIso
                      ? formatJalaliDate(state.slotStartIso, { includeTime: true })
                      : "")}
                </span>
              </div>

              <hr className="my-2 border-t-2 border-border" />

              <div className="flex justify-between gap-2">
                <span className="text-foreground/75">هزینه رزرو میز (پرداخت آنلاین):</span>
                <span className="font-heading">{formatToman(summary.onlineTotalToman)}</span>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="text-foreground/75">افزودنی‌ها (پرداخت حضوری در کافه):</span>
                  <span className="font-heading">
                    {selectedAddons.length === 0
                      ? "بدون افزودنی — پرداخت حضوری در کافه"
                      : `${formatToman(summary.inPersonTotalToman)} (پرداخت حضوری در کافه)`}
                  </span>
                </div>
                {selectedAddons.length > 0 ? (
                  <ul className="space-y-1 ps-4 text-[13px] tabular-nums text-foreground/80">
                    {selectedAddons.map((addon) => (
                      <li key={addon.id} className="flex justify-between">
                        <span>
                          {addon.title}
                          {addon.quantity > 1 ? ` × ${formatPersianDigits(addon.quantity)}` : ""}
                        </span>
                        <span>{formatToman(addon.fee * addon.quantity)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <hr className="my-2 border-t-2 border-border" />

              <div className="flex justify-between gap-2 text-base font-heading tabular-nums">
                <span>مبلغ قابل پرداخت آنلاین همین الان:</span>
                <span>{formatToman(summary.onlineTotalToman)}</span>
              </div>
            </div>

            {submitError ? (
              <Alert className="bg-red-100 text-red-950">
                <AlertDescription>{submitError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="neutral"
                onClick={() => dispatch({ type: "BACK_TO_ADDONS" })}
              >
                بازگشت به افزودنی‌ها
              </Button>
              <Button
                type="button"
                size="lg"
                disabled={submittingLock || authLoading}
                onClick={() => void handleConfirmAndLock()}
                className="min-h-11"
              >
                {submittingLock
                  ? "در حال قفل کردن میز"
                  : !user
                    ? "ورود و تایید رزرو"
                    : "تایید و قفل موقت میز"}
              </Button>
            </div>
          </div>
        ) : null}

        {state.step === "locked" || state.step === "paying" || state.step === "failed" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-main/30 p-4 shadow-shadow">
              <div className="space-y-1">
                <h3 className="text-sm font-heading">میز برای شما به‌صورت موقت قفل شد</h3>
                <p className="text-[13px] text-foreground/85">
                  لطفاً پیش از پایان زمان باقی‌مانده، پرداخت آنلاین را تکمیل کنید.
                </p>
              </div>
              <div className="rounded-base border-2 border-border bg-secondary-background px-3 py-1.5 text-center shadow-shadow">
                <div className="text-[13px] text-foreground/75">زمان باقی‌مانده</div>
                <div dir="ltr" className="font-mono text-lg font-heading tabular-nums">
                  {formatCountdownMmSs(remainingSeconds)}
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-base border-2 border-border bg-background p-4 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-foreground/75">مبلغ قابل پرداخت آنلاین:</span>
                <span className="font-heading">
                  {formatToman(state.amountOnlineToman ?? summary.onlineTotalToman)}
                </span>
              </div>
              <div className="flex justify-between gap-2 text-xs text-foreground/80">
                <span>مبلغ پرداخت حضوری در کافه:</span>
                <span>
                  {(state.amountInPersonToman ?? summary.inPersonTotalToman) > 0
                    ? `${formatToman(state.amountInPersonToman ?? summary.inPersonTotalToman)} (پرداخت حضوری در کافه)`
                    : "بدون افزودنی — پرداخت حضوری در کافه"}
                </span>
              </div>
            </div>

            {state.errorMessage ? (
              <Alert className="bg-red-100 text-red-950">
                <AlertDescription>{state.errorMessage}</AlertDescription>
              </Alert>
            ) : null}

            <fieldset
              disabled={submittingPayment || state.step === "paying" || remainingSeconds <= 0}
              className="space-y-2.5"
            >
              <legend className="mb-1 text-xs font-heading">روش پرداخت</legend>

              <label
                className={`flex cursor-pointer items-start gap-3 rounded-base border-2 border-border p-3.5 text-sm transition ${
                  selectedPaymentMethod === "wallet" && walletAvailability.enabled
                    ? "bg-main/25 shadow-shadow"
                    : "bg-secondary-background"
                } ${
                  !walletAvailability.enabled ||
                  submittingPayment ||
                  state.step === "paying" ||
                  remainingSeconds <= 0
                    ? "cursor-not-allowed opacity-65"
                    : "hover:bg-background"
                }`}
              >
                <input
                  type="radio"
                  name="booking-payment-method"
                  value="wallet"
                  checked={selectedPaymentMethod === "wallet"}
                  disabled={
                    !walletAvailability.enabled ||
                    submittingPayment ||
                    state.step === "paying" ||
                    remainingSeconds <= 0
                  }
                  onClick={() => {
                    userSelectedPaymentMethodRef.current = true;
                  }}
                  onChange={() => {
                    userSelectedPaymentMethodRef.current = true;
                    setSelectedPaymentMethod("wallet");
                  }}
                  className="mt-1 h-4 w-4 accent-black"
                />
                <div className="flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-heading">پرداخت با کیف پول</span>
                    {walletState.wallet ? (
                      <Badge variant="neutral">
                        موجودی فعلی: {formatToman(walletState.wallet.balance_toman)}
                      </Badge>
                    ) : null}
                  </div>
                  {walletAvailability.note ? (
                    <p className="text-xs font-heading text-amber-900">{walletAvailability.note}</p>
                  ) : (
                    <p className="text-xs text-foreground/80">
                      پرداخت آنی از موجودی کیف پول بدون نیاز به انتقال به درگاه بانکی.
                    </p>
                  )}
                </div>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-3 rounded-base border-2 border-border p-3.5 text-sm transition ${
                  selectedPaymentMethod === "gateway"
                    ? "bg-main/25 shadow-shadow"
                    : "bg-secondary-background"
                } ${
                  submittingPayment || state.step === "paying" || remainingSeconds <= 0
                    ? "cursor-not-allowed opacity-65"
                    : "hover:bg-background"
                }`}
              >
                <input
                  type="radio"
                  name="booking-payment-method"
                  value="gateway"
                  checked={selectedPaymentMethod === "gateway"}
                  disabled={submittingPayment || state.step === "paying" || remainingSeconds <= 0}
                  onClick={() => {
                    userSelectedPaymentMethodRef.current = true;
                  }}
                  onChange={() => {
                    userSelectedPaymentMethodRef.current = true;
                    setSelectedPaymentMethod("gateway");
                  }}
                  className="mt-1 h-4 w-4 accent-black"
                />
                <div className="flex-1 space-y-1">
                  <div className="font-heading">پرداخت آنلاین (درگاه آزمایشی)</div>
                  <p className="text-xs text-foreground/80">
                    انتقال به درگاه پرداخت آنلاین و بازگشت خودکار پس از تایید.
                  </p>
                </div>
              </label>
            </fieldset>

            <Button
              type="button"
              size="lg"
              disabled={
                submittingPayment ||
                state.step === "paying" ||
                remainingSeconds <= 0 ||
                (selectedPaymentMethod === "wallet" && !walletAvailability.enabled)
              }
              onClick={handleSubmitPayment}
              className="min-h-11 w-full"
            >
              {submittingPayment || state.step === "paying"
                ? selectedPaymentMethod === "wallet"
                  ? "در حال پرداخت با کیف پول"
                  : "در حال انتقال به درگاه پرداخت"
                : selectedPaymentMethod === "wallet"
                  ? "پرداخت با کیف پول"
                  : "پرداخت آنلاین (درگاه آزمایشی)"}
            </Button>
          </div>
        ) : null}

        {state.step === "confirmed" ? (
          <div className="space-y-4">
            <Alert role="status" className="bg-main/30">
              <AlertTitle>رزرو شما با موفقیت تایید شد</AlertTitle>
              <AlertDescription>
                پرداخت از کیف پول با موفقیت انجام شد و میز برای شما ثبت گردید.
              </AlertDescription>
            </Alert>

            <div className="space-y-2 rounded-base border-2 border-border bg-background p-4 text-sm tabular-nums">
              <div className="flex justify-between gap-2">
                <span className="text-foreground/75">کافه:</span>
                <span className="font-heading">
                  <bdi>{venueName}</bdi>
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-foreground/75">میز:</span>
                <span className="font-heading">میز {selectedPin.table_number}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-foreground/75">مبلغ پرداخت‌شده:</span>
                <span className="font-heading">
                  {formatToman(
                    walletConfirmedTx?.amount_toman ??
                      state.amountOnlineToman ??
                      selectedPin.reservation_fee_toman
                  )}
                </span>
              </div>
              {walletConfirmedTx?.tracking_code ? (
                <div className="flex justify-between gap-2">
                  <span className="text-foreground/75">کد پیگیری:</span>
                  <bdi dir="ltr" className="font-mono font-heading">
                    {walletConfirmedTx.tracking_code}
                  </bdi>
                </div>
              ) : null}
              {(state.amountInPersonToman ?? summary.inPersonTotalToman) > 0 ? (
                <div className="flex justify-between gap-2 text-[13px] text-foreground/80">
                  <span>پرداخت حضوری در کافه:</span>
                  <span>
                    {formatToman(state.amountInPersonToman ?? summary.inPersonTotalToman)}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/my-bookings"
                className={buttonVariants({ variant: "default", size: "lg" })}
              >
                مشاهده رزروهای من
              </Link>
            </div>
          </div>
        ) : null}

        {state.step === "expired" ? (
          <div className="space-y-4">
            <Alert className="bg-amber-100 text-amber-950">
              <AlertTitle>زمان قفل رزرو به پایان رسید (۰۰:۰۰)</AlertTitle>
              <AlertDescription>
                مهلت ۱۰ دقیقه‌ای پرداخت به اتمام رسیده و میز آزاد شده است. برای رزرو مجدد، زمان
                مورد نظر را دوباره انتخاب کنید.
              </AlertDescription>
            </Alert>
            <Button
              type="button"
              size="lg"
              onClick={handleRestartBooking}
              className="min-h-11"
            >
              شروع مجدد رزرو
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
