"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  CreditCard,
  MessageSquare,
  ShieldCheck,
  Store,
} from "lucide-react";

import { AdminNav } from "@/components/AdminNav";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  approveAdminVenue,
  getFinancialReport,
  listAdminReviews,
  listAdminVenues,
  type FinancialReportOut,
  type ReviewAdminOut,
  type VenueAdminItemOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { getReviewStatusBadge } from "@/lib/owner";
import { formatToman } from "@/lib/panorama";

export default function AdminDashboardPage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  const [venues, setVenues] = useState<VenueAdminItemOut[]>([]);
  const [reviews, setReviews] = useState<ReviewAdminOut[]>([]);
  const [report, setReport] = useState<FinancialReportOut | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [approvingIds, setApprovingIds] = useState<Set<number>>(() => new Set());
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/login?next=${encodeURIComponent("/admin")}`);
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (loading || !user || user.role !== "ADMIN") return;
    let active = true;
    void Promise.resolve()
      .then(() => {
        if (!active) return;
        setLoadingStats(true);
        return Promise.allSettled([
          listAdminVenues({ limit: 50, offset: 0 }),
          listAdminReviews({ limit: 20, offset: 0 }),
          getFinancialReport({ limit: 10, offset: 0 }),
        ]);
      })
      .then((results) => {
        if (!active || !results) return;
        const [vRes, rRes, fRes] = results;
        if (vRes.status === "fulfilled") setVenues(vRes.value);
        if (rRes.status === "fulfilled") setReviews(rRes.value);
        if (fRes.status === "fulfilled") setReport(fRes.value);
      })
      .finally(() => {
        if (active) setLoadingStats(false);
      });
    return () => {
      active = false;
    };
  }, [loading, user]);

  const pendingVenues = useMemo(
    () => venues.filter((v) => v.review_status === "PENDING_REVIEW"),
    [venues]
  );
  const approvedCount = useMemo(
    () => venues.filter((v) => v.review_status === "APPROVED").length,
    [venues]
  );
  const hiddenReviewsCount = useMemo(
    () => reviews.filter((r) => !r.is_visible).length,
    [reviews]
  );

  if (loading || !user) {
    return (
      <Card className="bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (user.role !== "ADMIN") {
    return (
      <Alert className="bg-red-100 text-red-950">
        <AlertDescription>فقط مدیران کل پلتفرم به پنل مدیریت دسترسی دارند.</AlertDescription>
      </Alert>
    );
  }

  async function handleQuickApprove(venue: VenueAdminItemOut) {
    if (approvingIds.has(venue.id)) return;
    setApprovingIds((prev) => new Set(prev).add(venue.id));
    setActionMessage(null);
    try {
      const updated = await approveAdminVenue(venue.id);
      setVenues((prev) =>
        prev.map((item) =>
          item.id === venue.id
            ? { ...item, is_approved: updated.is_approved, review_status: updated.review_status }
            : item
        )
      );
      setActionMessage(`مجموعه «${venue.name}» با موفقیت تایید شد.`);
    } finally {
      setApprovingIds((prev) => {
        const next = new Set(prev);
        next.delete(venue.id);
        return next;
      });
    }
  }

  const sections = [
    {
      href: "/admin/venues",
      title: "مدیریت و تایید مجموعه‌ها",
      description: "بررسی کافه‌ها و رستوران‌های در انتظار تایید، مشاهده ۳۶۰° و تایید یا رد با ثبت دلیل.",
      icon: Store,
      cta: "ورود به صف بررسی کافه‌ها",
    },
    {
      href: "/admin/reviews",
      title: "مدیریت و پایش نظرها",
      description: "مشاهده نظرهای مشتریان به تفکیک مجموعه و پنهان یا نمایان کردن نظرات.",
      icon: MessageSquare,
      cta: "مدیریت نظرها",
    },
    {
      href: "/admin/subscriptions",
      title: "مدیریت طرح‌ها و اشتراک‌ها",
      description: "تعریف و ویرایش طرح‌های اشتراک و فعال‌سازی یا تمدید دستی اشتراک مجموعه‌ها.",
      icon: CreditCard,
      cta: "مدیریت اشتراک‌ها",
    },
    {
      href: "/admin/financial-report",
      title: "گزارش مالی پلتفرم",
      description: "گزارش تراکنش‌های درگاه پرداخت، دفتر کل کیف پول و اشتراک‌ها بر اساس تاریخ تهران.",
      icon: BarChart3,
      cta: "مشاهده گزارش مالی",
    },
  ];

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-heading">
            <ShieldCheck className="size-5" strokeWidth={1.5} />
            پنل مدیریت پلتفرم
          </h1>
          <p className="text-sm text-foreground/80">
            مدیریت بررسی مجموعه‌ها، پایش نظرات کاربران و گزارش‌های مالی
          </p>
        </div>
        <Link href="/" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          نمای عمومی کافه‌ها
        </Link>
      </div>

      <AdminNav current="overview" pendingVenuesCount={pendingVenues.length} />

      {/* Live KPI Summary */}
      <div className="grid gap-4 tabular-nums sm:grid-cols-2 lg:grid-cols-4">
        <Card className={pendingVenues.length > 0 ? "bg-amber-200" : "bg-secondary-background"}>
          <CardHeader className="pb-1">
            <CardDescription className="text-foreground/80">در انتظار بررسی</CardDescription>
            <CardTitle className="text-2xl">
              {loadingStats ? "در حال بررسی" : `${pendingVenues.length} مجموعه`}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[13px]">
            <Link href="/admin/venues" className="font-heading underline">
              مشاهده صف بررسی
            </Link>
          </CardContent>
        </Card>

        <Card className="bg-secondary-background">
          <CardHeader className="pb-1">
            <CardDescription>مجموعه‌های فعال و تاییدشده</CardDescription>
            <CardTitle className="text-2xl">
              {loadingStats ? "در حال بررسی" : `${approvedCount} از ${venues.length}`}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card className="bg-secondary-background">
          <CardHeader className="pb-1">
            <CardDescription>فروش موفق درگاه آنلاین</CardDescription>
            <CardTitle className="text-xl">
              {loadingStats || !report ? "در حال بررسی" : formatToman(report.payments.total_toman)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[13px]">
            <Link href="/admin/financial-report" className="font-heading underline">
              جزئیات تراکنش‌ها
            </Link>
          </CardContent>
        </Card>

        <Card className="bg-secondary-background">
          <CardHeader className="pb-1">
            <CardDescription>نظرات (کل / پنهان)</CardDescription>
            <CardTitle className="text-2xl">
              {loadingStats ? "در حال بررسی" : `${reviews.length} / ${hiddenReviewsCount}`}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 text-[13px]">
            <Link href="/admin/reviews" className="font-heading underline">
              بررسی نظرات
            </Link>
          </CardContent>
        </Card>
      </div>

      {actionMessage ? (
        <Alert role="status" className="bg-main/30 text-sm">
          <AlertDescription>{actionMessage}</AlertDescription>
        </Alert>
      ) : null}

      {/* Pending Venues Quick Queue */}
      {pendingVenues.length > 0 ? (
        <Card className="bg-secondary-background">
          <CardHeader className="flex flex-wrap items-center justify-between gap-2 sm:flex-row">
            <div className="flex items-center gap-2">
              <AlertCircle className="size-5 text-amber-700" />
              <CardTitle className="text-lg">صف بررسی فوری کافه‌ها</CardTitle>
            </div>
            <Link href="/admin/venues" className={buttonVariants({ variant: "neutral", size: "xs" })}>
              مدیریت کامل صف
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {pendingVenues.slice(0, 5).map((venue) => {
              const badge = getReviewStatusBadge(venue.review_status);
              return (
                <div
                  key={venue.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-background p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-heading">
                      <bdi>{venue.name}</bdi>
                    </span>
                    <Badge variant="default" className={badge.toneClass}>
                      {badge.label}
                    </Badge>
                    <bdi dir="ltr" className="font-mono text-[13px] text-foreground/70">
                      /{venue.slug}
                    </bdi>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/admin/venues/${venue.id}`}
                      className={buttonVariants({ variant: "neutral", size: "xs" })}
                    >
                      بررسی جزئیات و ۳۶۰°
                    </Link>
                    <Button
                      type="button"
                      size="xs"
                      disabled={approvingIds.has(venue.id)}
                      onClick={() => void handleQuickApprove(venue)}
                    >
                      <CheckCircle2 className="size-3.5" />
                      {approvingIds.has(venue.id) ? "..." : "تایید فوری"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <Card key={section.href} className="flex flex-col justify-between bg-secondary-background">
              <CardHeader>
                <div className="mb-2 flex size-10 items-center justify-center rounded-base border-2 border-border bg-main text-main-foreground">
                  <Icon className="size-5" />
                </div>
                <CardTitle className="text-lg">{section.title}</CardTitle>
                <CardDescription>{section.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  href={section.href}
                  className={buttonVariants({ variant: "default", size: "sm", className: "w-full" })}
                >
                  {section.cta}
                </Link>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
