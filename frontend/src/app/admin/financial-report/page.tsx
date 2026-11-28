"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";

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
  type FinancialReportWalletRowOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatJalaliDate } from "@/lib/jalali";
import { formatToman } from "@/lib/panorama";

const PAGE_SIZE = 50;
const PAYMENT_STATUS_OPTIONS = ["INITIATED", "PENDING", "SUCCESS", "FAILED", "TIMEOUT"] as const;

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
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent("/admin/financial-report")}`);
      return;
    }

    let active = true;
    setLoading(true);
    setErrorMessage(null);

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
        setHasMore(
          data.payments.rows.length === PAGE_SIZE || data.wallet.rows.length === PAGE_SIZE
        );
        setForbidden(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent("/admin/financial-report")}`);
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
          setForbidden(true);
          setErrorMessage(mapFinancialReportErrorToPersian(err));
          return;
        }
        setErrorMessage(mapFinancialReportErrorToPersian(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, fromDate, toDate, paymentStatus, router]);

  async function handleShowMore() {
    setLoadingMore(true);
    setErrorMessage(null);
    try {
      const nextOffset = Math.max(paymentRows.length, walletRows.length);
      const data = await getFinancialReport({
        ...(fromDate ? { from_date: fromDate } : {}),
        ...(toDate ? { to_date: toDate } : {}),
        ...(paymentStatus ? { payment_status: paymentStatus } : {}),
        limit: PAGE_SIZE,
        offset: nextOffset,
      });
      setReport(data);
      setPaymentRows((prev) => [...prev, ...data.payments.rows]);
      setWalletRows((prev) => [...prev, ...data.wallet.rows]);
      setHasMore(
        data.payments.rows.length === PAGE_SIZE || data.wallet.rows.length === PAGE_SIZE
      );
    } catch (err) {
      setErrorMessage(mapFinancialReportErrorToPersian(err));
    } finally {
      setLoadingMore(false);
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

      {/* Filters */}
      <Card className="bg-secondary-background">
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="report-from-date" className="text-xs">
              از تاریخ (تهران)
            </Label>
            <JalaliDatePicker
              id="report-from-date"
              ariaLabel="از تاریخ"
              value={fromDate}
              onChange={setFromDate}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="report-to-date" className="text-xs">
              تا تاریخ (تهران)
            </Label>
            <JalaliDatePicker
              id="report-to-date"
              ariaLabel="تا تاریخ"
              value={toDate}
              onChange={setToDate}
            />
          </div>

          <div className="space-y-1.5">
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
                <SelectValue>{paymentStatus || "همه"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه</SelectItem>
                {PAYMENT_STATUS_OPTIONS.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {errorMessage ? (
        <Alert className="bg-red-100 text-red-950">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {loading || !report ? (
        <Card className="bg-secondary-background p-6 text-sm font-heading">
          در حال دریافت گزارش مالی...
        </Card>
      ) : (
        <div className="space-y-6">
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
                    {status}: {statusCount}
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
                        <TableCell className="text-xs font-heading">{row.status}</TableCell>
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
                  <div className="text-xs text-foreground/75">مجموع واریز (CREDIT)</div>
                  <div className="mt-1 font-heading">
                    {formatToman(report.wallet.total_credit_toman)}
                  </div>
                </div>
                <div className="rounded-base border-2 border-border bg-background p-3">
                  <div className="text-xs text-foreground/75">مجموع برداشت (DEBIT)</div>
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
                        <TableCell className="text-xs font-heading">{row.type}</TableCell>
                        <TableCell className="font-heading">
                          {formatToman(row.amount_toman)}
                        </TableCell>
                        <TableCell>{formatToman(row.balance_after_toman)}</TableCell>
                        <TableCell className="text-xs">{row.reason}</TableCell>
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

          {/* Subscriptions Section (Always empty until FR-27) */}
          <Card className="bg-secondary-background">
            <CardHeader>
              <CardTitle className="text-lg">اشتراک‌ها</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2 text-sm">
                <div className="rounded-base border-2 border-border bg-background p-3">
                  <div className="text-xs text-foreground/75">مجموع اشتراک‌ها</div>
                  <div className="mt-1 font-heading">
                    {formatToman(report.subscriptions.total_toman)}
                  </div>
                </div>
                <div className="rounded-base border-2 border-border bg-background p-3">
                  <div className="text-xs text-foreground/75">تعداد</div>
                  <div className="mt-1 font-heading">{report.subscriptions.count}</div>
                </div>
              </div>
              {report.subscriptions.rows.length === 0 ? (
                <p className="text-sm text-foreground/70">
                  هنوز پرداخت آنلاین اشتراکی ثبت نشده است (تا پیاده‌سازی FR-27 خالی است).
                </p>
              ) : null}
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
