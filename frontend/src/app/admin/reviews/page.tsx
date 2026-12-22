"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import { Star } from "lucide-react";

import { AdminNav } from "@/components/AdminNav";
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
  ApiError,
  hideReview,
  listAdminReviews,
  listAdminVenues,
  showReview,
  type ReviewAdminOut,
  type VenueAdminItemOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatJalaliDate, formatPersianDigits, formatReviewerDisplayName } from "@/lib/jalali";

const PAGE_SIZE = 20;

function mapAdminReviewErrorToPersian(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403 || err.errorCode === "FORBIDDEN") {
      return "فقط مدیران پلتفرم به مدیریت نظرها دسترسی دارند.";
    }
    if (err.status === 404 || err.errorCode === "NOT_FOUND") {
      return "نظر مورد نظر یافت نشد.";
    }
  }
  return "خطایی در دریافت یا به‌روزرسانی نظرها رخ داد.";
}

export default function AdminReviewsPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [venues, setVenues] = useState<VenueAdminItemOut[]>([]);
  const [venueIdFilter, setVenueIdFilter] = useState<string>("");
  const [visibilityFilter, setVisibilityFilter] = useState<"all" | "visible" | "hidden">("all");
  const [offset, setOffset] = useState(0);

  const [reviews, setReviews] = useState<ReviewAdminOut[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [reachedEndOfList, setReachedEndOfList] = useState(false);
  const [loadingReviews, setLoadingReviews] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mutatingIds, setMutatingIds] = useState<Set<number>>(() => new Set());

  const venueNameById = useMemo(() => {
    const map: Record<number, string> = {};
    for (const v of venues) {
      map[v.id] = v.name;
    }
    return map;
  }, [venues]);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;

    async function loadAllAdminVenues() {
      const collected: VenueAdminItemOut[] = [];
      const pageSize = 100;
      const maxPages = 5;
      try {
        for (let page = 0; page < maxPages; page += 1) {
          const batch = await listAdminVenues({ limit: pageSize, offset: page * pageSize });
          if (!active) return;
          collected.push(...batch);
          if (batch.length < pageSize) break;
        }
        if (active) setVenues(collected);
      } catch {
        // Venue dropdown falls back to numeric venue_id labels if admin list fails.
      }
    }

    void loadAllAdminVenues();
    return () => {
      active = false;
    };
  }, [authLoading, user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent("/admin/reviews")}`);
      return;
    }

    let active = true;
    const parsedVenueId = venueIdFilter ? Number(venueIdFilter) : undefined;
    const isVisibleParam =
      visibilityFilter === "all" ? undefined : visibilityFilter === "visible";

    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setLoadingReviews(true);
        setErrorMessage(null);
        setReachedEndOfList(false);
        return listAdminReviews({
          venue_id: parsedVenueId,
          is_visible: isVisibleParam,
          limit: PAGE_SIZE,
          offset,
        });
      })
      .then((data) => {
        if (!active || data === null) return;
        if (offset > 0 && data.length === 0) {
          setReachedEndOfList(true);
        } else {
          setReviews(data);
          setReachedEndOfList(false);
        }
        setHasLoadedOnce(true);
        setForbidden(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent("/admin/reviews")}`);
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
          setForbidden(true);
          setErrorMessage(mapAdminReviewErrorToPersian(err));
          return;
        }
        setErrorMessage(mapAdminReviewErrorToPersian(err));
      })
      .finally(() => {
        if (active) setLoadingReviews(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, venueIdFilter, visibilityFilter, offset, router]);

  async function handleToggleVisibility(review: ReviewAdminOut) {
    if (mutatingIds.has(review.id)) return;
    setMutatingIds((prev) => new Set(prev).add(review.id));
    setErrorMessage(null);
    try {
      const updated = review.is_visible
        ? await hideReview(review.id)
        : await showReview(review.id);
      setReviews((prev) => prev.map((r) => (r.id === review.id ? updated : r)));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
        setForbidden(true);
      }
      setErrorMessage(mapAdminReviewErrorToPersian(err));
    } finally {
      setMutatingIds((prev) => {
        const next = new Set(prev);
        next.delete(review.id);
        return next;
      });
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
            {errorMessage ?? "فقط مدیران پلتفرم به مدیریت نظرها دسترسی دارند."}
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
          <h1 className="text-2xl font-heading">مدیریت نظرها</h1>
          <p className="text-sm text-foreground/80">
            بررسی نظرهای ثبت‌شده مشتریان و پنهان یا نمایش دادن آن‌ها در صفحات عمومی
          </p>
        </div>
        <Link href="/" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          بازگشت به صفحه اصلی
        </Link>
      </div>

      <AdminNav current="reviews" />

      {/* Filters */}
      <Card className="bg-secondary-background">
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-reviews-venue-filter" className="text-xs">
              مجموعه
            </Label>
            <Select
              value={venueIdFilter || "all"}
              onValueChange={(val) => {
                setVenueIdFilter(!val || val === "all" ? "" : val);
                setOffset(0);
              }}
            >
              <SelectTrigger
                id="admin-reviews-venue-filter"
                aria-label="فیلتر مجموعه"
                className="min-w-[200px]"
              >
                <SelectValue>
                  {venueIdFilter
                    ? (venueNameById[Number(venueIdFilter)] ?? `مجموعه #${venueIdFilter}`)
                    : "همه مجموعه‌ها"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه مجموعه‌ها</SelectItem>
                {venues.map((v) => (
                  <SelectItem key={v.id} value={String(v.id)}>
                    {v.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="admin-reviews-visibility-filter" className="text-xs">
              وضعیت نمایش
            </Label>
            <Select
              value={visibilityFilter}
              onValueChange={(val) => {
                setVisibilityFilter((val as "all" | "visible" | "hidden") ?? "all");
                setOffset(0);
              }}
            >
              <SelectTrigger
                id="admin-reviews-visibility-filter"
                aria-label="فیلتر وضعیت نمایش"
                className="min-w-[160px]"
              >
                <SelectValue>
                  {visibilityFilter === "visible"
                    ? "قابل نمایش"
                    : visibilityFilter === "hidden"
                      ? "پنهان"
                      : "همه"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه</SelectItem>
                <SelectItem value="visible">قابل نمایش</SelectItem>
                <SelectItem value="hidden">پنهان</SelectItem>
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

      {loadingReviews && !hasLoadedOnce ? (
        <Card className="bg-secondary-background p-6 text-sm font-heading">
          در حال دریافت نظرها...
        </Card>
      ) : errorMessage && reviews.length === 0 ? null : reviews.length === 0 ? (
        offset > 0 ? (
          <Card className="bg-secondary-background">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="font-heading">به انتهای فهرست رسیدید</span>
              <Button
                type="button"
                variant="neutral"
                size="sm"
                onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
              >
                بازگشت به صفحه قبل
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card className="bg-secondary-background p-6 text-sm text-foreground/75">
            نظری با این فیلترها یافت نشد.
          </Card>
        )
      ) : (
        <div className="space-y-4">
          {loadingReviews ? (
            <div className="rounded-base border-2 border-border bg-secondary-background px-3 py-2 text-xs font-heading">
              در حال به‌روزرسانی نظرها...
            </div>
          ) : null}
          {reachedEndOfList ? (
            <Alert className="flex flex-wrap items-center justify-between gap-3 bg-amber-100 text-amber-950">
              <AlertDescription className="font-heading">به انتهای فهرست رسیدید</AlertDescription>
              <Button
                type="button"
                variant="neutral"
                size="xs"
                onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
              >
                بازگشت به صفحه قبل
              </Button>
            </Alert>
          ) : null}

          {reviews.map((review) => (
            <Card key={review.id} className="bg-secondary-background">
              <CardHeader className="flex flex-wrap items-start justify-between gap-3 sm:flex-row">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-base">
                      <bdi>{formatReviewerDisplayName(review.reviewer_name)}</bdi>
                    </CardTitle>
                    <Badge variant="default" className="bg-amber-300 font-heading tabular-nums">
                      <Star className="size-3.5 fill-current" strokeWidth={1.5} />
                      {formatPersianDigits(review.rating)} از ۵
                    </Badge>
                    <span className="text-[13px] text-foreground/75">
                      {venueNameById[review.venue_id] ?? `مجموعه #${review.venue_id}`}، میز{" "}
                      {review.table_number}
                    </span>
                    <Badge
                      variant="default"
                      className={review.is_visible ? "bg-main font-heading" : "bg-stone-200"}
                    >
                      {review.is_visible ? "قابل نمایش" : "پنهان"}
                    </Badge>
                  </div>
                  <p className="text-[13px] tabular-nums text-foreground/70">
                    ثبت‌شده در {formatJalaliDate(review.created_at)} • رزرو #
                    {formatPersianDigits(review.booking_id)}
                  </p>
                </div>

                <Button
                  type="button"
                  variant={review.is_visible ? "neutral" : "default"}
                  size="sm"
                  disabled={mutatingIds.has(review.id)}
                  onClick={() => void handleToggleVisibility(review)}
                  className={review.is_visible ? "bg-amber-200" : ""}
                >
                  {mutatingIds.has(review.id)
                    ? "در حال اعمال..."
                    : review.is_visible
                      ? "پنهان کردن"
                      : "نمایش دادن"}
                </Button>
              </CardHeader>
              <CardContent>
                <p className="text-sm">{review.text}</p>
              </CardContent>
            </Card>
          ))}

          <div className="flex items-center justify-between pt-2">
            <Button
              type="button"
              variant="neutral"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
            >
              صفحه قبل
            </Button>
            <Button
              type="button"
              variant="neutral"
              size="sm"
              disabled={reviews.length < PAGE_SIZE}
              onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
            >
              صفحه بعد
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
