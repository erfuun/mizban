"use client";

import Link from "next/link";
import React, { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, XCircle } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ApiError, getBookingReceipt, initiatePayment, type SplitReceiptOut } from "@/lib/api";
import {
  getOrCreateBookingIdempotencyKey,
  mapBookingErrorToPersian,
  resolveCallbackReceiptConfirmed,
} from "@/lib/booking";
import { formatPersianDigits } from "@/lib/jalali";
import { formatToman } from "@/lib/panorama";

function generateIdempotencyKey(bookingId: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mizban-retry-${bookingId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatTableLabel(tableNumber: string): string {
  const trimmed = tableNumber.trim();
  return trimmed.startsWith("میز") ? trimmed : `میز ${trimmed}`;
}

function formatReceiptProviderName(providerName: string): string {
  switch (providerName.trim().toLowerCase()) {
    case "sandbox":
      return "درگاه آزمایشی (سندباکس)";
    case "wallet":
      return "کیف پول درون‌برنامه‌ای";
    case "direct":
      return "ثبت مستقیم";
    default:
      return providerName;
  }
}

function formatReceiptTimeRange(receipt: SplitReceiptOut): string {
  const datePrefix = `${receipt.jalali_date} `;
  const start = receipt.jalali_start_datetime.startsWith(datePrefix)
    ? receipt.jalali_start_datetime.slice(datePrefix.length)
    : receipt.jalali_start_datetime;
  const end = receipt.jalali_end_datetime.startsWith(datePrefix)
    ? receipt.jalali_end_datetime.slice(datePrefix.length)
    : receipt.jalali_end_datetime;
  return `${start} تا ${end}`;
}

function BookingCallbackContent() {
  const searchParams = useSearchParams();

  const rawBookingId = searchParams.get("booking_id");
  const bookingStatus = searchParams.get("booking_status");
  const paymentStatus = searchParams.get("payment_status");
  const refundRequired = searchParams.get("refund_required");
  const venueSlug = searchParams.get("venue");

  const parsedBookingId = rawBookingId ? Number(rawBookingId) : NaN;
  const hasValidBookingId = Number.isInteger(parsedBookingId) && parsedBookingId > 0;
  const hasExplicitFailure =
    paymentStatus === "FAILED" ||
    paymentStatus === "TIMEOUT" ||
    paymentStatus === "CANCELLED" ||
    bookingStatus === "PENDING_PAYMENT" ||
    bookingStatus === "EXPIRED" ||
    refundRequired === "true" ||
    refundRequired === "1";
  const restartHref = venueSlug ? `/venues/${encodeURIComponent(venueSlug)}` : "/";

  const [receipt, setReceipt] = useState<SplitReceiptOut | null>(null);
  const [loadingReceipt, setLoadingReceipt] = useState(hasValidBookingId);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [receiptFetchNonce, setReceiptFetchNonce] = useState(0);

  const [retryingPayment, setRetryingPayment] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [lockExpired, setLockExpired] = useState(false);
  const retryIdempotencyRef = useRef<{ bookingId: number; key: string } | null>(null);
  const retryInFlightRef = useRef(false);

  useEffect(() => {
    if (!hasValidBookingId) {
      return;
    }

    let active = true;
    let settled = false;
    void Promise.resolve().then(() => {
      if (active && !settled) {
        setLoadingReceipt(true);
        setReceiptError(null);
      }
    });

    getBookingReceipt(parsedBookingId)
      .then((data) => {
        settled = true;
        if (active) {
          setReceipt(data);
          setReceiptError(null);
        }
      })
      .catch((err) => {
        settled = true;
        if (active) {
          setReceipt(null);
          setReceiptError(mapBookingErrorToPersian(err));
        }
      })
      .finally(() => {
        settled = true;
        if (active) setLoadingReceipt(false);
      });

    return () => {
      active = false;
    };
  }, [hasValidBookingId, parsedBookingId, receiptFetchNonce]);

  async function handleRetryPayment() {
    if (!hasValidBookingId || retryInFlightRef.current) return;
    retryInFlightRef.current = true;
    setRetryingPayment(true);
    setRetryError(null);

    try {
      const nextKey = getOrCreateBookingIdempotencyKey(
        retryIdempotencyRef.current,
        parsedBookingId,
        () => generateIdempotencyKey(parsedBookingId)
      );
      retryIdempotencyRef.current = nextKey;
      const venueQuery = venueSlug ? `venue=${encodeURIComponent(venueSlug)}&` : "";
      const callbackUrl = `${window.location.origin}/bookings/callback?${venueQuery}booking_id=${parsedBookingId}`;
      const res = await initiatePayment({
        booking_id: parsedBookingId,
        idempotency_key: nextKey.key,
        callback_url: callbackUrl,
      });
      window.location.assign(res.redirect_url);
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.errorCode === "BOOKING_LOCK_EXPIRED" || err.errorCode === "LOCK_EXPIRED")
      ) {
        setLockExpired(true);
      }
      setRetryError(mapBookingErrorToPersian(err));
      setRetryingPayment(false);
      retryInFlightRef.current = false;
    }
  }

  if (!hasValidBookingId) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg text-red-700">اطلاعات بازگشت از درگاه ناقص است</CardTitle>
          <CardDescription>
            شناسه رزرو معتبر نیست. لطفاً مجدداً فرآیند رزرو را شروع کنید.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Link href={restartHref} className={buttonVariants({ variant: "default" })}>
            شروع مجدد رزرو
          </Link>
        </CardFooter>
      </Card>
    );
  }

  if (loadingReceipt) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی وضعیت پرداخت و دریافت رسید
      </Card>
    );
  }

  const isReceiptConfirmed = resolveCallbackReceiptConfirmed(receipt, receiptError);

  if (receipt && (isReceiptConfirmed || !hasExplicitFailure)) {
    const tableLabel = formatTableLabel(receipt.table_number);
    const paidOnlineLabel = /^paid online/i.test(receipt.paid_online.label)
      ? "پرداخت آنلاین (۱۰۰٪ سهم پلتفرم)"
      : receipt.paid_online.label;
    const paidOnlineDescription = /^table reservation fee/i.test(receipt.paid_online.description)
      ? `هزینه رزرو ${tableLabel}`
      : receipt.paid_online.description;
    const inPersonLabel = /^payable in person/i.test(receipt.payable_in_person.label)
      ? "پرداخت حضوری در کافه"
      : receipt.payable_in_person.label;

    return (
      <Card className="mx-auto max-w-2xl overflow-hidden bg-secondary-background pt-0">
        <CardHeader
          className={`space-y-2 border-b-2 border-border py-(--card-spacing) ${
            isReceiptConfirmed ? "bg-main/25" : "bg-amber-100"
          }`}
        >
          {!isReceiptConfirmed ? (
            <Alert className="bg-amber-200 text-amber-950">
              <AlertDescription>
                پرداخت یا تایید نهایی این رزرو هنوز تکمیل نشده است (وضعیت فعلی: {receipt.status}).
              </AlertDescription>
            </Alert>
          ) : (
            <Badge variant="default" className="bg-main gap-1.5 font-heading">
              <CheckCircle2 className="size-4" strokeWidth={2} />
              رزرو تایید شد
            </Badge>
          )}
          <CardTitle className="text-xl tabular-nums">
            رسید تفکیک‌شده رزرو <bdi dir="ltr">#{receipt.booking_id}</bdi>
          </CardTitle>
          <CardDescription className="text-foreground">
            <bdi>{receipt.venue_name}</bdi>، {tableLabel}
          </CardDescription>
          <p className="text-[13px] tabular-nums text-foreground/75">
            تاریخ: <bdi dir="ltr">{receipt.jalali_date}</bdi> • بازه زمانی:{" "}
            <bdi dir="ltr">{formatReceiptTimeRange(receipt)}</bdi>
          </p>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="space-y-2 rounded-base border-2 border-border bg-background p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-heading">{paidOnlineLabel}</h2>
              <span className="text-sm font-heading tabular-nums">
                {formatToman(receipt.paid_online.amount_online_toman)}
              </span>
            </div>
            <p className="text-[13px] text-foreground/80">{paidOnlineDescription}</p>
            {receipt.paid_online.provider_name ? (
              <p className="text-[13px] text-foreground/75">
                درگاه پرداخت: {formatReceiptProviderName(receipt.paid_online.provider_name)}
              </p>
            ) : null}
            {receipt.paid_online.card_pan_masked ? (
              <p className="text-[13px] text-foreground/75">
                شماره کارت:{" "}
                <bdi dir="ltr" className="tabular-nums">
                  {receipt.paid_online.card_pan_masked}
                </bdi>
              </p>
            ) : null}
          </div>

          <div className="space-y-2 rounded-base border-2 border-border bg-background p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-heading">{inPersonLabel}</h2>
              <span className="text-sm font-heading tabular-nums">
                {formatToman(receipt.payable_in_person.total_in_person_toman)}
              </span>
            </div>

            {receipt.payable_in_person.items.length === 0 ? (
              <p className="text-[13px] text-foreground/75">بدون افزودنی، پرداخت حضوری در کافه</p>
            ) : (
              <ul className="space-y-1 text-[13px]">
                {receipt.payable_in_person.items.map((item) => (
                  <li key={item.addon_id} className="flex justify-between gap-2">
                    <span>
                      {item.title}
                      {(item.quantity ?? 1) > 1
                        ? ` × ${formatPersianDigits(item.quantity ?? 1)}`
                        : ""}
                    </span>
                    <span className="font-heading tabular-nums">
                      {formatToman(item.line_total_toman)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1.5 rounded-base border-2 border-border bg-secondary-background p-4 text-sm tabular-nums">
            <div className="flex justify-between">
              <span className="text-foreground/75">جمع پرداخت آنلاین:</span>
              <span className="font-heading">{formatToman(receipt.total_online_toman)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground/75">جمع پرداخت حضوری در کافه:</span>
              <span className="font-heading">{formatToman(receipt.total_in_person_toman)}</span>
            </div>
            <hr className="my-2 border-t-2 border-border" />
            <div className="flex justify-between text-base font-heading">
              <span>مبلغ کل رزرو:</span>
              <span>{formatToman(receipt.grand_total_toman)}</span>
            </div>
          </div>
        </CardContent>

        <CardFooter className="flex flex-wrap gap-3">
          <Link
            href={
              receipt.venue_slug ? `/venues/${encodeURIComponent(receipt.venue_slug)}` : restartHref
            }
            className={buttonVariants({ variant: "default" })}
          >
            بازگشت به صفحه مجموعه
          </Link>
          <Link href="/" className={buttonVariants({ variant: "neutral" })}>
            صفحه اصلی
          </Link>
        </CardFooter>
      </Card>
    );
  }

  if ((receiptError || !receipt) && !hasExplicitFailure) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg text-red-700">دریافت رسید رزرو ناموفق بود</CardTitle>
        </CardHeader>
        <CardContent>
          <Alert className="bg-red-100 text-red-950">
            <AlertDescription>
              {receiptError ?? "دریافت جزئیات رسید با خطا مواجه شد."}
            </AlertDescription>
          </Alert>
        </CardContent>
        <CardFooter className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            onClick={() => setReceiptFetchNonce((prev) => prev + 1)}
            className="min-h-11"
          >
            تلاش مجدد دریافت رسید
          </Button>
          <Link
            href="/my-bookings"
            className={buttonVariants({ variant: "neutral", size: "lg" })}
          >
            مشاهده رزروهای من
          </Link>
          <Link
            href={restartHref}
            className={buttonVariants({ variant: "neutral", size: "lg" })}
          >
            بازگشت به صفحه مجموعه
          </Link>
        </CardFooter>
      </Card>
    );
  }

  const isTimeout = paymentStatus === "TIMEOUT";
  const isCancelled = paymentStatus === "CANCELLED";
  const showRefundNotice = refundRequired === "true" || refundRequired === "1";

  return (
    <Card className="mx-auto max-w-xl overflow-hidden bg-secondary-background pt-0">
      <CardHeader className="border-b-2 border-border bg-red-100 py-(--card-spacing)">
        <div className="mb-1 inline-flex size-10 items-center justify-center rounded-base border-2 border-border bg-secondary-background">
          <XCircle className="size-5 text-red-700" strokeWidth={2} />
        </div>
        <CardTitle className="text-lg text-red-900">
          {isTimeout
            ? "زمان پرداخت در درگاه به پایان رسید"
            : isCancelled
              ? "پرداخت لغو شد."
              : "پرداخت آنلاین ناموفق بود"}
        </CardTitle>
        <CardDescription className="text-foreground">
          {isTimeout
            ? "به دلیل اتمام زمان تراکنش، پرداخت تکمیل نشد."
            : isCancelled
              ? "پرداخت توسط شما لغو شد. برای تلاش دوباره به «رزروهای من» بروید."
              : "تراکنش بانکی تکمیل نشد. در صورت فعال بودن قفل رزرو می‌توانید دوباره تلاش کنید."}
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {showRefundNotice ? (
          <Alert className="bg-amber-100 text-[13px]">
            <AlertDescription>
              در صورت کسر وجه از حساب شما، مبلغ به‌صورت خودکار به کارت بانکی شما بازگردانده می‌شود.
            </AlertDescription>
          </Alert>
        ) : null}

        {retryError ? (
          <Alert className="bg-red-100 text-red-950">
            <AlertDescription>{retryError}</AlertDescription>
          </Alert>
        ) : null}
      </CardContent>

      <CardFooter className="flex flex-wrap gap-3">
        {isCancelled ? (
          <Link
            href="/my-bookings"
            className={buttonVariants({ variant: "default", size: "lg" })}
          >
            تلاش دوباره در رزروهای من
          </Link>
        ) : !lockExpired ? (
          <Button
            type="button"
            disabled={retryingPayment}
            onClick={() => void handleRetryPayment()}
            className="min-h-11"
          >
            {retryingPayment ? "در حال انتقال به درگاه" : "تلاش مجدد پرداخت"}
          </Button>
        ) : null}

        <Link href={restartHref} className={buttonVariants({ variant: "neutral", size: "lg" })}>
          شروع مجدد رزرو
        </Link>
      </CardFooter>
    </Card>
  );
}

export default function BookingCallbackPage() {
  return (
    <Suspense
      fallback={
        <Card className="mx-auto max-w-xl bg-secondary-background p-6 text-sm font-heading">
          در حال بررسی وضعیت پرداخت
        </Card>
      }
    >
      <BookingCallbackContent />
    </Suspense>
  );
}
