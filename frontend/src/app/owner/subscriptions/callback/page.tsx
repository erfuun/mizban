"use client";

import Link from "next/link";
import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, XCircle } from "lucide-react";

import { OwnerForbidden } from "@/components/OwnerForbidden";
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
import { ApiError, getOwnerVenueSubscription, type VenueSubscriptionOut } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatPersianDigits } from "@/lib/jalali";
import { mapSubscriptionErrorToPersian } from "@/lib/owner";

function OwnerSubscriptionCallbackContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();

  const rawVenueId = searchParams.get("venue_id");
  const paymentStatus = searchParams.get("payment_status");
  const trackingCode = searchParams.get("tracking_code");

  const parsedVenueId = rawVenueId ? Number(rawVenueId) : NaN;
  const hasValidVenueId = Number.isInteger(parsedVenueId) && parsedVenueId > 0;

  const isTimeout = paymentStatus === "TIMEOUT";
  const isFailed = paymentStatus === "FAILED";
  const isCancelled = paymentStatus === "CANCELLED";
  const hasExplicitFailure = isFailed || isTimeout || isCancelled;

  const queryString = searchParams.toString();
  const loginNextPath = `/owner/subscriptions/callback${queryString ? `?${queryString}` : ""}`;

  const [forbidden, setForbidden] = useState(false);
  const [fetchNonce, setFetchNonce] = useState(0);
  const isAuthorizedOwner = Boolean(!authLoading && user && user.role === "VENUE_OWNER");
  const currentRequestKey =
    hasValidVenueId && isAuthorizedOwner ? `${parsedVenueId}:${fetchNonce}` : "";
  const [fetchState, setFetchState] = useState<{
    key: string;
    subscription: VenueSubscriptionOut | null;
    fetchError: string | null;
  }>({
    key: "",
    subscription: null,
    fetchError: null,
  });

  const loading = Boolean(
    hasValidVenueId && isAuthorizedOwner && fetchState.key !== currentRequestKey
  );
  const subscription = fetchState.key === currentRequestKey ? fetchState.subscription : null;
  const fetchError = fetchState.key === currentRequestKey ? fetchState.fetchError : null;

  const venueDashboardHref = hasValidVenueId ? `/owner/venues/${parsedVenueId}` : "/owner";

  useEffect(() => {
    if (authLoading) {
      return;
    }
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(loginNextPath)}`);
      return;
    }
    if (user.role !== "VENUE_OWNER") {
      return;
    }
    if (!hasValidVenueId) {
      return;
    }

    let active = true;
    const reqKey = currentRequestKey;

    getOwnerVenueSubscription(parsedVenueId)
      .then((data) => {
        if (active) {
          setForbidden(false);
          setFetchState({ key: reqKey, subscription: data, fetchError: null });
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent(loginNextPath)}`);
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
          setForbidden(true);
          return;
        }
        setFetchState({
          key: reqKey,
          subscription: null,
          fetchError: mapSubscriptionErrorToPersian(err),
        });
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, router, loginNextPath, hasValidVenueId, parsedVenueId, currentRequestKey]);

  if (authLoading) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (!user) {
    return null;
  }

  if (user.role !== "VENUE_OWNER" || forbidden) {
    return <OwnerForbidden />;
  }

  if (!hasValidVenueId) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg text-red-700">اطلاعات بازگشت از درگاه ناقص است</CardTitle>
          <CardDescription>
            شناسه مجموعه معتبر نیست. لطفاً به پنل کافه‌دار بازگردید و وضعیت اشتراک را بررسی کنید.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Link href="/owner" className={buttonVariants({ variant: "default" })}>
            بازگشت به پنل کافه‌دار
          </Link>
        </CardFooter>
      </Card>
    );
  }

  if (loading) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی وضعیت پرداخت اشتراک...
      </Card>
    );
  }

  if (hasExplicitFailure) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background pt-0">
        <CardHeader className="border-b-2 border-border bg-red-100 py-(--card-spacing)">
          <div className="mb-1 inline-flex size-10 items-center justify-center rounded-base border-2 border-border bg-secondary-background">
            <XCircle className="size-5 text-red-700" strokeWidth={1.5} />
          </div>
          <CardTitle className="text-lg text-red-900">
            {isTimeout
              ? "زمان پرداخت در درگاه به پایان رسید"
              : isCancelled
                ? "پرداخت اشتراک لغو شد"
                : "پرداخت اشتراک ناموفق بود"}
          </CardTitle>
          <CardDescription className="text-foreground">
            {isTimeout
              ? "به دلیل اتمام زمان تراکنش، پرداخت اشتراک تکمیل نشد."
              : isCancelled
                ? "پرداخت توسط شما لغو شد و اشتراک مجموعه فعال نگردید."
                : "تراکنش بانکی تکمیل نشد و اشتراک مجموعه فعال نگردید."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-3 pt-4">
          <Alert className="bg-amber-100 text-[13px]">
            <AlertDescription>
              می‌توانید به داشبورد مجموعه بازگردید و خرید یا تمدید اشتراک را دوباره انجام دهید. در
              صورت کسر وجه ناموفق، مبلغ از سوی بانک به حساب شما بازگردانده می‌شود.
            </AlertDescription>
          </Alert>
          {trackingCode ? (
            <p className="text-xs text-foreground/75">
              کد پیگیری:{" "}
              <bdi dir="ltr" className="font-mono">
                {trackingCode}
              </bdi>
            </p>
          ) : null}
        </CardContent>

        <CardFooter className="flex flex-wrap gap-3">
          <Link href={venueDashboardHref} className={buttonVariants({ variant: "default" })}>
            بازگشت به داشبورد مجموعه و تلاش مجدد
          </Link>
          <Link href="/owner" className={buttonVariants({ variant: "neutral" })}>
            پنل کافه‌دار
          </Link>
        </CardFooter>
      </Card>
    );
  }

  if (fetchError) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg text-red-700">بررسی وضعیت اشتراک ناموفق بود</CardTitle>
        </CardHeader>
        <CardContent>
          <Alert className="bg-red-100 text-red-950">
            <AlertDescription>{fetchError}</AlertDescription>
          </Alert>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-3">
          <Button type="button" onClick={() => setFetchNonce((prev) => prev + 1)}>
            تلاش مجدد
          </Button>
          <Link href={venueDashboardHref} className={buttonVariants({ variant: "neutral" })}>
            بازگشت به داشبورد مجموعه
          </Link>
        </CardFooter>
      </Card>
    );
  }

  if (subscription?.is_active) {
    return (
      <Card className="mx-auto max-w-xl bg-secondary-background pt-0">
        <CardHeader className="space-y-2 border-b-2 border-border bg-main/25 py-(--card-spacing)">
          <Badge variant="default" className="w-fit gap-1.5 bg-main font-heading">
            <CheckCircle2 className="size-4" strokeWidth={1.5} />
            پرداخت موفق
          </Badge>
          <CardTitle className="text-xl">اشتراک مجموعه فعال شد</CardTitle>
          <CardDescription className="text-foreground">
            اشتراک مجموعه شما با موفقیت ثبت و فعال گردید.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-3 pt-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-base border-2 border-border bg-background p-3">
              <div className="text-xs text-foreground/75">طرح فعال</div>
              <div className="mt-1 font-heading">{subscription.plan_name ?? "—"}</div>
            </div>
            <div className="rounded-base border-2 border-border bg-background p-3">
              <div className="text-xs text-foreground/75">تاریخ انقضا</div>
              <div className="mt-1 font-heading">{subscription.jalali_expires_at ?? "—"}</div>
            </div>
            <div className="rounded-base border-2 border-border bg-background p-3">
              <div className="text-xs text-foreground/75">روزهای باقی‌مانده</div>
              <div className="mt-1 font-heading tabular-nums">
                {formatPersianDigits(subscription.days_remaining)} روز
              </div>
            </div>
          </div>

          {trackingCode ? (
            <div className="rounded-base border-2 border-border bg-background p-3 text-xs">
              <span className="text-foreground/75">کد پیگیری تراکنش: </span>
              <bdi dir="ltr" className="font-mono font-heading">
                {trackingCode}
              </bdi>
            </div>
          ) : null}
        </CardContent>

        <CardFooter className="flex flex-wrap gap-3">
          <Link href={venueDashboardHref} className={buttonVariants({ variant: "default" })}>
            بازگشت به داشبورد مجموعه
          </Link>
          <Link href="/owner" className={buttonVariants({ variant: "neutral" })}>
            پنل کافه‌دار
          </Link>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-xl bg-secondary-background pt-0">
      <CardHeader className="border-b-2 border-border bg-amber-100 py-(--card-spacing)">
        <div className="mb-1 inline-flex size-10 items-center justify-center rounded-base border-2 border-border bg-secondary-background">
          <Clock className="size-5 text-amber-800" strokeWidth={1.5} />
        </div>
        <CardTitle className="text-lg">اشتراک هنوز فعال نشده است</CardTitle>
        <CardDescription className="text-foreground">
          تراکنش هنوز منجر به فعال‌سازی اشتراک نشده است. در صورت نیاز از داشبورد مجموعه وضعیت
          پرداخت‌ها را بررسی کنید.
        </CardDescription>
      </CardHeader>
      <CardFooter className="flex flex-wrap gap-3 pt-4">
        <Button type="button" onClick={() => setFetchNonce((prev) => prev + 1)}>
          بررسی مجدد وضعیت
        </Button>
        <Link href={venueDashboardHref} className={buttonVariants({ variant: "neutral" })}>
          بازگشت به داشبورد مجموعه
        </Link>
      </CardFooter>
    </Card>
  );
}

export default function OwnerSubscriptionCallbackPage() {
  return (
    <Suspense
      fallback={
        <Card className="mx-auto max-w-xl bg-secondary-background p-6 text-sm font-heading">
          در حال بررسی وضعیت پرداخت اشتراک...
        </Card>
      }
    >
      <OwnerSubscriptionCallbackContent />
    </Suspense>
  );
}
