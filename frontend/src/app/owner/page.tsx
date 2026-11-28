"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { ArrowLeft, Store } from "lucide-react";

import { OwnerForbidden } from "@/components/OwnerForbidden";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ApiError,
  getOwnerVenueSubscription,
  listOwnerVenues,
  type VenueOwnerOut,
  type VenueSubscriptionOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { getSubscriptionBadge, isForbiddenError, OWNER_EMPTY_VENUES_TEXT } from "@/lib/owner";

interface VenueWithSubscription {
  venue: VenueOwnerOut;
  subscription: VenueSubscriptionOut | null;
}

export default function OwnerVenuesPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [items, setItems] = useState<VenueWithSubscription[]>([]);
  const [loadedUserId, setLoadedUserId] = useState<number | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOwnerRole = user?.role === "VENUE_OWNER" || user?.role === "ADMIN";
  const loading = Boolean(user && isOwnerRole && loadedUserId !== user.id && !error && !forbidden);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent("/owner")}`);
      return;
    }
    if (!isOwnerRole) {
      return;
    }

    let active = true;
    const targetUserId = user.id;

    listOwnerVenues()
      .then(async (venues) => {
        const subs = await Promise.all(
          venues.map((v) => getOwnerVenueSubscription(v.id).catch(() => null))
        );
        if (!active) return;
        setItems(venues.map((venue, index) => ({ venue, subscription: subs[index] ?? null })));
        setError(null);
        setForbidden(false);
        setLoadedUserId(targetUserId);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent("/owner")}`);
          return;
        }
        if (isForbiddenError(err)) {
          setForbidden(true);
          return;
        }
        setError("دریافت فهرست مجموعه‌های شما با خطا مواجه شد.");
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, isOwnerRole, router]);

  if (authLoading || (!user && !authLoading)) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-48 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        <div className="h-32 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
      </div>
    );
  }

  if (!isOwnerRole || forbidden) {
    return <OwnerForbidden />;
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-heading">
            <Store className="size-5" strokeWidth={1.5} />
            پنل مالک مجموعه
          </h1>
          <p className="text-sm text-foreground/80">
            مدیریت فضاها، تعرفه میزها، مسدودسازی اسلات‌ها و مشاهده رزروهای مجموعه‌های شما
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/owner/venues/new"
            className={buttonVariants({ variant: "default", size: "sm" })}
          >
            ثبت مجموعه جدید
          </Link>
          <Link href="/venues" className={buttonVariants({ variant: "neutral", size: "sm" })}>
            مشاهده صفحه عمومی
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="h-44 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
          <div className="h-44 rounded-base border-2 border-border bg-secondary-background shadow-shadow" />
        </div>
      ) : error ? (
        <Alert className="bg-red-100 text-red-950">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <Card className="space-y-4 bg-secondary-background p-8 text-center">
          <p className="text-sm font-heading text-foreground/75">{OWNER_EMPTY_VENUES_TEXT}</p>
          <div>
            <Link
              href="/owner/venues/new"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              ثبت مجموعه جدید
            </Link>
          </div>
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          {items.map(({ venue, subscription }) => {
            const subBadge = getSubscriptionBadge(subscription);

            const toneClasses =
              subBadge.tone === "emerald"
                ? "bg-main text-main-foreground"
                : subBadge.tone === "amber"
                  ? "bg-amber-300 text-foreground"
                  : subBadge.tone === "neutral"
                    ? "bg-stone-200 text-foreground"
                    : "bg-red-200 text-red-950";

            return (
              <Card key={venue.id} className="justify-between bg-secondary-background">
                <CardHeader className="gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-lg">
                      <bdi>{venue.name}</bdi>
                    </CardTitle>
                    <Badge
                      variant="default"
                      className={venue.is_approved ? "bg-main font-heading" : "bg-stone-200"}
                    >
                      {venue.is_approved ? "تایید شده" : "در انتظار تایید"}
                    </Badge>
                  </div>
                  <p className="text-[13px] font-mono text-foreground/70">
                    <bdi dir="ltr">/{venue.slug}</bdi>
                  </p>
                </CardHeader>

                <CardContent>
                  <div className="space-y-1.5 rounded-base border-2 border-border bg-background p-3 text-[13px] tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-foreground/75">وضعیت اشتراک:</span>
                      <Badge variant="default" className={toneClasses}>
                        {subBadge.label}
                      </Badge>
                    </div>
                    {subscription?.plan_name ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-foreground/75">طرح:</span>
                        <span className="font-heading">{subscription.plan_name}</span>
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-foreground/75">اعتبار:</span>
                      <span className="font-heading">{subBadge.detail}</span>
                    </div>
                    {subscription?.jalali_expires_at ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-foreground/75">انقضا:</span>
                        <span className="font-heading">{subscription.jalali_expires_at}</span>
                      </div>
                    ) : null}
                  </div>
                </CardContent>

                <CardFooter>
                  <Link
                    href={`/owner/venues/${venue.id}`}
                    className={`${buttonVariants({ variant: "default", size: "lg" })} w-full`}
                  >
                    مدیریت مجموعه
                    <ArrowLeft className="size-4" strokeWidth={1.5} />
                  </Link>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
