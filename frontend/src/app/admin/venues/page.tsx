"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Store, XCircle } from "lucide-react";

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
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  approveAdminVenue,
  listAdminVenues,
  rejectAdminVenue,
  type VenueAdminItemOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { getReviewStatusBadge } from "@/lib/owner";

const PAGE_SIZE = 50;

function mapAdminVenueErrorToPersian(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403 || err.errorCode === "FORBIDDEN") {
      return "فقط مدیران پلتفرم به مدیریت مجموعه‌ها دسترسی دارند.";
    }
    if (err.status === 404 || err.errorCode === "NOT_FOUND") {
      return "مجموعه مورد نظر یافت نشد.";
    }
    if (err.status === 422 || err.errorCode === "VALIDATION_ERROR") {
      return "دلیل رد مجموعه نمی‌تواند خالی باشد.";
    }
  }
  return "خطایی در دریافت یا به‌روزرسانی وضعیت مجموعه‌ها رخ داد.";
}

export default function AdminVenuesPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [venues, setVenues] = useState<VenueAdminItemOut[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [offset, setOffset] = useState(0);
  const [loadingVenues, setLoadingVenues] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [reachedEndOfList, setReachedEndOfList] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [mutatingId, setMutatingId] = useState<number | null>(null);

  const [rejectingVenueId, setRejectingVenueId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent("/admin/venues")}`);
      return;
    }

    let active = true;
    setLoadingVenues(true);
    setErrorMessage(null);
    setReachedEndOfList(false);

    listAdminVenues({ limit: PAGE_SIZE, offset })
      .then((data) => {
        if (!active) return;
        if (offset > 0 && data.length === 0) {
          setReachedEndOfList(true);
        } else {
          setVenues(data);
          setReachedEndOfList(false);
        }
        setHasLoadedOnce(true);
        setForbidden(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(`/login?next=${encodeURIComponent("/admin/venues")}`);
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
          setForbidden(true);
          setErrorMessage(mapAdminVenueErrorToPersian(err));
          return;
        }
        setErrorMessage(mapAdminVenueErrorToPersian(err));
      })
      .finally(() => {
        if (active) setLoadingVenues(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, offset, router, reloadNonce]);

  const filteredVenues = useMemo(() => {
    if (statusFilter === "all") return venues;
    return venues.filter((v) => v.review_status === statusFilter);
  }, [venues, statusFilter]);

  async function handleApprove(venue: VenueAdminItemOut) {
    setMutatingId(venue.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const updated = await approveAdminVenue(venue.id);
      setVenues((prev) =>
        prev.map((item) =>
          item.id === venue.id
            ? {
                ...item,
                is_approved: updated.is_approved,
                review_status: updated.review_status,
              }
            : item
        )
      );
      if (rejectingVenueId === venue.id) {
        setRejectingVenueId(null);
        setRejectReason("");
      }
      setSuccessMessage(`مجموعه «${venue.name}» با موفقیت تایید شد.`);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
        setForbidden(true);
      }
      setErrorMessage(mapAdminVenueErrorToPersian(err));
    } finally {
      setMutatingId(null);
    }
  }

  async function handleRejectSubmit(e: React.FormEvent, venue: VenueAdminItemOut) {
    e.preventDefault();
    const cleaned = rejectReason.trim();
    if (!cleaned) {
      setErrorMessage("دلیل رد مجموعه نمی‌تواند خالی باشد.");
      return;
    }

    setMutatingId(venue.id);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      const updated = await rejectAdminVenue(venue.id, cleaned);
      setVenues((prev) =>
        prev.map((item) =>
          item.id === venue.id
            ? {
                ...item,
                is_approved: updated.is_approved,
                review_status: updated.review_status,
              }
            : item
        )
      );
      setRejectingVenueId(null);
      setRejectReason("");
      setSuccessMessage(`مجموعه «${venue.name}» رد شد و دلیل به مالک ارسال گردید.`);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
        setForbidden(true);
      }
      setErrorMessage(mapAdminVenueErrorToPersian(err));
    } finally {
      setMutatingId(null);
    }
  }

  if (authLoading) {
    return (
      <Card className="bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (!user) return null;

  if (forbidden) {
    return (
      <Alert className="bg-red-100 text-red-950">
        <AlertDescription>
          {errorMessage ?? "فقط مدیران پلتفرم به مدیریت مجموعه‌ها دسترسی دارند."}
        </AlertDescription>
      </Alert>
    );
  }

  const statusLabels: Record<string, string> = {
    all: "همه وضعیت‌ها",
    PENDING_REVIEW: "در انتظار بررسی",
    APPROVED: "تایید شده",
    REJECTED: "رد شده",
    DRAFT: "پیش‌نویس",
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-heading">
            <Store className="size-6" />
            مدیریت و تایید مجموعه‌ها
          </h1>
          <p className="text-sm text-foreground/80">
            بررسی کافه‌ها و رستوران‌ها، تایید برای انتشار عمومی یا رد با ذکر دلیل
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/admin" className={buttonVariants({ variant: "neutral", size: "sm" })}>
            پنل مدیریت
          </Link>
          <Link href="/" className={buttonVariants({ variant: "neutral", size: "sm" })}>
            صفحه اصلی
          </Link>
        </div>
      </div>

      <Card className="bg-secondary-background">
        <CardContent className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-venue-status-filter" className="text-xs">
              فیلتر وضعیت بررسی
            </Label>
            <Select
              value={statusFilter}
              onValueChange={(value) => setStatusFilter(value ?? "all")}
            >
              <SelectTrigger
                id="admin-venue-status-filter"
                aria-label="فیلتر وضعیت بررسی"
                className="min-w-[200px]"
              >
                <SelectValue>{statusLabels[statusFilter] ?? "همه وضعیت‌ها"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه وضعیت‌ها</SelectItem>
                <SelectItem value="PENDING_REVIEW">در انتظار بررسی</SelectItem>
                <SelectItem value="APPROVED">تایید شده</SelectItem>
                <SelectItem value="REJECTED">رد شده</SelectItem>
                <SelectItem value="DRAFT">پیش‌نویس</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button
            type="button"
            variant="neutral"
            size="sm"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            به‌روزرسانی فهرست
          </Button>
        </CardContent>
      </Card>

      {errorMessage ? (
        <Alert className="flex flex-wrap items-center justify-between gap-3 bg-red-100 text-red-950">
          <AlertDescription>{errorMessage}</AlertDescription>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            تلاش مجدد
          </Button>
        </Alert>
      ) : null}

      {successMessage ? (
        <Alert role="status" className="bg-main/30 text-foreground">
          <AlertDescription>{successMessage}</AlertDescription>
        </Alert>
      ) : null}

      {loadingVenues && !hasLoadedOnce ? (
        <Card className="bg-secondary-background p-6 text-sm font-heading">
          در حال دریافت فهرست مجموعه‌ها...
        </Card>
      ) : (
        <Card className="bg-secondary-background">
          <CardHeader>
            <CardTitle className="text-lg">فهرست مجموعه‌ها ({filteredVenues.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {loadingVenues ? (
              <Alert className="bg-background p-3 text-xs">
                <AlertDescription>در حال به‌روزرسانی فهرست مجموعه‌ها...</AlertDescription>
              </Alert>
            ) : null}

            {reachedEndOfList ? (
              <Alert className="flex flex-wrap items-center justify-between gap-3 bg-background text-sm">
                <AlertDescription>به انتهای فهرست مجموعه‌ها رسیدید.</AlertDescription>
                <Button
                  type="button"
                  variant="neutral"
                  size="xs"
                  onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                >
                  صفحه قبل
                </Button>
              </Alert>
            ) : filteredVenues.length === 0 ? (
              <p className="text-sm text-foreground/75">مجموعه‌ای با این وضعیت یافت نشد.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-main/25">
                    <TableHead>شناسه</TableHead>
                    <TableHead>نام مجموعه</TableHead>
                    <TableHead>نامک (Slug)</TableHead>
                    <TableHead>وضعیت بررسی</TableHead>
                    <TableHead>تایید نهایی</TableHead>
                    <TableHead>عملیات</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredVenues.map((venue) => {
                    const badge = getReviewStatusBadge(venue.review_status);
                    const isRejectOpen = rejectingVenueId === venue.id;
                    const busy = mutatingId === venue.id;
                    return (
                      <React.Fragment key={venue.id}>
                        <TableRow className="bg-secondary-background">
                          <TableCell className="font-mono text-xs">{venue.id}</TableCell>
                          <TableCell className="font-heading">{venue.name}</TableCell>
                          <TableCell className="font-mono text-xs" dir="ltr">
                            {venue.slug}
                          </TableCell>
                          <TableCell>
                            <Badge variant="default" className={badge.toneClass}>
                              {badge.label}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant={venue.is_approved ? "default" : "neutral"}>
                              {venue.is_approved ? "تاییدشده" : "تاییدنشده"}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                type="button"
                                size="xs"
                                disabled={busy || venue.review_status === "APPROVED"}
                                onClick={() => void handleApprove(venue)}
                              >
                                <CheckCircle2 className="size-3.5" />
                                تایید
                              </Button>
                              <Button
                                type="button"
                                variant="neutral"
                                size="xs"
                                disabled={busy}
                                className="bg-red-100 text-red-950"
                                onClick={() => {
                                  if (isRejectOpen) {
                                    setRejectingVenueId(null);
                                    setRejectReason("");
                                  } else {
                                    setRejectingVenueId(venue.id);
                                    setRejectReason("");
                                    setErrorMessage(null);
                                  }
                                }}
                              >
                                <XCircle className="size-3.5" />
                                {isRejectOpen ? "انصراف" : "رد با دلیل"}
                              </Button>
                              <Link
                                href={`/owner/venues/${venue.id}`}
                                className={buttonVariants({ variant: "neutral", size: "xs" })}
                              >
                                مدیریت/جزئیات
                              </Link>
                            </div>
                          </TableCell>
                        </TableRow>

                        {isRejectOpen ? (
                          <TableRow className="bg-background">
                            <TableCell colSpan={6}>
                              <form
                                onSubmit={(e) => void handleRejectSubmit(e, venue)}
                                className="flex flex-col gap-3 py-2"
                              >
                                <Label htmlFor={`reject-reason-${venue.id}`} className="text-xs">
                                  دلیل رد مجموعه «{venue.name}»
                                </Label>
                                <Textarea
                                  id={`reject-reason-${venue.id}`}
                                  aria-label={`دلیل رد ${venue.name}`}
                                  rows={2}
                                  value={rejectReason}
                                  onChange={(e) => setRejectReason(e.target.value)}
                                  placeholder="مثلاً: تصویر ۳۶۰ درجه با کیفیت مناسب بارگذاری نشده یا آدرس ناقص است."
                                />
                                <div className="flex items-center gap-2">
                                  <Button
                                    type="submit"
                                    size="xs"
                                    disabled={busy}
                                    className="bg-red-600 text-white"
                                  >
                                    {busy ? "در حال ثبت..." : "ثبت رد مجموعه"}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="neutral"
                                    size="xs"
                                    onClick={() => {
                                      setRejectingVenueId(null);
                                      setRejectReason("");
                                    }}
                                  >
                                    بستن
                                  </Button>
                                </div>
                              </form>
                            </TableCell>
                          </TableRow>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {!loadingVenues && !reachedEndOfList && (offset > 0 || venues.length === PAGE_SIZE) ? (
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="neutral"
            size="sm"
            disabled={offset === 0}
            onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
          >
            صفحه قبل
          </Button>
          <span className="text-xs font-heading text-foreground/75">
            صفحه {Math.floor(offset / PAGE_SIZE) + 1}
          </span>
          <Button
            type="button"
            variant="neutral"
            size="sm"
            disabled={venues.length < PAGE_SIZE}
            onClick={() => setOffset((prev) => prev + PAGE_SIZE)}
          >
            صفحه بعد
          </Button>
        </div>
      ) : null}
    </section>
  );
}
