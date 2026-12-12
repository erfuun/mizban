"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useReducer, useRef, useState } from "react";
import { Star, Wallet } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  cancelBooking,
  createReview,
  getBookingReceipt,
  getMyWallet,
  initiatePayment,
  listMyBookings,
  listMyReviews,
  payBookingWithWallet,
  type CustomerBookingOut,
  type ReviewMineOut,
  type SplitReceiptOut,
  type WalletMeOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  computeLockRemainingSeconds,
  formatCountdownMmSs,
  getOrCreateBookingIdempotencyKey,
  isInsufficientWalletBalanceError,
  resolveWalletOptionAvailability,
  type PaymentMethodChoice,
} from "@/lib/booking";
import { formatJalaliDate, formatPersianDigits } from "@/lib/jalali";
import {
  cancelReducer,
  getCancelConfirmationSummary,
  getCustomerBookingStatusLabel,
  getWalletDirectionLabel,
  INITIAL_CANCEL_STATE,
  mapMyBookingsErrorToPersian,
  WALLET_NON_WITHDRAWABLE_NOTE,
} from "@/lib/my-bookings";
import { formatToman } from "@/lib/panorama";

const BOOKINGS_PAGE_SIZE = 50;
const REVIEWS_PAGE_SIZE = 20;

function generateIdempotencyKey(prefix: string, bookingId: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mizban-${prefix}-${bookingId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function MyBookingsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [bookings, setBookings] = useState<CustomerBookingOut[]>([]);
  const [wallet, setWallet] = useState<WalletMeOut | null>(null);
  const [loadedUserId, setLoadedUserId] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [hasMoreBookings, setHasMoreBookings] = useState(false);
  const [loadingMoreBookings, setLoadingMoreBookings] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const [selectedBookingId, setSelectedBookingId] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<SplitReceiptOut | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState(false);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const receiptRequestIdRef = useRef(0);

  const [cancelState, dispatchCancel] = useReducer(cancelReducer, INITIAL_CANCEL_STATE);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [payingBookingId, setPayingBookingId] = useState<number | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] =
    useState<PaymentMethodChoice>("gateway");
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentSuccessMessage, setPaymentSuccessMessage] = useState<string | null>(null);
  const [walletInsufficientIds, setWalletInsufficientIds] = useState<Record<number, boolean>>({});
  const paymentIdempotencyRef = useRef<{ bookingId: number; key: string } | null>(null);
  const walletIdempotencyRef = useRef<{ bookingId: number; key: string } | null>(null);
  const paymentInFlightRef = useRef(false);

  const [reviewsByBookingId, setReviewsByBookingId] = useState<Record<number, ReviewMineOut>>({});
  const [reviewsOffset, setReviewsOffset] = useState(0);
  const [hasMoreReviews, setHasMoreReviews] = useState(false);
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);
  const [reviewFormBookingId, setReviewFormBookingId] = useState<number | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(0);
  const [reviewText, setReviewText] = useState<string>("");
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [submittingReview, setSubmittingReview] = useState(false);

  const isCustomer = user?.role === "CUSTOMER";
  const isRedirectingRole = user?.role === "ADMIN" || user?.role === "VENUE_OWNER";
  const loading = Boolean(user && isCustomer && loadedUserId !== user.id && !loadError);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent("/my-bookings")}`);
      return;
    }
    if (!isCustomer) {
      if (user.role === "ADMIN") {
        router.replace("/admin");
      } else if (user.role === "VENUE_OWNER") {
        router.replace("/owner");
      }
      return;
    }

    let active = true;
    const targetUserId = user.id;
    receiptRequestIdRef.current += 1;

    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setBookings([]);
        setWallet(null);
        setReviewsByBookingId({});
        setHasMoreBookings(false);
        setReviewsOffset(0);
        setHasMoreReviews(false);
        setSelectedBookingId(null);
        setReceipt(null);
        setReceiptError(null);
        setRefreshError(null);
        setLoadError(null);
        setLoadedUserId(null);

        return Promise.all([
          listMyBookings({ limit: BOOKINGS_PAGE_SIZE, offset: 0 }),
          getMyWallet(),
          listMyReviews({ limit: REVIEWS_PAGE_SIZE, offset: 0 }).catch(() => [] as ReviewMineOut[]),
        ]);
      })
      .then((results) => {
        if (!active || results === null) return;
        const [bookingList, walletData, myReviews] = results;
        const reviewMap: Record<number, ReviewMineOut> = {};
        for (const r of myReviews) {
          reviewMap[r.booking_id] = r;
        }
        setBookings(bookingList);
        setNowMs(Date.now());
        setHasMoreBookings(bookingList.length >= BOOKINGS_PAGE_SIZE);
        setWallet(walletData);
        setReviewsByBookingId(reviewMap);
        setReviewsOffset(myReviews.length);
        setHasMoreReviews(myReviews.length >= REVIEWS_PAGE_SIZE);
        setLoadError(null);
        setLoadedUserId(targetUserId);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent("/my-bookings")}`);
          return;
        }
        setBookings([]);
        setWallet(null);
        setReviewsByBookingId({});
        setHasMoreBookings(false);
        setReviewsOffset(0);
        setHasMoreReviews(false);
        setLoadError(mapMyBookingsErrorToPersian(err));
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, isCustomer, router, reloadNonce]);

  const hasActivePendingBooking = bookings.some(
    (b) => b.status === "PENDING_PAYMENT" && computeLockRemainingSeconds(b.lock_expires_at, nowMs) > 0
  );

  useEffect(() => {
    if (!hasActivePendingBooking) return;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, [hasActivePendingBooking]);

  async function handleOpenReceipt(bookingId: number) {
    const requestId = ++receiptRequestIdRef.current;
    setSelectedBookingId(bookingId);
    setReceipt(null);
    setReceiptError(null);
    setLoadingReceipt(true);
    try {
      const data = await getBookingReceipt(bookingId);
      if (receiptRequestIdRef.current !== requestId) return;
      setReceipt(data);
    } catch (err) {
      if (receiptRequestIdRef.current !== requestId) return;
      setReceiptError(mapMyBookingsErrorToPersian(err));
    } finally {
      if (receiptRequestIdRef.current === requestId) {
        setLoadingReceipt(false);
      }
    }
  }

  function openReviewForm(bookingId: number) {
    setReviewFormBookingId(bookingId);
    setReviewRating(0);
    setReviewText("");
    setReviewError(null);
  }

  function mapReviewSubmitError(err: unknown): string {
    if (err instanceof ApiError) {
      if (err.errorCode === "REVIEW_NOT_ALLOWED") {
        return "شما مجاز به ثبت نظر برای این رزرو نیستید.";
      }
      if (err.errorCode === "REVIEW_NOT_ELIGIBLE") {
        return "امکان ثبت نظر فقط پس از تکمیل و پایان زمان رزرو وجود دارد.";
      }
    }
    return mapMyBookingsErrorToPersian(err);
  }

  async function handleSubmitReview(e: React.FormEvent, bookingId: number) {
    e.preventDefault();
    setReviewError(null);

    if (reviewRating < 1 || reviewRating > 5) {
      setReviewError("لطفاً امتیاز از ۱ تا ۵ ستاره را انتخاب کنید.");
      return;
    }
    const trimmed = reviewText.trim();
    if (!trimmed) {
      setReviewError("لطفاً متن نظر خود را بنویسید.");
      return;
    }
    if (trimmed.length > 1000) {
      setReviewError("متن نظر نباید بیش از ۱۰۰۰ کاراکتر باشد.");
      return;
    }

    setSubmittingReview(true);
    try {
      const created = await createReview({
        booking_id: bookingId,
        rating: reviewRating,
        text: trimmed,
      });
      setReviewsByBookingId((prev) => ({ ...prev, [bookingId]: created }));
      setReviewFormBookingId(null);
      setReviewRating(0);
      setReviewText("");
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === "REVIEW_ALREADY_EXISTS") {
        try {
          const myReviews = await listMyReviews();
          const reviewMap: Record<number, ReviewMineOut> = {};
          for (const r of myReviews) {
            reviewMap[r.booking_id] = r;
          }
          setReviewsByBookingId((prev) => ({ ...prev, ...reviewMap }));
          setReviewFormBookingId(null);
          return;
        } catch (fetchErr) {
          setReviewError(mapMyBookingsErrorToPersian(fetchErr));
          return;
        }
      }
      setReviewError(mapReviewSubmitError(err));
    } finally {
      setSubmittingReview(false);
    }
  }

  async function refreshBookingsAndWallet() {
    setRefreshError(null);
    try {
      const [nextBookings, nextWallet] = await Promise.all([
        listMyBookings({ limit: BOOKINGS_PAGE_SIZE, offset: 0 }),
        getMyWallet(),
      ]);
      setBookings(nextBookings);
      setNowMs(Date.now());
      setHasMoreBookings(nextBookings.length >= BOOKINGS_PAGE_SIZE);
      setWallet(nextWallet);
    } catch (err) {
      setRefreshError(mapMyBookingsErrorToPersian(err));
    }
  }

  function openPaymentPanel(booking: CustomerBookingOut) {
    const walletAvailability = resolveWalletOptionAvailability({
      loading: false,
      error: wallet === null,
      balanceToman: wallet?.balance_toman ?? null,
      reservationFeeToman: booking.amount_online_toman,
      forceInsufficient: Boolean(walletInsufficientIds[booking.booking_id]),
    });
    setPayingBookingId(booking.booking_id);
    setPaymentError(null);
    setPaymentSuccessMessage(null);
    setSelectedPaymentMethod(walletAvailability.enabled ? "wallet" : "gateway");
  }

  async function handlePayPendingBooking(booking: CustomerBookingOut) {
    if (paymentInFlightRef.current || submittingPayment) return;
    const currentNow = Date.now();
    setNowMs(currentNow);
    if (computeLockRemainingSeconds(booking.lock_expires_at, currentNow) <= 0) {
      setPaymentError("مهلت ۱۰ دقیقه‌ای پرداخت این رزرو به پایان رسیده و قفل میز آزاد شده است.");
      return;
    }

    const walletAvailability = resolveWalletOptionAvailability({
      loading: false,
      error: wallet === null,
      balanceToman: wallet?.balance_toman ?? null,
      reservationFeeToman: booking.amount_online_toman,
      forceInsufficient: Boolean(walletInsufficientIds[booking.booking_id]),
    });
    const methodToUse: PaymentMethodChoice =
      selectedPaymentMethod === "wallet" && walletAvailability.enabled ? "wallet" : "gateway";

    paymentInFlightRef.current = true;
    setSubmittingPayment(true);
    setPaymentError(null);

    try {
      if (methodToUse === "wallet") {
        const nextKey = getOrCreateBookingIdempotencyKey(
          walletIdempotencyRef.current,
          booking.booking_id,
          () => generateIdempotencyKey("wallet", booking.booking_id)
        );
        walletIdempotencyRef.current = nextKey;
        await payBookingWithWallet({
          booking_id: booking.booking_id,
          idempotency_key: nextKey.key,
        });
        setPayingBookingId(null);
        setPaymentSuccessMessage(
          `پرداخت رزرو #${booking.booking_id} با کیف پول انجام شد و رزرو شما تایید گردید.`
        );
        await refreshBookingsAndWallet();
      } else {
        const nextKey = getOrCreateBookingIdempotencyKey(
          paymentIdempotencyRef.current,
          booking.booking_id,
          () => generateIdempotencyKey("pay", booking.booking_id)
        );
        paymentIdempotencyRef.current = nextKey;
        const callbackUrl = `${window.location.origin}/bookings/callback?venue=${encodeURIComponent(booking.venue_slug)}&booking_id=${booking.booking_id}`;
        const res = await initiatePayment({
          booking_id: booking.booking_id,
          idempotency_key: nextKey.key,
          callback_url: callbackUrl,
        });
        window.location.assign(res.redirect_url);
      }
    } catch (err) {
      if (isInsufficientWalletBalanceError(err)) {
        setWalletInsufficientIds((prev) => ({ ...prev, [booking.booking_id]: true }));
        setSelectedPaymentMethod("gateway");
      }
      setPaymentError(mapMyBookingsErrorToPersian(err));
    } finally {
      setSubmittingPayment(false);
      paymentInFlightRef.current = false;
    }
  }

  async function handleLoadMoreBookings() {
    if (loadingMoreBookings || !hasMoreBookings) return;
    setLoadingMoreBookings(true);
    try {
      const nextPage = await listMyBookings({
        limit: BOOKINGS_PAGE_SIZE,
        offset: bookings.length,
      });
      setBookings((prev) => [...prev, ...nextPage]);
      setHasMoreBookings(nextPage.length >= BOOKINGS_PAGE_SIZE);
    } catch (err) {
      setRefreshError(mapMyBookingsErrorToPersian(err));
    } finally {
      setLoadingMoreBookings(false);
    }
  }

  async function handleLoadMoreReviews() {
    if (loadingMoreReviews || !hasMoreReviews) return;
    setLoadingMoreReviews(true);
    try {
      const nextReviews = await listMyReviews({
        limit: REVIEWS_PAGE_SIZE,
        offset: reviewsOffset,
      });
      setReviewsByBookingId((prev) => {
        const merged = { ...prev };
        for (const r of nextReviews) {
          merged[r.booking_id] = r;
        }
        return merged;
      });
      setReviewsOffset((prev) => prev + nextReviews.length);
      setHasMoreReviews(nextReviews.length >= REVIEWS_PAGE_SIZE);
    } catch (err) {
      setRefreshError(mapMyBookingsErrorToPersian(err));
    } finally {
      setLoadingMoreReviews(false);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelState.targetBooking) return;
    const targetId = cancelState.targetBooking.booking_id;
    dispatchCancel({ type: "START_CANCEL" });
    try {
      const res = await cancelBooking(targetId);
      dispatchCancel({ type: "CANCEL_SUCCEEDED", result: res });
      if (payingBookingId === targetId) {
        setPayingBookingId(null);
        setPaymentError(null);
      }
    } catch (err) {
      dispatchCancel({ type: "CANCEL_FAILED", error: err });
      return;
    }

    await refreshBookingsAndWallet();
  }

  if (authLoading || (!user && !authLoading) || isRedirectingRole) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-44 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        <div className="h-32 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
      </div>
    );
  }

  if (!isCustomer) {
    return (
      <Card role="alert" className="mx-auto max-w-lg bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">دسترسی مشتری</CardTitle>
          <CardDescription>این صفحه مخصوص حساب‌های مشتری است.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/" className={buttonVariants({ variant: "default" })}>
            بازگشت به صفحه اصلی
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <section className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-heading">رزروهای من</h1>
          <p className="text-sm text-foreground/80">
            مشاهده رزروها، رسید تفکیک‌شده، لغو رزرو و موجودی کیف پول درون‌برنامه‌ای
          </p>
        </div>
        <Link href="/venues" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          مشاهده کافه‌ها
        </Link>
      </div>

      {loadError ? (
        <Alert className="flex flex-wrap items-center justify-between gap-3 bg-red-100 text-red-950">
          <AlertDescription>{loadError}</AlertDescription>
          <Button
            type="button"
            variant="neutral"
            size="sm"
            onClick={() => setReloadNonce((prev) => prev + 1)}
          >
            تلاش مجدد
          </Button>
        </Alert>
      ) : null}

      {refreshError ? (
        <Alert className="flex flex-wrap items-center justify-between gap-3 bg-amber-100 text-amber-950">
          <AlertDescription>به‌روزرسانی فهرست رزروها ناموفق بود: {refreshError}</AlertDescription>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => void refreshBookingsAndWallet()}
          >
            تلاش مجدد به‌روزرسانی
          </Button>
        </Alert>
      ) : null}

      {!loadError ? (
        <Card className="bg-secondary-background">
          <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Wallet className="size-5" strokeWidth={1.5} />
                کیف پول درون‌برنامه‌ای
              </CardTitle>
              <CardDescription>{WALLET_NON_WITHDRAWABLE_NOTE}</CardDescription>
            </div>
            <div className="rounded-base border-2 border-border bg-main px-4 py-2 text-end shadow-shadow">
              <div className="text-[13px] font-base">موجودی فعلی</div>
              <div className="text-lg font-heading tabular-nums">
                {loading ? "در حال بررسی" : formatToman(wallet?.balance_toman ?? 0)}
              </div>
            </div>
          </CardHeader>

          <CardContent>
            {wallet && wallet.entries.length > 0 ? (
              <div className="space-y-2 border-t-2 border-border pt-3">
                <h3 className="text-[13px] font-heading text-foreground/80">تراکنش‌های اخیر</h3>
                <ul className="divide-y-2 divide-border text-[13px]">
                  {wallet.entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="default">{getWalletDirectionLabel(entry.direction)}</Badge>
                        <span>{entry.reason}</span>
                      </div>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="text-foreground/70">{entry.jalali_date}</span>
                        <span className="font-heading">{formatToman(entry.amount_toman)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : !loading ? (
              <p className="text-[13px] text-foreground/70">
                هنوز تراکنشی در کیف پول شما ثبت نشده است
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {paymentSuccessMessage ? (
        <Alert className="flex flex-wrap items-center justify-between gap-3 bg-main/30 text-foreground">
          <AlertDescription className="font-heading">{paymentSuccessMessage}</AlertDescription>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => setPaymentSuccessMessage(null)}
          >
            بستن
          </Button>
        </Alert>
      ) : null}

      {cancelState.step !== "idle" && cancelState.targetBooking ? (
        <Card role="region" aria-label="تایید لغو رزرو" className="bg-amber-100">
          <CardContent className="space-y-3">
            {cancelState.step === "done" && cancelState.result ? (
              <div className="space-y-3">
                <h3 className="text-base font-heading">
                  رزرو #{cancelState.result.booking_id} لغو شد
                </h3>
                <p className="text-sm">
                  {cancelState.result.refunded_to_wallet_toman > 0
                    ? `مبلغ ${formatToman(cancelState.result.refunded_to_wallet_toman)} به کیف پول شما واریز شد. موجودی جدید: ${formatToman(cancelState.result.wallet_balance_toman ?? wallet?.balance_toman ?? 0)}`
                    : "بدون بازپرداخت — قفل رزرو با موفقیت آزاد شد."}
                </p>
                <Button type="button" size="sm" onClick={() => dispatchCancel({ type: "RESET" })}>
                  بستن
                </Button>
              </div>
            ) : (
              (() => {
                const summary = getCancelConfirmationSummary(cancelState.targetBooking);
                return (
                  <div className="space-y-3">
                    <h3 className="text-base font-heading">
                      تایید لغو رزرو #{cancelState.targetBooking.booking_id} —{" "}
                      {cancelState.targetBooking.venue_name}
                    </h3>
                    <p className="text-sm">{summary.refundText}</p>
                    <p className="text-xs text-foreground/80">{summary.addonsNote}</p>
                    {cancelState.errorMessage ? (
                      <Alert className="bg-red-100 p-3 text-xs text-red-950">
                        <AlertDescription>{cancelState.errorMessage}</AlertDescription>
                      </Alert>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        disabled={cancelState.step === "cancelling"}
                        onClick={() => void handleConfirmCancel()}
                        className="min-h-11 bg-red-500 text-white"
                      >
                        {cancelState.step === "cancelling" ? "در حال لغو" : "تایید نهایی لغو رزرو"}
                      </Button>
                      <Button
                        type="button"
                        variant="neutral"
                        disabled={cancelState.step === "cancelling"}
                        onClick={() => dispatchCancel({ type: "RESET" })}
                        className="min-h-11"
                      >
                        انصراف
                      </Button>
                    </div>
                  </div>
                );
              })()
            )}
          </CardContent>
        </Card>
      ) : null}

      {loadError ? null : loading ? (
        <div className="space-y-3">
          <div className="h-28 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
          <div className="h-28 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        </div>
      ) : bookings.length === 0 ? (
        <Card className="bg-secondary-background p-8 text-center">
          <p className="text-sm font-heading text-foreground/75">هنوز رزروی ثبت نکرده‌اید</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {bookings.map((b) => {
            const isPending = b.status === "PENDING_PAYMENT";
            const lockRemainingSeconds = isPending
              ? computeLockRemainingSeconds(b.lock_expires_at, nowMs)
              : 0;
            const isPendingActive = isPending && lockRemainingSeconds > 0;
            const isPendingExpired = isPending && lockRemainingSeconds <= 0;
            const displayStatus = isPendingExpired ? "EXPIRED" : b.status;
            const canViewReceipt = b.status === "CONFIRMED" || b.status === "COMPLETED";
            const walletAvailability = isPendingActive
              ? resolveWalletOptionAvailability({
                  loading: false,
                  error: wallet === null,
                  balanceToman: wallet?.balance_toman ?? null,
                  reservationFeeToman: b.amount_online_toman,
                  forceInsufficient: Boolean(walletInsufficientIds[b.booking_id]),
                })
              : null;

            return (
              <Card key={b.booking_id} className="bg-secondary-background">
                <CardHeader className="flex flex-wrap items-start justify-between gap-3 sm:flex-row">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base tabular-nums">
                        #{b.booking_id}، <bdi>{b.venue_name}</bdi>
                      </CardTitle>
                      <Badge variant="default">
                        {getCustomerBookingStatusLabel(displayStatus)}
                      </Badge>
                    </div>
                    <CardDescription className="tabular-nums">
                      میز: {b.table_number} • زمان: {b.start_jalali} تا {b.end_jalali}
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {isPendingActive ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openPaymentPanel(b)}
                        className="min-h-10"
                      >
                        تکمیل پرداخت
                      </Button>
                    ) : null}
                    {isPendingExpired ? (
                      <Link
                        href={`/venues/${encodeURIComponent(b.venue_slug)}`}
                        className={buttonVariants({ variant: "default", size: "sm" })}
                      >
                        رزرو مجدد
                      </Link>
                    ) : null}
                    {canViewReceipt ? (
                      <Button
                        type="button"
                        variant="neutral"
                        size="sm"
                        onClick={() => void handleOpenReceipt(b.booking_id)}
                        className="min-h-10"
                      >
                        مشاهده رسید
                      </Button>
                    ) : null}
                    {b.is_cancellable && !isPendingExpired ? (
                      <Button
                        type="button"
                        variant="neutral"
                        size="sm"
                        onClick={() => dispatchCancel({ type: "OPEN_CONFIRM", booking: b })}
                        className="min-h-10 bg-red-200 text-red-950"
                      >
                        لغو رزرو
                      </Button>
                    ) : null}
                    {b.status === "COMPLETED" && !reviewsByBookingId[b.booking_id] ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => openReviewForm(b.booking_id)}
                        className="min-h-10"
                      >
                        ثبت نظر
                      </Button>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="space-y-3">
                  <div className="grid gap-2 rounded-base border-2 border-border bg-background p-3 text-[13px] tabular-nums sm:grid-cols-2">
                    <div className="flex justify-between">
                      <span className="text-foreground/75">مبلغ آنلاین (هزینه میز):</span>
                      <strong>{formatToman(b.amount_online_toman)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-foreground/75">پرداخت حضوری در کافه (افزودنی‌ها):</span>
                      <strong>{formatToman(b.amount_in_person_toman)}</strong>
                    </div>
                  </div>

                  {isPendingActive ? (
                    <div className="space-y-3 rounded-base border-2 border-border bg-main/20 p-3 text-[13px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-heading">
                          میز موقتاً برای شما قفل شده است؛ برای تایید نهایی پرداخت را تکمیل کنید.
                        </span>
                        <span dir="ltr" className="font-mono text-sm font-heading tabular-nums">
                          {formatCountdownMmSs(lockRemainingSeconds)}
                        </span>
                      </div>

                      {payingBookingId === b.booking_id && walletAvailability ? (
                        <div className="space-y-3 rounded-base border-2 border-border bg-background p-3">
                          {paymentError ? (
                            <Alert className="bg-red-100 p-2.5 text-xs text-red-950">
                              <AlertDescription>{paymentError}</AlertDescription>
                            </Alert>
                          ) : null}

                          <fieldset disabled={submittingPayment} className="space-y-2">
                            <legend className="mb-1 text-xs font-heading">روش پرداخت</legend>

                            <label
                              className={`flex cursor-pointer items-start gap-2.5 rounded-base border-2 border-border p-3 text-xs transition ${
                                selectedPaymentMethod === "wallet" && walletAvailability.enabled
                                  ? "bg-main/25 shadow-shadow"
                                  : "bg-secondary-background"
                              } ${
                                !walletAvailability.enabled || submittingPayment
                                  ? "cursor-not-allowed opacity-65"
                                  : "hover:bg-background"
                              }`}
                            >
                              <input
                                type="radio"
                                name={`pending-payment-method-${b.booking_id}`}
                                value="wallet"
                                checked={selectedPaymentMethod === "wallet"}
                                disabled={!walletAvailability.enabled || submittingPayment}
                                onChange={() => setSelectedPaymentMethod("wallet")}
                                className="mt-0.5"
                              />
                              <div className="space-y-0.5">
                                <div className="font-heading">
                                  پرداخت با کیف پول درون‌برنامه‌ای (موجودی:{" "}
                                  {formatToman(wallet?.balance_toman ?? 0)})
                                </div>
                                {walletAvailability.note ? (
                                  <p className="text-foreground/75">{walletAvailability.note}</p>
                                ) : null}
                              </div>
                            </label>

                            <label
                              className={`flex cursor-pointer items-start gap-2.5 rounded-base border-2 border-border p-3 text-xs transition ${
                                selectedPaymentMethod === "gateway"
                                  ? "bg-main/25 shadow-shadow"
                                  : "bg-secondary-background hover:bg-background"
                              }`}
                            >
                              <input
                                type="radio"
                                name={`pending-payment-method-${b.booking_id}`}
                                value="gateway"
                                checked={selectedPaymentMethod === "gateway"}
                                disabled={submittingPayment}
                                onChange={() => setSelectedPaymentMethod("gateway")}
                                className="mt-0.5"
                              />
                              <div className="space-y-0.5">
                                <div className="font-heading">پرداخت از طریق درگاه آنلاین</div>
                                <p className="text-foreground/75">
                                  انتقال به درگاه پرداخت برای تسویه هزینه میز
                                </p>
                              </div>
                            </label>
                          </fieldset>

                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              disabled={submittingPayment}
                              onClick={() => void handlePayPendingBooking(b)}
                              className="min-h-10"
                            >
                              {submittingPayment
                                ? "در حال پردازش پرداخت"
                                : selectedPaymentMethod === "wallet" && walletAvailability.enabled
                                  ? "پرداخت با کیف پول"
                                  : "انتقال به درگاه پرداخت"}
                            </Button>
                            <Button
                              type="button"
                              variant="neutral"
                              size="sm"
                              disabled={submittingPayment}
                              onClick={() => {
                                setPayingBookingId(null);
                                setPaymentError(null);
                              }}
                              className="min-h-10"
                            >
                              بستن
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {isPendingExpired ? (
                    <Alert className="bg-amber-100 p-3 text-[13px] text-amber-950">
                      <AlertDescription>
                        مهلت ۱۰ دقیقه‌ای پرداخت این رزرو به پایان رسیده و قفل میز آزاد شده است.
                      </AlertDescription>
                    </Alert>
                  ) : null}

                {reviewsByBookingId[b.booking_id] ? (
                  <div className="space-y-1 rounded-base border-2 border-border bg-main/25 p-3 text-[13px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-heading">نظر ثبت‌شده شما</span>
                      <div className="flex items-center gap-2 tabular-nums">
                        <Badge variant="default" className="bg-amber-300 font-heading">
                          <Star className="size-3.5 fill-current" strokeWidth={1.5} />
                          {formatPersianDigits(reviewsByBookingId[b.booking_id]!.rating)} از ۵
                        </Badge>
                        <span className="text-foreground/75">
                          {formatJalaliDate(reviewsByBookingId[b.booking_id]!.created_at)}
                        </span>
                      </div>
                    </div>
                    <p>{reviewsByBookingId[b.booking_id]!.text}</p>
                  </div>
                ) : null}

                {reviewFormBookingId === b.booking_id && !reviewsByBookingId[b.booking_id] ? (
                  <form
                    onSubmit={(e) => void handleSubmitReview(e, b.booking_id)}
                    className="space-y-3 rounded-base border-2 border-border bg-background p-4 text-[13px]"
                  >
                    <div className="space-y-1.5">
                      <div className="font-heading">امتیاز شما (۱ تا ۵ ستاره):</div>
                      <div
                        role="radiogroup"
                        aria-label="امتیاز از ۱ تا ۵ ستاره"
                        className="flex flex-wrap gap-2"
                      >
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Button
                            key={star}
                            type="button"
                            role="radio"
                            aria-checked={reviewRating === star}
                            aria-label={`${star} ستاره`}
                            variant={reviewRating === star ? "default" : "neutral"}
                            size="xs"
                            onClick={() => setReviewRating(star)}
                            className={`tabular-nums ${reviewRating === star ? "bg-amber-300" : ""}`}
                          >
                            <Star className="size-3.5 fill-current" strokeWidth={1.5} />
                            {star}
                          </Button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label htmlFor={`review-text-${b.booking_id}`} className="font-heading">
                          متن نظر
                        </label>
                        <span className="text-[13px] tabular-nums text-foreground/70">
                          {reviewText.trim().length} / ۱۰۰۰
                        </span>
                      </div>
                      <Textarea
                        id={`review-text-${b.booking_id}`}
                        aria-label="متن نظر"
                        rows={3}
                        value={reviewText}
                        onChange={(e) => setReviewText(e.target.value)}
                        placeholder="تجربه خود از این میز و کافه را بنویسید"
                      />
                    </div>

                    {reviewError ? (
                      <Alert className="bg-red-100 p-2.5 text-[13px] text-red-950">
                        <AlertDescription>{reviewError}</AlertDescription>
                      </Alert>
                    ) : null}

                    <div className="flex items-center gap-2">
                      <Button type="submit" size="sm" disabled={submittingReview}>
                        {submittingReview ? "در حال ثبت" : "ارسال نظر"}
                      </Button>
                      <Button
                        type="button"
                        variant="neutral"
                        size="sm"
                        onClick={() => {
                          setReviewFormBookingId(null);
                          setReviewError(null);
                        }}
                      >
                        انصراف
                      </Button>
                    </div>
                  </form>
                ) : null}

                {selectedBookingId === b.booking_id ? (
                  <div className="space-y-3 rounded-base border-2 border-border bg-background p-4 text-[13px] tabular-nums">
                    {loadingReceipt ? (
                      <p className="text-foreground/75">در حال دریافت رسید</p>
                    ) : receiptError || !receipt ? (
                      <p className="font-heading text-amber-900">
                        {receiptError ?? "رسید برای این رزرو در دسترس نیست."}
                      </p>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex justify-between border-b-2 border-border pb-2">
                          <span className="font-heading">بخش پرداخت آنلاین</span>
                          <span className="font-heading">
                            {formatToman(receipt.total_online_toman)}
                          </span>
                        </div>
                        <div className="text-foreground/80">
                          درگاه: {receipt.paid_online.provider_name ?? "نامشخص"} • کارت:{" "}
                          <bdi dir="ltr">{receipt.paid_online.card_pan_masked ?? "—"}</bdi>
                        </div>

                        <div className="flex justify-between border-b-2 border-border pb-2 pt-1">
                          <span className="font-heading">پرداخت حضوری در کافه</span>
                          <span className="font-heading">
                            {formatToman(receipt.total_in_person_toman)}
                          </span>
                        </div>
                        {receipt.payable_in_person.items.length === 0 ? (
                          <p className="text-foreground/70">بدون افزودنی</p>
                        ) : (
                          <ul className="space-y-1">
                            {receipt.payable_in_person.items.map((item) => (
                              <li key={item.addon_id} className="flex justify-between">
                                <span>
                                  {item.title}
                                  {(item.quantity ?? 1) > 1
                                    ? ` × ${formatPersianDigits(item.quantity ?? 1)}`
                                    : ""}
                                </span>
                                <span className="font-heading">
                                  {formatToman(item.line_total_toman)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}

                        <div className="flex justify-between border-t-2 border-border pt-2 font-heading">
                          <span>جمع کل:</span>
                          <span>{formatToman(receipt.grand_total_toman)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </CardContent>
            </Card>
            );
          })}

          <Card className="bg-secondary-background">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 text-[13px] tabular-nums">
              <div className="flex flex-wrap items-center gap-4 font-heading">
                <span>نمایش {bookings.length} رزرو</span>
                <span>نمایش {Object.keys(reviewsByBookingId).length} نظر</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hasMoreBookings ? (
                  <Button
                    type="button"
                    variant="neutral"
                    size="xs"
                    disabled={loadingMoreBookings}
                    onClick={() => void handleLoadMoreBookings()}
                  >
                    {loadingMoreBookings ? "در حال بارگذاری" : "نمایش بیشتر رزروها"}
                  </Button>
                ) : null}
                {hasMoreReviews ? (
                  <Button
                    type="button"
                    variant="neutral"
                    size="xs"
                    disabled={loadingMoreReviews}
                    onClick={() => void handleLoadMoreReviews()}
                  >
                    {loadingMoreReviews ? "در حال بارگذاری" : "نمایش بیشتر نظرها"}
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}
