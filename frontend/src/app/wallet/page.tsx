"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Wallet } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError, getMyWallet, type WalletMeOut } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatJalaliDate } from "@/lib/jalali";
import { getWalletDirectionLabel } from "@/lib/my-bookings";
import { formatToman } from "@/lib/panorama";

export default function WalletPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [wallet, setWallet] = useState<WalletMeOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent("/wallet")}`);
      return;
    }

    if (user.role !== "CUSTOMER") {
      let active = true;
      void Promise.resolve().then(() => {
        if (!active) return;
        setWallet(null);
        setErrorMessage("کیف پول فقط برای حساب‌های مشتری در دسترس است.");
        setLoading(false);
      });
      return () => {
        active = false;
      };
    }

    let active = true;
    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setLoading(true);
        setErrorMessage(null);
        return getMyWallet();
      })
      .then((data) => {
        if (active && data !== null) setWallet(data);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent("/wallet")}`);
          return;
        }
        if (err instanceof ApiError && err.status === 403) {
          setErrorMessage("کیف پول فقط برای حساب‌های مشتری در دسترس است.");
          return;
        }
        setErrorMessage("دریافت اطلاعات کیف پول با خطا مواجه شد. لطفاً دوباره تلاش کنید.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, router]);

  if (authLoading) {
    return (
      <Card className="mx-auto max-w-3xl bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (!user) {
    return null;
  }

  const entries = (wallet?.entries ?? []).slice(0, 20);

  return (
    <section className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-heading">
            <Wallet className="size-6" strokeWidth={1.75} />
            کیف پول من
          </h1>
          <p className="text-sm text-foreground/80">موجودی فعلی و آخرین ۲۰ تراکنش دفتر کل کیف پول</p>
        </div>
        <Link href="/venues" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          مشاهده کافه‌ها
        </Link>
      </div>

      {errorMessage ? (
        <Alert className="bg-red-100 text-red-950">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="bg-main text-main-foreground">
        <CardHeader>
          <CardDescription className="text-main-foreground/85">موجودی فعلی کیف پول</CardDescription>
          <CardTitle className="text-3xl tabular-nums">
            {loading ? "..." : formatToman(wallet?.balance_toman ?? 0)}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm leading-relaxed text-main-foreground/90">
            موجودی کیف پول غیرقابل برداشت است و فقط برای پرداخت رزروهای بعدی شما در میزبان استفاده
            می‌شود.
          </p>
        </CardContent>
      </Card>

      <Card className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">تراکنش‌های اخیر</CardTitle>
          <CardDescription>آخرین ۲۰ گردش ثبت‌شده در دفتر کل کیف پول</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-foreground/75">در حال بارگذاری تراکنش‌ها...</p>
          ) : entries.length === 0 ? (
            <div className="rounded-base border-2 border-border bg-background p-6 text-center text-sm text-foreground/80">
              هنوز هیچ تراکنشی در کیف پول شما ثبت نشده است.
            </div>
          ) : (
            <ul className="space-y-3">
              {entries.map((entry) => {
                const isCredit = entry.direction.toLowerCase() === "credit";
                return (
                  <li
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-background p-4"
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-base border-2 border-border ${
                          isCredit ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="size-4" strokeWidth={2} />
                        ) : (
                          <ArrowUpRight className="size-4" strokeWidth={2} />
                        )}
                      </span>
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-heading">
                            {entry.reason || getWalletDirectionLabel(entry.direction)}
                          </span>
                          <Badge variant="neutral" className="text-xs">
                            {getWalletDirectionLabel(entry.direction)}
                          </Badge>
                        </div>
                        <p className="text-xs text-foreground/70 tabular-nums">
                          {formatJalaliDate(entry.created_at, { includeTime: true })}
                        </p>
                      </div>
                    </div>

                    <div
                      dir="ltr"
                      className={`text-base font-heading tabular-nums ${
                        isCredit ? "text-emerald-700" : "text-red-700"
                      }`}
                    >
                      {isCredit ? "+" : "-"}
                      {formatToman(Math.abs(entry.amount_toman))}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
