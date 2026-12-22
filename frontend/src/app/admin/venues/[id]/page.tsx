"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, MapPin, XCircle } from "lucide-react";

import { AdminNav } from "@/components/AdminNav";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  approveAdminVenue,
  getOwnerPanoramaPreview,
  getOwnerVenue,
  getOwnerVenueSubscription,
  listOwnerVenueSpaces,
  rejectAdminVenue,
  type OwnerPanoramaPreviewOut,
  type SpaceOut,
  type VenueOwnerOut,
  type VenueSubscriptionOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  getPanoramaStatusLabel,
  getReviewStatusBadge,
  getSubscriptionBadge,
  getVenueTypeLabel,
} from "@/lib/owner";
import { formatToman } from "@/lib/panorama";

const PanoramaViewer = dynamic(() => import("@/components/PanoramaViewer"), { ssr: false });

export default function AdminVenueReviewDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const venueId = Number(params.id);
  const validId = Number.isInteger(venueId) && venueId > 0;

  const [venue, setVenue] = useState<VenueOwnerOut | null>(null);
  const [subscription, setSubscription] = useState<VenueSubscriptionOut | null>(null);
  const [spaces, setSpaces] = useState<SpaceOut[]>([]);
  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(null);
  const [preview, setPreview] = useState<OwnerPanoramaPreviewOut | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<number | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [apiForbidden, setApiForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [mutating, setMutating] = useState(false);
  const spacePreviewGenRef = useRef(0);

  const isNonAdmin = Boolean(!authLoading && user && user.role !== "ADMIN");
  const forbidden = isNonAdmin || apiForbidden;
  const requestKey = !authLoading && user && user.role === "ADMIN" && validId ? String(venueId) : "";
  const loading = Boolean(requestKey && loadedKey !== requestKey);
  const displayError = !validId ? "شناسه مجموعه نامعتبر است." : errorMessage;

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent(`/admin/venues/${params.id}`)}`);
      return;
    }
    if (!requestKey) return;

    let active = true;
    const reqKey = requestKey;
    Promise.all([
      getOwnerVenue(venueId),
      getOwnerVenueSubscription(venueId).catch(() => null),
      listOwnerVenueSpaces(venueId),
    ])
      .then(async ([venueData, subData, spaceList]) => {
        if (!active) return;
        setVenue(venueData);
        setSubscription(subData);
        setSpaces(spaceList);
        const firstId = spaceList[0]?.id ?? null;
        setSelectedSpaceId(firstId);
        if (firstId !== null) {
          const prevData = await getOwnerPanoramaPreview(firstId).catch(() => null);
          if (active) setPreview(prevData);
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 403) {
          setApiForbidden(true);
          return;
        }
        setErrorMessage(err instanceof ApiError ? err.message : "دریافت جزئیات مجموعه ناموفق بود.");
      })
      .finally(() => {
        if (active) setLoadedKey(reqKey);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, requestKey, venueId, params.id, router]);

  async function handleSelectSpace(spaceId: number) {
    const reqGen = ++spacePreviewGenRef.current;
    setSelectedSpaceId(spaceId);
    setSelectedPinId(null);
    const data = await getOwnerPanoramaPreview(spaceId).catch(() => null);
    if (spacePreviewGenRef.current !== reqGen) return;
    setPreview(data);
  }

  async function handleApprove() {
    if (!venue) return;
    setMutating(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const updated = await approveAdminVenue(venue.id);
      setVenue((prev) =>
        prev
          ? {
              ...prev,
              is_approved: updated.is_approved,
              review_status: updated.review_status,
              rejection_reason: updated.rejection_reason,
            }
          : prev
      );
      setRejectOpen(false);
      setSuccessMessage(`مجموعه «${venue.name}» تایید و منتشر شد.`);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "تایید مجموعه با خطا مواجه شد.");
    } finally {
      setMutating(false);
    }
  }

  async function handleRejectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!venue) return;
    const cleaned = rejectReason.trim();
    if (!cleaned) {
      setErrorMessage("دلیل رد مجموعه نمی‌تواند خالی باشد.");
      return;
    }
    setMutating(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const updated = await rejectAdminVenue(venue.id, cleaned);
      setVenue((prev) =>
        prev
          ? {
              ...prev,
              is_approved: updated.is_approved,
              review_status: updated.review_status,
              rejection_reason: updated.rejection_reason,
            }
          : prev
      );
      setRejectOpen(false);
      setRejectReason("");
      setSuccessMessage(`مجموعه «${venue.name}» رد شد.`);
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "رد مجموعه با خطا مواجه شد.");
    } finally {
      setMutating(false);
    }
  }

  if (authLoading || (!user && !authLoading)) {
    return (
      <Card className="bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (forbidden) {
    return (
      <Alert className="bg-red-100 text-red-950">
        <AlertDescription>فقط مدیران پلتفرم به این صفحه دسترسی دارند.</AlertDescription>
      </Alert>
    );
  }

  if (loading) {
    return (
      <section className="space-y-6">
        <Card className="bg-secondary-background p-6 text-sm font-heading">
          در حال دریافت جزئیات بررسی مجموعه...
        </Card>
      </section>
    );
  }

  if (!venue) {
    return (
      <section className="space-y-6">
        <Alert className="bg-red-100 text-red-950">
          <AlertDescription>{displayError ?? "مجموعه یافت نشد."}</AlertDescription>
        </Alert>
      </section>
    );
  }

  const reviewBadge = getReviewStatusBadge(venue.review_status);
  const subBadge = getSubscriptionBadge(subscription);

  return (
    <section className="space-y-6">
      <AdminNav current="venues" />

      <nav
        aria-label="مسیر صفحه"
        className="flex flex-wrap items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-4 py-2.5 text-xs font-heading shadow-shadow"
      >
        <Link href="/admin" className="underline hover:opacity-75">
          داشبورد مدیریت
        </Link>
        <span className="text-foreground/60">/</span>
        <Link href="/admin/venues" className="underline hover:opacity-75">
          مدیریت کافه‌ها
        </Link>
        <span className="text-foreground/60">/</span>
        <span>بررسی جزئیات</span>
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-heading">
              بررسی مجموعه: <bdi>{venue.name}</bdi>
            </h1>
            <Badge variant="default" className={reviewBadge.toneClass}>
              {reviewBadge.label}
            </Badge>
          </div>
          <p className="text-[13px] font-mono text-foreground/70">
            <bdi dir="ltr">/{venue.slug}</bdi>
          </p>
        </div>
        <Link href="/admin/venues" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          <ArrowRight className="size-4" strokeWidth={1.5} />
          بازگشت به صف بررسی کافه‌ها
        </Link>
      </div>

      {errorMessage ? (
        <Alert className="bg-red-100 text-red-950">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      {successMessage ? (
        <Alert role="status" className="bg-main/30 text-foreground">
          <AlertDescription>{successMessage}</AlertDescription>
        </Alert>
      ) : null}

      {/* Admin Decision Bar */}
      <Card className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
          <div>
            <CardTitle className="text-lg">تصمیم بررسی مدیر</CardTitle>
            <CardDescription>
              پیش از تایید، مشخصات مجموعه، فضاها و تصویر ۳۶۰ درجه را بررسی کنید.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={mutating || venue.review_status === "APPROVED"}
              onClick={() => void handleApprove()}
            >
              <CheckCircle2 className="size-4" />
              تایید و انتشار مجموعه
            </Button>
            <Button
              type="button"
              variant="neutral"
              size="sm"
              disabled={mutating}
              className="bg-red-100 text-red-950"
              onClick={() => setRejectOpen((prev) => !prev)}
            >
              <XCircle className="size-4" />
              {rejectOpen ? "انصراف" : "رد با دلیل"}
            </Button>
          </div>
        </CardHeader>

        {(rejectOpen || venue.rejection_reason) ? (
          <CardContent className="space-y-4">
            {venue.rejection_reason ? (
              <Alert className="bg-amber-100 text-xs text-amber-950">
                <AlertDescription>
                  آخرین دلیل رد ثبت‌شده: {venue.rejection_reason}
                </AlertDescription>
              </Alert>
            ) : null}

            {rejectOpen ? (
              <form
                onSubmit={(e) => void handleRejectSubmit(e)}
                className="space-y-3 rounded-base border-2 border-border bg-background p-4"
              >
                <Label htmlFor="admin-detail-reject-reason" className="text-xs">
                  دلیل رد مجموعه «{venue.name}»
                </Label>
                <Textarea
                  id="admin-detail-reject-reason"
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="دلیل دقیق رد یا نواقص جهت اصلاح توسط کافه‌دار..."
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={mutating}
                  className="bg-red-600 text-white"
                >
                  {mutating ? "در حال ثبت..." : "ثبت رد مجموعه"}
                </Button>
              </form>
            ) : null}
          </CardContent>
        ) : null}
      </Card>

      {/* Venue Info & Subscription */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="bg-secondary-background">
          <CardHeader>
            <CardTitle className="text-lg">مشخصات مجموعه</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-foreground/75">نوع:</span>
              <Badge variant="neutral">{getVenueTypeLabel(venue.venue_type)}</Badge>
            </div>
            <div className="flex items-center gap-1.5 text-foreground/85">
              <MapPin className="size-4 shrink-0" strokeWidth={1.5} />
              <span>
                {venue.city}، {venue.address}
              </span>
            </div>
            {venue.description ? (
              <p className="rounded-base border-2 border-border bg-background p-3 text-xs">
                {venue.description}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <Card className="bg-secondary-background">
          <CardHeader>
            <CardTitle className="text-lg">اشتراک و افزودنی‌ها</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-foreground/75">وضعیت اشتراک:</span>
              <Badge variant="neutral">
                {subBadge.label} ({subBadge.detail})
              </Badge>
            </div>
            <div className="text-xs text-foreground/80">
              افزودنی‌های طراحی: {venue.design_addons.length} مورد
            </div>
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/admin/subscriptions?venue_id=${venue.id}`}
                className={buttonVariants({ variant: "default", size: "xs" })}
              >
                مدیریت / فعال‌سازی اشتراک
              </Link>
              <Link
                href={`/owner/venues/${venue.id}`}
                className={buttonVariants({ variant: "neutral", size: "xs" })}
              >
                باز کردن نمای کامل مدیریتی مالک
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Spaces & 360 Preview */}
      <Card className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">فضاها و پیش‌نمایش ۳۶۰ درجه ({spaces.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {spaces.length === 0 ? (
            <p className="text-sm text-foreground/75">هنوز فضایی برای این مجموعه ثبت نشده است.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {spaces.map((space) => (
                  <Button
                    key={space.id}
                    type="button"
                    size="sm"
                    variant={selectedSpaceId === space.id ? "default" : "neutral"}
                    onClick={() => void handleSelectSpace(space.id)}
                  >
                    {space.name} ({getPanoramaStatusLabel(space.panorama_status)})
                  </Button>
                ))}
              </div>

              {preview?.image_url ? (
                <div className="space-y-3">
                  <PanoramaViewer
                    imageUrl={preview.image_url}
                    pins={preview.pins.map((p) => ({
                      id: p.id,
                      table_number: p.table_number,
                      capacity: p.capacity,
                      pitch: p.pitch,
                      yaw: p.yaw,
                      description: p.description,
                      reservation_fee_toman: p.reservation_fee_toman,
                      is_smoking: p.is_smoking,
                    }))}
                    selectedPinId={selectedPinId}
                    onSelectPin={(p) => setSelectedPinId(p?.id ?? null)}
                  />
                  <div className="flex flex-wrap gap-2 text-xs">
                    {preview.pins.map((pin) => (
                      <Badge key={pin.id} variant={pin.is_active ? "default" : "neutral"}>
                        {pin.table_number} • {pin.capacity} نفر • {formatToman(pin.reservation_fee_toman)}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : (
                <Alert className="bg-background text-xs">
                  <AlertDescription>
                    تصویر آماده ۳۶۰ درجه برای این فضا موجود نیست (وضعیت:{" "}
                    {getPanoramaStatusLabel(preview?.status ?? null)}).
                  </AlertDescription>
                </Alert>
              )}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
