"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, { Suspense, useEffect, useState } from "react";

import { AdminNav } from "@/components/AdminNav";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
  activateAdminVenueSubscription,
  createAdminSubscriptionPlan,
  getOwnerVenueSubscription,
  listAdminSubscriptionPlans,
  listAdminVenues,
  listVenueSubscriptionHistory,
  updateAdminSubscriptionPlan,
  type SubscriptionPlanOut,
  type VenueAdminItemOut,
  type VenueSubscriptionHistoryOut,
  type VenueSubscriptionOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  getSubscriptionBadge,
  getSubscriptionHistoryNoteLabel,
  getSubscriptionSourceLabel,
  getSubscriptionWindowStatus,
  mapSubscriptionErrorToPersian,
} from "@/lib/owner";
import { formatToman } from "@/lib/panorama";

function sortSubscriptionPlans(list: SubscriptionPlanOut[]): SubscriptionPlanOut[] {
  return [...list].sort(
    (a, b) =>
      a.duration_days - b.duration_days ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  );
}

function mapPlanErrorToPersian(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.errorCode === "SUBSCRIPTION_PLAN_ALREADY_EXISTS" || err.status === 409) {
      return "طرحی با این نام قبلاً ثبت شده است.";
    }
    if (err.status === 403 || err.errorCode === "FORBIDDEN") {
      return "فقط مدیران پلتفرم به مدیریت طرح‌های اشتراک دسترسی دارند.";
    }
    if (err.status === 404 || err.errorCode === "NOT_FOUND") {
      return "طرح اشتراک مورد نظر یافت نشد.";
    }
    if (err.status === 422 || err.errorCode === "VALIDATION_ERROR") {
      return "مقادیر واردشده برای طرح اشتراک معتبر نیست.";
    }
  }
  return "خطایی در ثبت یا به‌روزرسانی طرح اشتراک رخ داد.";
}

function AdminSubscriptionsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();

  const rawVenueId = searchParams.get("venue_id");
  const parsedQueryVenueId = rawVenueId ? Number(rawVenueId) : NaN;
  const queryVenueId =
    Number.isInteger(parsedQueryVenueId) && parsedQueryVenueId > 0 ? parsedQueryVenueId : null;

  const isAdmin = Boolean(user && user.role === "ADMIN");

  const [initialReloadNonce, setInitialReloadNonce] = useState(0);
  const initialRequestKey = isAdmin ? String(initialReloadNonce) : "";
  const [initialState, setInitialState] = useState<{
    key: string;
    plans: SubscriptionPlanOut[];
    venues: VenueAdminItemOut[];
    forbidden: boolean;
    error: string | null;
  }>({
    key: "",
    plans: [],
    venues: [],
    forbidden: false,
    error: null,
  });

  const [plansOverride, setPlansOverride] = useState<SubscriptionPlanOut[] | null>(null);
  const initialLoading = Boolean(initialRequestKey && initialState.key !== initialRequestKey);
  const plans =
    plansOverride ?? (initialState.key === initialRequestKey ? initialState.plans : []);
  const venues = initialState.key === initialRequestKey ? initialState.venues : [];
  const apiForbidden =
    initialState.key === initialRequestKey ? initialState.forbidden : false;
  const initialError = initialState.key === initialRequestKey ? initialState.error : null;

  // Plan CRUD form state
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [planName, setPlanName] = useState("");
  const [planDurationDays, setPlanDurationDays] = useState("");
  const [planPriceToman, setPlanPriceToman] = useState("");
  const [planIsActive, setPlanIsActive] = useState(true);
  const [planMutating, setPlanMutating] = useState(false);
  const [togglingPlanIds, setTogglingPlanIds] = useState<Set<number>>(() => new Set());
  const [planError, setPlanError] = useState<string | null>(null);
  const [planSuccess, setPlanSuccess] = useState<string | null>(null);

  // Manual venue activation state
  const [userSelectedVenueId, setUserSelectedVenueId] = useState<number | null>(null);
  const selectedVenueId = userSelectedVenueId ?? queryVenueId;
  const [selectedPlanId, setSelectedPlanId] = useState<number | null>(null);
  const [activationNote, setActivationNote] = useState("");
  const [activating, setActivating] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);
  const [activateSuccess, setActivateSuccess] = useState<string | null>(null);

  const [venueReloadNonce, setVenueReloadNonce] = useState(0);
  const venueRequestKey =
    isAdmin && selectedVenueId !== null ? `${selectedVenueId}:${venueReloadNonce}` : "";
  const [venuePreviewState, setVenuePreviewState] = useState<{
    key: string;
    subscription: VenueSubscriptionOut | null;
    history: VenueSubscriptionHistoryOut[];
    error: string | null;
  }>({
    key: "",
    subscription: null,
    history: [],
    error: null,
  });

  const venuePreviewLoading = Boolean(
    venueRequestKey && venuePreviewState.key !== venueRequestKey
  );
  const venueSub =
    venuePreviewState.key === venueRequestKey ? venuePreviewState.subscription : null;
  const venueHistory =
    venuePreviewState.key === venueRequestKey ? venuePreviewState.history : [];
  const venuePreviewError =
    venuePreviewState.key === venueRequestKey ? venuePreviewState.error : null;

  useEffect(() => {
    if (!authLoading && !user) {
      const qs = rawVenueId ? `?venue_id=${encodeURIComponent(rawVenueId)}` : "";
      router.replace(`/login?next=${encodeURIComponent(`/admin/subscriptions${qs}`)}`);
    }
  }, [authLoading, user, rawVenueId, router]);

  useEffect(() => {
    if (!isAdmin) return;
    let active = true;
    const reqKey = initialRequestKey;

    Promise.all([
      listAdminSubscriptionPlans(),
      listAdminVenues({ limit: 100, offset: 0 }),
    ])
      .then(([planList, venueList]) => {
        if (!active) return;
        setPlansOverride(null);
        setInitialState({
          key: reqKey,
          plans: planList,
          venues: venueList,
          forbidden: false,
          error: null,
        });
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          const qs = rawVenueId ? `?venue_id=${encodeURIComponent(rawVenueId)}` : "";
          router.replace(`/login?next=${encodeURIComponent(`/admin/subscriptions${qs}`)}`);
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
          setInitialState({
            key: reqKey,
            plans: [],
            venues: [],
            forbidden: true,
            error: "فقط مدیران کل پلتفرم به مدیریت اشتراک‌ها دسترسی دارند.",
          });
          return;
        }
        setInitialState({
          key: reqKey,
          plans: [],
          venues: [],
          forbidden: false,
          error: "دریافت فهرست طرح‌ها و مجموعه‌ها با خطا مواجه شد.",
        });
      });

    return () => {
      active = false;
    };
  }, [isAdmin, initialRequestKey, rawVenueId, router]);

  useEffect(() => {
    if (!isAdmin || selectedVenueId === null) return;
    let active = true;
    const reqKey = venueRequestKey;

    Promise.all([
      getOwnerVenueSubscription(selectedVenueId),
      listVenueSubscriptionHistory(selectedVenueId),
    ])
      .then(([subData, historyData]) => {
        if (!active) return;
        setVenuePreviewState({
          key: reqKey,
          subscription: subData,
          history: historyData,
          error: null,
        });
      })
      .catch((err) => {
        if (!active) return;
        setVenuePreviewState({
          key: reqKey,
          subscription: null,
          history: [],
          error: mapSubscriptionErrorToPersian(err),
        });
      });

    return () => {
      active = false;
    };
  }, [isAdmin, selectedVenueId, venueRequestKey]);

  function resetPlanForm() {
    setEditingPlanId(null);
    setPlanName("");
    setPlanDurationDays("");
    setPlanPriceToman("");
    setPlanIsActive(true);
  }

  function startEditPlan(plan: SubscriptionPlanOut) {
    setEditingPlanId(plan.id);
    setPlanName(plan.name);
    setPlanDurationDays(String(plan.duration_days));
    setPlanPriceToman(String(plan.price_toman));
    setPlanIsActive(plan.is_active);
    setPlanError(null);
    setPlanSuccess(null);
  }

  async function handlePlanSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPlanError(null);
    setPlanSuccess(null);

    const trimmedName = planName.trim();
    if (!trimmedName) {
      setPlanError("نام طرح نمی‌تواند خالی باشد.");
      return;
    }

    const trimmedDuration = planDurationDays.trim();
    const parsedDuration = Number(trimmedDuration);
    if (
      !trimmedDuration ||
      !Number.isInteger(parsedDuration) ||
      parsedDuration < 1 ||
      parsedDuration > 3650
    ) {
      setPlanError("مدت اشتراک باید عددی صحیح بین ۱ تا ۳۶۵۰ روز باشد.");
      return;
    }

    const trimmedPrice = planPriceToman.trim();
    const parsedPrice = Number(trimmedPrice);
    if (!trimmedPrice || !Number.isSafeInteger(parsedPrice) || parsedPrice < 0) {
      setPlanError("قیمت طرح باید عددی صحیح و نامنفی (بر حسب تومان) باشد.");
      return;
    }

    setPlanMutating(true);
    try {
      if (editingPlanId === null) {
        const created = await createAdminSubscriptionPlan({
          name: trimmedName,
          duration_days: parsedDuration,
          price_toman: parsedPrice,
          is_active: planIsActive,
        });
        setPlansOverride(sortSubscriptionPlans([...plans, created]));
        resetPlanForm();
        setPlanSuccess(`طرح «${created.name}» با موفقیت ایجاد شد.`);
      } else {
        const updated = await updateAdminSubscriptionPlan(editingPlanId, {
          name: trimmedName,
          duration_days: parsedDuration,
          price_toman: parsedPrice,
          is_active: planIsActive,
        });
        setPlansOverride(
          sortSubscriptionPlans(plans.map((p) => (p.id === updated.id ? updated : p)))
        );
        resetPlanForm();
        setPlanSuccess(`طرح «${updated.name}» با موفقیت به‌روزرسانی شد.`);
      }
    } catch (err) {
      setPlanError(mapPlanErrorToPersian(err));
    } finally {
      setPlanMutating(false);
    }
  }

  async function handleTogglePlanActive(plan: SubscriptionPlanOut) {
    if (togglingPlanIds.has(plan.id)) return;
    setTogglingPlanIds((prev) => new Set(prev).add(plan.id));
    setPlanError(null);
    setPlanSuccess(null);
    try {
      const updated = await updateAdminSubscriptionPlan(plan.id, {
        name: plan.name,
        duration_days: plan.duration_days,
        price_toman: plan.price_toman,
        is_active: !plan.is_active,
      });
      setPlansOverride(plans.map((p) => (p.id === updated.id ? updated : p)));
      if (editingPlanId === updated.id) {
        setPlanIsActive(updated.is_active);
      }
      setPlanSuccess(
        `طرح «${updated.name}» ${updated.is_active ? "فعال" : "غیرفعال"} شد.`
      );
    } catch (err) {
      setPlanError(mapPlanErrorToPersian(err));
    } finally {
      setTogglingPlanIds((prev) => {
        const next = new Set(prev);
        next.delete(plan.id);
        return next;
      });
    }
  }

  const activePlans = plans.filter((p) => p.is_active);
  const effectivePlanId = activePlans.some((p) => p.id === selectedPlanId)
    ? selectedPlanId
    : null;
  const selectedVenue = venues.find((v) => v.id === selectedVenueId) ?? null;
  const selectedActivePlan = activePlans.find((p) => p.id === effectivePlanId) ?? null;

  async function handleActivateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedVenueId === null || effectivePlanId === null) {
      setActivateError("لطفاً مجموعه و طرح اشتراک فعال را انتخاب کنید.");
      return;
    }

    setActivating(true);
    setActivateError(null);
    setActivateSuccess(null);
    try {
      const trimmedNote = activationNote.trim();
      const activated = await activateAdminVenueSubscription(selectedVenueId, {
        plan_id: effectivePlanId,
        ...(trimmedNote ? { note: trimmedNote } : {}),
      });
      setActivationNote("");
      setSelectedPlanId(null);
      setActivateSuccess(
        `اشتراک «${activated.plan_name}» برای مجموعه با موفقیت تا تاریخ ${activated.jalali_expires_at} فعال شد.`
      );
      setVenueReloadNonce((prev) => prev + 1);
    } catch (err) {
      setActivateError(mapSubscriptionErrorToPersian(err));
    } finally {
      setActivating(false);
    }
  }

  if (authLoading || !user) {
    return (
      <Card className="bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (user.role !== "ADMIN" || apiForbidden) {
    return (
      <Alert role="alert" className="bg-red-100 text-red-950">
        <AlertDescription>
          فقط مدیران کل پلتفرم به مدیریت اشتراک‌ها دسترسی دارند.
        </AlertDescription>
      </Alert>
    );
  }

  const subBadge = venueSub ? getSubscriptionBadge(venueSub) : null;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-heading">مدیریت اشتراک‌ها و طرح‌ها</h1>
          <p className="text-sm text-foreground/80">
            تعریف و ویرایش طرح‌های اشتراک و فعال‌سازی دستی اشتراک برای مجموعه‌ها
          </p>
        </div>
        <Link href="/admin" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          بازگشت به داشبورد مدیریت
        </Link>
      </div>

      <AdminNav current="subscriptions" />

      {initialError ? (
        <Alert className="flex flex-wrap items-center justify-between gap-3 bg-red-100 text-red-950">
          <AlertDescription>{initialError}</AlertDescription>
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => setInitialReloadNonce((prev) => prev + 1)}
          >
            تلاش مجدد
          </Button>
        </Alert>
      ) : null}

      {/* Section 1: Subscription Plans CRUD */}
      <Card className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">مدیریت طرح‌های اشتراک</CardTitle>
          <CardDescription>
            ایجاد، ویرایش و فعال یا غیرفعال کردن طرح‌های اشتراک قابل نمایش برای کافه‌داران
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {planError ? (
            <Alert className="bg-red-100 text-red-950">
              <AlertDescription>{planError}</AlertDescription>
            </Alert>
          ) : null}

          {planSuccess ? (
            <Alert role="status" className="bg-main/30 text-foreground">
              <AlertDescription>{planSuccess}</AlertDescription>
            </Alert>
          ) : null}

          <form
            onSubmit={(e) => void handlePlanSubmit(e)}
            className="space-y-4 rounded-base border-2 border-border bg-background p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-heading">
                {editingPlanId === null ? "ایجاد طرح جدید" : `ویرایش طرح #${editingPlanId}`}
              </h2>
              {editingPlanId !== null ? (
                <Button type="button" variant="neutral" size="xs" onClick={resetPlanForm}>
                  انصراف از ویرایش
                </Button>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="plan-name" className="text-xs">
                  نام طرح
                </Label>
                <Input
                  id="plan-name"
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="مثلاً طرح طلایی یک‌ماهه"
                  maxLength={100}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="plan-duration" className="text-xs">
                  مدت (روز)
                </Label>
                <Input
                  id="plan-duration"
                  type="number"
                  min={1}
                  max={3650}
                  step={1}
                  value={planDurationDays}
                  onChange={(e) => setPlanDurationDays(e.target.value)}
                  placeholder="۳۰"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="plan-price" className="text-xs">
                  قیمت (تومان)
                </Label>
                <Input
                  id="plan-price"
                  type="number"
                  min={0}
                  step={1}
                  value={planPriceToman}
                  onChange={(e) => setPlanPriceToman(e.target.value)}
                  placeholder="۰ برای طرح رایگان"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label
                htmlFor="plan-active"
                className="inline-flex cursor-pointer items-center gap-2 text-sm font-heading"
              >
                <input
                  id="plan-active"
                  type="checkbox"
                  checked={planIsActive}
                  onChange={(e) => setPlanIsActive(e.target.checked)}
                  className="size-4 accent-main"
                />
                <span>طرح فعال است</span>
              </label>

              <Button type="submit" size="sm" disabled={planMutating}>
                {planMutating
                  ? "در حال ذخیره..."
                  : editingPlanId === null
                    ? "ایجاد طرح"
                    : "ذخیره تغییرات طرح"}
              </Button>
            </div>
          </form>

          {initialLoading ? (
            <p className="text-sm text-foreground/75">در حال دریافت طرح‌های اشتراک...</p>
          ) : plans.length === 0 ? (
            <p className="text-sm text-foreground/75">هنوز طرح اشتراکی ثبت نشده است.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-main/25">
                  <TableHead>نام طرح</TableHead>
                  <TableHead>مدت</TableHead>
                  <TableHead>قیمت</TableHead>
                  <TableHead>وضعیت</TableHead>
                  <TableHead>عملیات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {plans.map((plan) => (
                  <TableRow key={plan.id} className="bg-secondary-background">
                    <TableCell className="font-heading">{plan.name}</TableCell>
                    <TableCell className="tabular-nums">{plan.duration_days} روز</TableCell>
                    <TableCell className="font-heading tabular-nums">
                      {plan.price_toman === 0 ? "رایگان" : formatToman(plan.price_toman)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={plan.is_active ? "default" : "neutral"}>
                        {plan.is_active ? "فعال" : "غیرفعال"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="neutral"
                          size="xs"
                          onClick={() => startEditPlan(plan)}
                        >
                          ویرایش
                        </Button>
                        <Button
                          type="button"
                          variant="neutral"
                          size="xs"
                          disabled={togglingPlanIds.has(plan.id)}
                          onClick={() => void handleTogglePlanActive(plan)}
                        >
                          {plan.is_active ? "غیرفعال‌سازی" : "فعال‌سازی"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Section 2: Manual Venue Subscription Activation */}
      <Card className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">فعال‌سازی دستی اشتراک مجموعه</CardTitle>
          <CardDescription>
            انتخاب مجموعه و یکی از طرح‌های فعال برای اعطا یا تمدید دستی اشتراک
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {activateError ? (
            <Alert className="bg-red-100 text-red-950">
              <AlertDescription>{activateError}</AlertDescription>
            </Alert>
          ) : null}

          {activateSuccess ? (
            <Alert role="status" className="bg-main/30 text-foreground">
              <AlertDescription>{activateSuccess}</AlertDescription>
            </Alert>
          ) : null}

          <form
            onSubmit={(e) => void handleActivateSubmit(e)}
            className="space-y-4 rounded-base border-2 border-border bg-background p-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="activate-venue-select" className="text-xs">
                  مجموعه
                </Label>
                <Select
                  value={selectedVenueId !== null ? String(selectedVenueId) : ""}
                  onValueChange={(val) => {
                    setUserSelectedVenueId(val ? Number(val) : null);
                    setActivateError(null);
                    setActivateSuccess(null);
                  }}
                >
                  <SelectTrigger id="activate-venue-select" aria-label="انتخاب مجموعه">
                    <SelectValue>
                      {selectedVenue
                        ? `${selectedVenue.name} (#${selectedVenue.id})`
                        : selectedVenueId !== null
                          ? `مجموعه #${selectedVenueId}`
                          : "انتخاب مجموعه..."}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {venues.map((v) => (
                      <SelectItem key={v.id} value={String(v.id)}>
                        {v.name} (#{v.id})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="activate-plan-select" className="text-xs">
                  طرح فعال
                </Label>
                <Select
                  value={effectivePlanId !== null ? String(effectivePlanId) : ""}
                  onValueChange={(val) => setSelectedPlanId(val ? Number(val) : null)}
                >
                  <SelectTrigger id="activate-plan-select" aria-label="انتخاب طرح">
                    <SelectValue>
                      {selectedActivePlan
                        ? `${selectedActivePlan.name} (${selectedActivePlan.duration_days} روز - ${
                            selectedActivePlan.price_toman === 0
                              ? "رایگان"
                              : formatToman(selectedActivePlan.price_toman)
                          })`
                        : "انتخاب طرح..."}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {activePlans.map((plan) => (
                      <SelectItem key={plan.id} value={String(plan.id)}>
                        {plan.name} ({plan.duration_days} روز -{" "}
                        {plan.price_toman === 0 ? "رایگان" : formatToman(plan.price_toman)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="activate-note" className="text-xs">
                یادداشت (اختیاری)
              </Label>
              <Input
                id="activate-note"
                value={activationNote}
                onChange={(e) => setActivationNote(e.target.value)}
                placeholder="مثلاً فعال‌سازی جبرانی یا هدیه شروع همکاری"
                maxLength={500}
              />
            </div>

            <Button
              type="submit"
              size="sm"
              disabled={activating || selectedVenueId === null || effectivePlanId === null}
            >
              {activating ? "در حال فعال‌سازی..." : "فعال‌سازی اشتراک"}
            </Button>
          </form>

          {/* Live status & history preview for selected venue */}
          {selectedVenueId !== null ? (
            <div className="space-y-4 border-t-2 border-border pt-4">
              <h3 className="text-sm font-heading">
                وضعیت و سوابق اشتراک{" "}
                {selectedVenue ? `«${selectedVenue.name}»` : `مجموعه #${selectedVenueId}`}
              </h3>

              {venuePreviewLoading ? (
                <p className="text-sm text-foreground/75">در حال دریافت وضعیت اشتراک...</p>
              ) : venuePreviewError ? (
                <Alert className="bg-red-100 text-xs text-red-950">
                  <AlertDescription>{venuePreviewError}</AlertDescription>
                </Alert>
              ) : (
                <>
                  {venueSub && subBadge ? (
                    <div className="grid gap-3 text-sm sm:grid-cols-4">
                      <div className="rounded-base border-2 border-border bg-background p-3">
                        <div className="text-xs text-foreground/75">وضعیت فعلی</div>
                        <div className="mt-1 font-heading">{subBadge.label}</div>
                      </div>
                      <div className="rounded-base border-2 border-border bg-background p-3">
                        <div className="text-xs text-foreground/75">طرح فعلی</div>
                        <div className="mt-1 font-heading">
                          {venueSub.plan_name ?? "بدون طرح"}
                        </div>
                      </div>
                      <div className="rounded-base border-2 border-border bg-background p-3">
                        <div className="text-xs text-foreground/75">روزهای باقی‌مانده</div>
                        <div className="mt-1 font-heading">{subBadge.detail}</div>
                      </div>
                      <div className="rounded-base border-2 border-border bg-background p-3">
                        <div className="text-xs text-foreground/75">تاریخ انقضا</div>
                        <div className="mt-1 font-heading">
                          {venueSub.jalali_expires_at ?? "—"}
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {venueHistory.length === 0 ? (
                    <p className="text-sm text-foreground/70">
                      هنوز سابقه اشتراکی برای این مجموعه ثبت نشده است.
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-main/25">
                          <TableHead>طرح</TableHead>
                          <TableHead>روش</TableHead>
                          <TableHead>مبلغ پرداختی</TableHead>
                          <TableHead>تاریخ شروع</TableHead>
                          <TableHead>تاریخ انقضا</TableHead>
                          <TableHead>وضعیت</TableHead>
                          <TableHead>توضیحات</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {venueHistory.map((item) => {
                          const windowStatus = getSubscriptionWindowStatus(item);
                          return (
                            <TableRow key={item.id} className="bg-secondary-background">
                              <TableCell className="font-heading">{item.plan_name}</TableCell>
                              <TableCell className="text-xs">
                                {getSubscriptionSourceLabel(item.source)}
                              </TableCell>
                              <TableCell className="tabular-nums">
                                {item.amount_paid_toman === 0
                                  ? "رایگان"
                                  : formatToman(item.amount_paid_toman)}
                              </TableCell>
                              <TableCell className="text-xs">{item.jalali_starts_at}</TableCell>
                              <TableCell className="text-xs">{item.jalali_expires_at}</TableCell>
                              <TableCell>
                                <Badge
                                  variant={
                                    windowStatus.isActive || windowStatus.isUpcoming
                                      ? "default"
                                      : "neutral"
                                  }
                                  className={
                                    windowStatus.isActive
                                      ? "bg-main font-heading"
                                      : windowStatus.isUpcoming
                                        ? "bg-amber-300 text-foreground font-heading"
                                        : ""
                                  }
                                >
                                  {windowStatus.label}
                                </Badge>
                              </TableCell>
                              <TableCell className="text-xs">
                                {item.tracking_code ? (
                                  <bdi dir="ltr" className="font-mono">
                                    {item.tracking_code}
                                  </bdi>
                                ) : (
                                  getSubscriptionHistoryNoteLabel(item.note)
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}

export default function AdminSubscriptionsPage() {
  return (
    <Suspense
      fallback={
        <Card className="bg-secondary-background p-6 text-sm font-heading">
          در حال بارگذاری مدیریت اشتراک‌ها...
        </Card>
      }
    >
      <AdminSubscriptionsContent />
    </Suspense>
  );
}
