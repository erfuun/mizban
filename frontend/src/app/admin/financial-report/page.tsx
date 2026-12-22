"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";

import { AdminNav } from "@/components/AdminNav";
import { JalaliDatePicker } from "@/components/JalaliDatePicker";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  ApiError,
  getFinancialReport,
  type FinancialReportOut,
  type FinancialReportPaymentRowOut,
  type FinancialReportSubscriptionRowOut,
  type FinancialReportWalletRowOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatJalaliDate } from "@/lib/jalali";
import { getSubscriptionPaymentStatusLabel } from "@/lib/owner";
import { formatToman } from "@/lib/panorama";

const PAGE_SIZE = 50;
const PAYMENT_STATUS_OPTIONS = ["INITIATED", "PENDING", "SUCCESS", "FAILED", "TIMEOUT"] as const;

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  INITIATED: "آغاز شده",
  PENDING: "در انتظار پرداخت",
  SUCCESS: "موفق",
  FAILED: "ناموفق",
  TIMEOUT: "منقضی‌شده",
};

const WALLET_TYPE_LABELS: Record<string, string> = {
  CREDIT: "واریز",
  DEBIT: "برداشت",
};

const WALLET_REASON_LABELS: Record<string, string> = {
  CANCELLATION_REFUND: "بازپرداخت لغو رزرو",
  BOOKING_CANCEL_REFUND: "بازپرداخت لغو رزرو",
  BOOKING_PAYMENT: "پرداخت رزرو",
  BOOKING_DEBIT: "برداشت بابت رزرو",
  WALLET_TOPUP: "شارژ کیف پول",
  ADMIN_ADJUSTMENT: "تعدیل مدیر",
};

function getPaymentStatusLabel(status: string): string {
  return PAYMENT_STATUS_LABELS[status] ?? "نامشخص";
}

function getWalletTypeLabel(type: string): string {
  return WALLET_TYPE_LABELS[type] ?? "نامشخص";
}

function getWalletReasonLabel(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) return "—";
  if (WALLET_REASON_LABELS[trimmed]) return WALLET_REASON_LABELS[trimmed];
  if (/^[A-Z0-9_]+$/.test(trimmed)) return "—";
  return trimmed;
}

function mapFinancialReportErrorToPersian(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403 || err.errorCode === "FORBIDDEN") {
      return "فقط مدیران کل پلتفرم به گزارش مالی دسترسی دارند.";
    }
    if (err.status === 422 || err.errorCode === "VALIDATION_ERROR") {
      return "بازه یا فرمت تاریخ انتخاب‌شده معتبر نیست.";
    }
  }
  return "خطایی در دریافت گزارش مالی رخ داد.";
}

export default function AdminFinancialReportPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");

  const [report, setReport] = useState<FinancialReportOut | null>(null);
  const [paymentRows, setPaymentRows] = useState<FinancialReportPaymentRowOut[]>([]);
  const [walletRows, setWalletRows] = useState<FinancialReportWalletRowOut[]>([]);
  const [subscriptionRows, setSubscriptionRows] = useState<FinancialReportSubscriptionRowOut[]>([]);
  const [settledKey, setSettledKey] = useState("");
  const [loadingMoreKey, setLoadingMoreKey] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [hasMorePayments, setHasMorePayments] = useState(false);
  const [hasMoreWallet, setHasMoreWallet] = useState(false);
  const [hasMoreSubscriptions, setHasMoreSubscriptions] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [errorState, setErrorState] = useState<{ key: string; message: string | null }>({
    key: "",
    message: null,
  });
  const [reloadNonce, setReloadNonce] = useState(0);
  const filterGenRef = useRef(0);

  const requestKey =
    !authLoading && user ? `${fromDate}|${toDate}|${paymentStatus}|${reloadNonce}` : "";
  const loading = Boolean(requestKey && settledKey !== requestKey);
  const loadingMore = Boolean(requestKey && loadingMoreKey === requestKey);
  const errorMessage = errorState.key === requestKey ? errorState.message : null;

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent("/admin/financial-report")}`);
      return;
    }

    let active = true;
    const reqKey = requestKey;
    filterGenRef.current += 1;

    getFinancialReport({
      ...(fromDate ? { from_date: fromDate } : {}),
      ...(toDate ? { to_date: toDate } : {}),
      ...(paymentStatus ? { payment_status: paymentStatus } : {}),
      limit: PAGE_SIZE,
      offset: 0,
    })
      .then((data) => {
        if (!active) return;
        setReport(data);
        setPaymentRows(data.payments.rows);
        setWalletRows(data.wallet.rows);
        setSubscriptionRows(data.subscriptions.rows);
        const nextPayMore = data.payments.rows.length === PAGE_SIZE;
        const nextWalletMore = data.wallet.rows.length === PAGE_SIZE;
        const nextSubMore = data.subscriptions.rows.length === PAGE_SIZE;
        setHasMorePayments(nextPayMore);
        setHasMoreWallet(nextWalletMore);
        setHasMoreSubscriptions(nextSubMore);
        setHasMore(nextPayMore || nextWalletMore || nextSubMore);
        setForbidden(false);
        setErrorState({ key: reqKey, message: null });
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent("/admin/financial-report")}`);
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
          setForbidden(true);
          setErrorState({ key: reqKey, message: mapFinancialReportErrorToPersian(err) });
          return;
        }
        setErrorState({ key: reqKey, message: mapFinancialReportErrorToPersian(err) });
      })
      .finally(() => {
        if (active) setSettledKey(reqKey);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, fromDate, toDate, paymentStatus, router, requestKey]);

  async function handleShowMore() {
    const gen = filterGenRef.current;
    const reqKey = requestKey;
    setLoadingMoreKey(reqKey);
    setErrorState({ key: reqKey, message: null });
    try {
      const [payData, walletData, subData] = await Promise.all([
        hasMorePayments
          ? getFinancialReport({
              ...(fromDate ? { from_date: fromDate } : {}),
              ...(toDate ? { to_date: toDate } : {}),
              ...(paymentStatus ? { payment_status: paymentStatus } : {}),
              limit: PAGE_SIZE,
              offset: paymentRows.length,
            })
          : Promise.resolve(null),
        hasMoreWallet
          ? getFinancialReport({
              ...(fromDate ? { from_date: fromDate } : {}),
              ...(toDate ? { to_date: toDate } : {}),
              ...(paymentStatus ? { payment_status: paymentStatus } : {}),
              limit: PAGE_SIZE,
              offset: walletRows.length,
            })
          : Promise.resolve(null),
        hasMoreSubscriptions
          ? getFinancialReport({
              ...(fromDate ? { from_date: fromDate } : {}),
              ...(toDate ? { to_date: toDate } : {}),
              ...(paymentStatus ? { payment_status: paymentStatus } : {}),
              limit: PAGE_SIZE,
              offset: subscriptionRows.length,
            })
          : Promise.resolve(null),
      ]);
      if (filterGenRef.current !== gen) return;
      const latest = payData ?? walletData ?? subData;
      if (latest) setReport(latest);
      if (payData) {
        setPaymentRows((prev) => [...prev, ...payData.payments.rows]);
      }
      if (walletData) {
        setWalletRows((prev) => [...prev, ...walletData.wallet.rows]);
      }
      if (subData) {
        setSubscriptionRows((prev) => [...prev, ...subData.subscriptions.rows]);
      }
      const nextPayMore = payData ? payData.payments.rows.length === PAGE_SIZE : hasMorePayments;
      const nextWalletMore = walletData ? walletData.wallet.rows.length === PAGE_SIZE : hasMoreWallet;
      const nextSubMore = subData
        ? subData.subscriptions.rows.length === PAGE_SIZE
        : hasMoreSubscriptions;
      setHasMorePayments(nextPayMore);
      setHasMoreWallet(nextWalletMore);
      setHasMoreSubscriptions(nextSubMore);
      setHasMore(nextPayMore || nextWalletMore || nextSubMore);
    } catch (err) {
      if (filterGenRef.current !== gen) return;
      setErrorState({ key: reqKey, message: mapFinancialReportErrorToPersian(err) });
    } finally {
      if (filterGenRef.current === gen) {
        setLoadingMoreKey(null);
      }
    }
  }

  if (authLoading) {
    return (
      <Card className="bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (forbidden) {
    return (
      <Card role="alert" className="bg-red-100">
        <CardContent className="space-y-3 text-sm text-red-950">
          <p className="font-heading">
            {errorMessage ?? "فقط مدیران کل پلتفرم به گزارش مالی دسترسی دارند."}
          </p>
          <Link href="/" className={buttonVariants({ variant: "default", size: "sm" })}>
            بازگشت به صفحه اصلی
          </Link>
        </CardContent>
      </Card>
    );
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-heading">گزارش مالی پلتفرم</h1>
          <p className="text-sm text-foreground/80">
            مجموع تراکنش‌های پرداخت آنلاین، دفتر کل کیف پول و بخش اشتراک‌ها بر اساس تاریخ تهران
          </p>
        </div>
        <Link href="/" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          بازگشت به صفحه اصلی
        </Link>
      </div>

      <AdminNav current="financial" />

      {/* Filters */}
      <Card className="bg-secondary-background">
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="report-from-date" className="text-xs">
              از تاریخ
            </Label>
            <JalaliDatePicker
              id="report-from-date"
              ariaLabel="از تاریخ"
              value={fromDate}
              onChange={setFromDate}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="report-to-date" className="text-xs">
              تا تاریخ
            </Label>
            <JalaliDatePicker
              id="report-to-date"
              ariaLabel="تا تاریخ"
              value={toDate}
              onChange={setToDate}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="report-payment-status" className="text-xs">
              وضعیت پرداخت (فیلتر ردیف‌ها)
            </Label>
            <Select
              value={paymentStatus || "all"}
              onValueChange={(val) => setPaymentStatus(!val || val === "all" ? "" : val)}
            >
              <SelectTrigger
                id="report-payment-status"
                aria-label="وضعیت پرداخت"
                className="min-w-[160px]"
              >
                <SelectValue>
                  {paymentStatus ? getPaymentStatusLabel(paymentStatus) : "همه"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه</SelectItem>
                {PAYMENT_STATUS_OPTIONS.map((status) => (
                  <SelectItem key={status} value={status}>
                    {getPaymentStatusLabel(status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {errorMessage ? (
        <Alert className="flex flex-wrap items-center justify-between gap-3 bg-red-100 text-red-950">
          <AlertDescription>
            {report ? `دادهٔ قدیمی نمایش داده می‌شود — ${errorMessage}` : errorMessage}
          </AlertDescription>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => setReloadNonce((prev) => prev + 1)}
          >
            تلاش مجدد
          </Button>
        </Alert>
      ) : null}

      {!report ? (
        loading ? (
          <Card className="bg-secondary-background p-6 text-sm font-heading">
            در حال دریافت گزارش مالی...
          </Card>
        ) : null
      ) : (
        <div className="space-y-6">
          {loading ? (
            <Alert className="bg-background p-3 text-xs">
              <AlertDescription>در حال به‌روزرسانی گزارش مالی...</AlertDescription>
            </Alert>
          ) : null}
          {/* Payments Totals & Rows */}
          <Card className="bg-secondary-background">
            <CardHeader>
              <CardTitle className="text-lg">پرداخت‌های آنلاین</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-base border-2 border-border bg-main/30 p-3 text-sm">
                  <div className="text-xs text-foreground/75">
                    مجموع پرداخت‌های موفق (کل بازه فیلتر)
                  </div>
                  <div className="mt-1 text-lg font-heading">
                    {formatToman(report.payments.total_toman)}
                  </div>
                </div>
                <div className="rounded-base border-2 border-border bg-background p-3 text-sm">
                  <div className="text-xs text-foreground/75">
                    تعداد کل تراکنش‌ها (کل بازه فیلتر)
                  </div>
                  <div className="mt-1 text-lg font-heading">{report.payments.count}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                {Object.entries(report.payments.counts_by_status).map(([status, statusCount]) => (
                  <Badge key={status} variant="neutral">
                    {getPaymentStatusLabel(status)}: {statusCount}
                  </Badge>
                ))}
              </div>

              {paymentRows.length === 0 ? (
                <p className="text-sm text-foreground/70">تراکنش پرداختی در این بازه یافت نشد.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-main/25">
                      <TableHead>شناسه</TableHead>
                      <TableHead>رزرو</TableHead>
                      <TableHead>شناسه مشتری</TableHead>
                      <TableHead>درگاه</TableHead>
                      <TableHead>مبلغ</TableHead>
                      <TableHead>وضعیت</TableHead>
                      <TableHead>تاریخ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paymentRows.map((row) => (
                      <TableRow key={row.id} className="bg-secondary-background">
                        <TableCell className="font-mono text-xs">{row.id}</TableCell>
                        <TableCell className="font-heading">#{row.booking_id}</TableCell>
                        <TableCell>{row.customer_id}</TableCell>
                        <TableCell>{row.provider_name}</TableCell>
                        <TableCell className="font-heading">
                          {formatToman(row.amount_toman)}
                        </TableCell>
                        <TableCell className="text-xs font-heading">
                          {getPaymentStatusLabel(row.status)}
                        </TableCell>
                        <TableCell className="text-xs text-foreground/75">
                          {formatJalaliDate(row.created_at, { includeTime: true })}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {/* Wallet Section */}
          <Card className="bg-secondary-background">
            <CardHeader>
              <CardTitle className="text-lg">تراکنش‌های کیف پول</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3 text-sm">
                <div className="rounded-base border-2 border-border bg-main/30 p-3">
                  <div className="text-xs text-foreground/75">مجموع واریز</div>
                  <div className="mt-1 font-heading">
                    {formatToman(report.wallet.total_credit_toman)}
                  </div>
                </div>
                <div className="rounded-base border-2 border-border bg-background p-3">
                  <div className="text-xs text-foreground/75">مجموع برداشت</div>
                  <div className="mt-1 font-heading">
                    {formatToman(report.wallet.total_debit_toman)}
                  </div>
                </div>
                <div className="rounded-base border-2 border-border bg-background p-3">
                  <div className="text-xs text-foreground/75">تعداد کل ردیف‌های کیف پول</div>
                  <div className="mt-1 font-heading">{report.wallet.count}</div>
                </div>
              </div>

              {walletRows.length === 0 ? (
                <p className="text-sm text-foreground/70">تراکنش کیف پولی در این بازه یافت نشد.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-main/25">
                      <TableHead>شناسه</TableHead>
                      <TableHead>کاربر</TableHead>
                      <TableHead>نوع</TableHead>
                      <TableHead>مبلغ</TableHead>
                      <TableHead>مانده پس از تراکنش</TableHead>
                      <TableHead>دلیل</TableHead>
                      <TableHead>رزرو</TableHead>
                      <TableHead>تاریخ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {walletRows.map((row) => (
                      <TableRow key={row.id} className="bg-secondary-background">
                        <TableCell className="font-mono text-xs">{row.id}</TableCell>
                        <TableCell>{row.user_id}</TableCell>
                        <TableCell className="text-xs font-heading">
                          {getWalletTypeLabel(row.type)}
                        </TableCell>
                        <TableCell className="font-heading">
                          {formatToman(row.amount_toman)}
                        </TableCell>
                        <TableCell>{formatToman(row.balance_after_toman)}</TableCell>
                        <TableCell className="text-xs">{getWalletReasonLabel(row.reason)}</TableCell>
                        <TableCell className="text-xs">
                          {row.booking_id !== null ? `#${row.booking_id}` : "—"}
                        </TableCell>
                        <TableCell className="text-xs text-foreground/75">
                          {formatJalaliDate(row.created_at, { includeTime: true })}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {/* Subscriptions Section */}
          <Card className="bg-secondary-background">
            <CardHeader>
              <CardTitle className="text-lg">اشتراک‌ها</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 text-sm tabular-nums sm:grid-cols-2">
                <div className="rounded-base border-2 border-border bg-background p-3">
                  <div className="text-[13px] text-foreground/75">مجموع اشتراک‌ها</div>
                  <div className="mt-1 font-heading">
                    {formatToman(report.subscriptions.total_toman)}
                  </div>
                </div>
                <div className="rounded-base border-2 border-border bg-background p-3">
                  <div className="text-[13px] text-foreground/75">تعداد</div>
                  <div className="mt-1 font-heading">{report.subscriptions.count}</div>
                </div>
              </div>
              {subscriptionRows.length === 0 ? (
                <p className="text-sm text-foreground/70">
                  هنوز پرداخت آنلاین اشتراکی ثبت نشده است.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow className="bg-main/25">
                      <TableHead>شناسه</TableHead>
                      <TableHead>مجموعه</TableHead>
                      <TableHead>طرح</TableHead>
                      <TableHead>شناسه مالک</TableHead>
                      <TableHead>درگاه</TableHead>
                      <TableHead>مبلغ</TableHead>
                      <TableHead>وضعیت</TableHead>
                      <TableHead>شناسه اشتراک</TableHead>
                      <TableHead>تاریخ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {subscriptionRows.map((row) => (
                      <TableRow key={row.id} className="bg-secondary-background">
                        <TableCell className="font-mono text-xs">{row.id}</TableCell>
                        <TableCell className="font-heading">#{row.venue_id}</TableCell>
                        <TableCell className="font-heading">{row.plan_name}</TableCell>
                        <TableCell>{row.owner_id}</TableCell>
                        <TableCell className="text-xs">
                          {row.provider_name === "direct"
                            ? "فعال‌سازی مستقیم"
                            : row.provider_name}
                        </TableCell>
                        <TableCell className="font-heading">
                          {row.amount_toman === 0 ? "رایگان" : formatToman(row.amount_toman)}
                        </TableCell>
                        <TableCell className="text-xs font-heading">
                          {getSubscriptionPaymentStatusLabel(row.status)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {row.venue_subscription_id !== null
                            ? `#${row.venue_subscription_id}`
                            : "—"}
                        </TableCell>
                        <TableCell className="text-xs text-foreground/75">
                          {formatJalaliDate(row.created_at, { includeTime: true })}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {hasMore ? (
            <div>
              <Button
                type="button"
                variant="neutral"
                size="sm"
                disabled={loadingMore}
                onClick={() => void handleShowMore()}
              >
                {loadingMore ? "در حال بارگذاری..." : "نمایش ردیف‌های بیشتر"}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
