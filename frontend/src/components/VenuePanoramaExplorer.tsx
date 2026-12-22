"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Ban, Calendar, Check, Clock, Lock, Star, Users } from "lucide-react";

import { BookingFlow } from "@/components/BookingFlow";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ApiError,
  getPublicSpacePanorama,
  listPublicVenueSpaces,
  listTableReviews,
  listVenueSlots,
  type DesignAddonOut,
  type PublicPanoramaOut,
  type PublicTablePinOut,
  type ReviewListOut,
  type SlotOut,
  type SpaceOut,
} from "@/lib/api";
import {
  formatReservationPolicyFa,
  parseBookingResumeParams,
  parseRawResumePinId,
  type BookingResumeParams,
  type BookingStep,
} from "@/lib/booking";
import {
  formatJalaliDate,
  formatJalaliFromIsoDate,
  formatPersianDigits,
  formatReviewerDisplayName,
  getTehranDateIso,
} from "@/lib/jalali";
import {
  formatToman,
  getPinsWithoutCoordinates,
  PIN_STATUS_ORDER,
  PIN_STATUS_VISUALS,
  resolvePinAvailabilityStatus,
  smokingStatusLabel,
  type PinAvailabilityStatus,
} from "@/lib/panorama";
import { cn } from "@/lib/utils";

const PanoramaViewer = dynamic(() => import("@/components/PanoramaViewer"), {
  ssr: false,
  loading: () => (
    <div className="flex h-96 w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background text-sm font-heading shadow-shadow sm:h-[480px]">
      در حال آماده‌سازی نمایشگر ۳۶۰ درجه
    </div>
  ),
});

const TABLE_REVIEWS_PAGE_SIZE = 20;

function PinStatusIcon({
  status,
  className = "size-3.5 shrink-0",
}: {
  status: PinAvailabilityStatus;
  className?: string;
}) {
  if (status === "available") {
    return <Check className={className} strokeWidth={2.25} aria-hidden="true" data-pin-status-icon="available" />;
  }
  if (status === "reserved") {
    return <Lock className={className} strokeWidth={2} aria-hidden="true" data-pin-status-icon="reserved" />;
  }
  return <Ban className={className} strokeWidth={2} aria-hidden="true" data-pin-status-icon="blocked" />;
}

export interface VenuePanoramaExplorerProps {
  venueId: number;
  venueName: string;
  venueSlug: string;
  designAddons: DesignAddonOut[];
  bookingLeadPolicy?: "HOURS_BEFORE" | "PREVIOUS_MIDNIGHT";
  bookingLeadHours?: number;
  cancellationPolicy?: "HOURS_BEFORE" | "PREVIOUS_MIDNIGHT";
  cancellationHours?: number;
  spaces: SpaceOut[];
  initialSpaceId: number | null;
  initialPanorama: PublicPanoramaOut | null;
  spacesError?: boolean;
  initialPanoramaError?: boolean;
}

export function VenuePanoramaExplorer({
  venueId,
  venueName,
  venueSlug,
  designAddons,
  bookingLeadPolicy,
  bookingLeadHours,
  cancellationPolicy,
  cancellationHours,
  spaces,
  initialSpaceId,
  initialPanorama,
  spacesError = false,
  initialPanoramaError = false,
}: VenuePanoramaExplorerProps) {
  const searchParams = useSearchParams();
  const activeAddonIds = useMemo(
    () => designAddons.filter((a) => a.is_active).map((a) => a.id),
    [designAddons]
  );
  const rawResumePinId = useMemo(() => parseRawResumePinId(searchParams), [searchParams]);
  const initialResume = useMemo(
    () =>
      parseBookingResumeParams(
        searchParams,
        (initialPanorama?.pins ?? []).map((p) => p.id),
        activeAddonIds
      ),
    [searchParams, initialPanorama, activeAddonIds]
  );
  const resumedPin = useMemo(
    () =>
      initialResume
        ? ((initialPanorama?.pins ?? []).find((p) => p.id === initialResume.pinId) ?? null)
        : null,
    [initialResume, initialPanorama]
  );

  const [spacesList, setSpacesList] = useState<SpaceOut[]>(spaces);
  const [spacesLoadError, setSpacesLoadError] = useState<boolean>(spacesError);
  const [retryingSpaces, setRetryingSpaces] = useState(false);

  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(initialSpaceId);
  const [panorama, setPanorama] = useState<PublicPanoramaOut | null>(initialPanorama);
  const [loadingSpace, setLoadingSpace] = useState(false);
  const spaceRequestGenRef = useRef(0);
  const [spaceError, setSpaceError] = useState<string | null>(
    initialPanoramaError ? "دریافت تصویر ۳۶۰ درجه این فضا با خطا مواجه شد." : null
  );
  const [selectedPin, setSelectedPin] = useState<PublicTablePinOut | null>(resumedPin);
  const [bookingPin, setBookingPin] = useState<PublicTablePinOut | null>(resumedPin);
  const [bookingStep, setBookingStep] = useState<BookingStep | null>(null);
  const [bookingSelectionNonce, setBookingSelectionNonce] = useState(0);
  const [pinSwitchNotice, setPinSwitchNotice] = useState<string | null>(null);
  const [resolvedResume, setResolvedResume] = useState<BookingResumeParams | null>(null);
  const [resumeNotFoundError, setResumeNotFoundError] = useState<string | null>(null);
  const availabilityDateOptions = useMemo(
    () => Array.from({ length: 7 }, (_, index) => getTehranDateIso(index + 1)),
    []
  );
  const [availabilityDate, setAvailabilityDate] = useState<string>(
    () => initialResume?.slotDate ?? getTehranDateIso(1)
  );
  const [selectedSlotStart, setSelectedSlotStart] = useState<string | null>(
    () => initialResume?.slotStartIso ?? null
  );
  const [venueSlotsState, setVenueSlotsState] = useState<{
    requestKey: string;
    slots: SlotOut[];
    error: string | null;
  }>({
    requestKey: "",
    slots: [],
    error: null,
  });
  const [pinSlotsState, setPinSlotsState] = useState<{
    requestKey: string;
    byPinId: Record<number, SlotOut[]>;
  }>({
    requestKey: "",
    byPinId: {},
  });
  const [tableReviewsState, setTableReviewsState] = useState<{
    pinId: number | null;
    data: ReviewListOut | null;
    loading: boolean;
    loadingMore: boolean;
    error: string | null;
  }>({
    pinId: null,
    data: null,
    loading: false,
    loadingMore: false,
    error: null,
  });

  const isBookingLocked =
    bookingStep === "locked" || bookingStep === "paying" || bookingStep === "failed";
  const activeDetailsPin = bookingPin ?? selectedPin;
  const effectiveResume = initialResume ?? resolvedResume;

  const venueSlotsRequestKey = panorama ? `${venueId}:${availabilityDate}` : "";
  const loadingVenueSlots =
    Boolean(panorama) && venueSlotsState.requestKey !== venueSlotsRequestKey;
  const venueSlots = useMemo(
    () => (venueSlotsState.requestKey === venueSlotsRequestKey ? venueSlotsState.slots : []),
    [venueSlotsState.requestKey, venueSlotsState.slots, venueSlotsRequestKey]
  );
  const venueSlotsError =
    venueSlotsState.requestKey === venueSlotsRequestKey ? venueSlotsState.error : null;

  const selectedVenueSlot = useMemo(() => {
    if (venueSlots.length === 0) return null;
    if (selectedSlotStart) {
      const exact = venueSlots.find((s) => s.start === selectedSlotStart);
      if (exact) return exact;
    }
    return venueSlots.find((s) => s.is_bookable) ?? venueSlots[0] ?? null;
  }, [venueSlots, selectedSlotStart]);

  const pinSlotsRequestKey =
    panorama && panorama.pins.length > 0 && venueSlots.length > 0
      ? `${venueId}:${panorama.space_id}:${availabilityDate}:${panorama.pins.map((p) => p.id).join(",")}`
      : "";
  const loadingPinStatuses =
    Boolean(pinSlotsRequestKey) && pinSlotsState.requestKey !== pinSlotsRequestKey;

  useEffect(() => {
    if (!panorama) return;
    let active = true;
    const reqKey = venueSlotsRequestKey;

    listVenueSlots(venueId, { date: availabilityDate })
      .then((slots) => {
        if (!active) return;
        setVenueSlotsState({ requestKey: reqKey, slots, error: null });
        if (slots.length === 0) {
          setSelectedSlotStart(null);
          return;
        }
        setSelectedSlotStart((prev) => {
          if (prev && slots.some((s) => s.start === prev)) {
            return prev;
          }
          if (
            effectiveResume?.slotDate === availabilityDate &&
            slots.some((s) => s.start === effectiveResume.slotStartIso)
          ) {
            return effectiveResume.slotStartIso;
          }
          return (slots.find((s) => s.is_bookable) ?? slots[0])?.start ?? null;
        });
      })
      .catch(() => {
        if (!active) return;
        setVenueSlotsState({
          requestKey: reqKey,
          slots: [],
          error: "دریافت زمان‌های قابل رزرو برای نمایش وضعیت میزها با خطا مواجه شد.",
        });
      });

    return () => {
      active = false;
    };
  }, [
    venueId,
    availabilityDate,
    panorama,
    venueSlotsRequestKey,
    effectiveResume?.slotDate,
    effectiveResume?.slotStartIso,
  ]);

  useEffect(() => {
    if (!panorama || !pinSlotsRequestKey) return;
    let active = true;
    const reqKey = pinSlotsRequestKey;
    const pinsToCheck = panorama.pins;

    Promise.allSettled(
      pinsToCheck.map(async (pin) => {
        const slots = await listVenueSlots(venueId, {
          date: availabilityDate,
          table_pin_id: pin.id,
        });
        return [pin.id, slots] as const;
      })
    ).then((results) => {
      if (!active) return;
      const nextByPinId: Record<number, SlotOut[]> = {};
      for (const result of results) {
        if (result.status === "fulfilled") {
          const [pinId, slots] = result.value;
          nextByPinId[pinId] = slots;
        }
      }
      setPinSlotsState({ requestKey: reqKey, byPinId: nextByPinId });
    });

    return () => {
      active = false;
    };
  }, [venueId, availabilityDate, panorama, pinSlotsRequestKey]);

  const pinStatuses = useMemo(() => {
    const statuses: Record<number, PinAvailabilityStatus> = {};
    if (!panorama || !selectedVenueSlot || pinSlotsState.requestKey !== pinSlotsRequestKey) {
      return statuses;
    }
    for (const pin of panorama.pins) {
      const status = resolvePinAvailabilityStatus(
        selectedVenueSlot,
        pinSlotsState.byPinId[pin.id]
      );
      if (status) {
        statuses[pin.id] = status;
      }
    }
    return statuses;
  }, [panorama, selectedVenueSlot, pinSlotsState, pinSlotsRequestKey]);

  const activeDetailsPinStatus = activeDetailsPin ? pinStatuses[activeDetailsPin.id] : undefined;
  const bookingPinPreselectedSlot = useMemo(() => {
    if (!bookingPin || !selectedVenueSlot) return null;
    if (pinStatuses[bookingPin.id] !== "available") return null;
    const jalaliDateLabel = formatJalaliFromIsoDate(availabilityDate);
    return {
      slotDate: availabilityDate,
      slotStartIso: selectedVenueSlot.start,
      slotEndIso: selectedVenueSlot.end,
      slotLabel: `${jalaliDateLabel} — ${selectedVenueSlot.start_jalali} تا ${selectedVenueSlot.end_jalali}`,
    };
  }, [bookingPin, selectedVenueSlot, pinStatuses, availabilityDate]);

  useEffect(() => {
    let active = true;
    if (rawResumePinId === null || initialResume !== null) {
      void Promise.resolve().then(() => {
        if (!active) return;
        setResolvedResume(null);
        setResumeNotFoundError(null);
      });
      return () => {
        active = false;
      };
    }
    if (spacesLoadError) {
      return;
    }
    const otherSpaces = spacesList.filter((s) => s.id !== initialSpaceId);

    async function searchSpacesForResumePin() {
      for (const space of otherSpaces) {
        try {
          const nextPanorama = await getPublicSpacePanorama(space.id);
          if (!active) return;
          const foundPin = nextPanorama.pins.find((p) => p.id === rawResumePinId) ?? null;
          if (!foundPin) continue;
          const parsed = parseBookingResumeParams(
            searchParams,
            nextPanorama.pins.map((p) => p.id),
            activeAddonIds
          );
          if (parsed) {
            setSelectedSpaceId(space.id);
            setPanorama(nextPanorama);
            setSpaceError(null);
            setSelectedPin(foundPin);
            setBookingPin(foundPin);
            setResolvedResume(parsed);
            setResumeNotFoundError(null);
            return;
          }
        } catch {
          // Skip failing spaces and continue searching remaining spaces.
        }
      }
      if (active) {
        setResolvedResume(null);
        setResumeNotFoundError("رزرو موردنظر یافت نشد؛ لطفاً دوباره میز را انتخاب کنید.");
      }
    }

    void searchSpacesForResumePin();
    return () => {
      active = false;
    };
  }, [rawResumePinId, initialResume, spacesList, initialSpaceId, spacesLoadError, searchParams, activeAddonIds]);

  function loadTableReviews(pinId: number) {
    setTableReviewsState({
      pinId,
      data: null,
      loading: true,
      loadingMore: false,
      error: null,
    });

    return listTableReviews(pinId, { limit: TABLE_REVIEWS_PAGE_SIZE, offset: 0 })
      .then((data) => {
        setTableReviewsState((prev) =>
          prev.pinId === pinId
            ? { pinId, data, loading: false, loadingMore: false, error: null }
            : prev
        );
      })
      .catch(() => {
        setTableReviewsState((prev) =>
          prev.pinId === pinId
            ? {
                pinId,
                data: null,
                loading: false,
                loadingMore: false,
                error: "دریافت نظرات این میز با خطا مواجه شد.",
              }
            : prev
        );
      });
  }

  useEffect(() => {
    if (!activeDetailsPin) return;
    const pinId = activeDetailsPin.id;
    let active = true;

    void Promise.resolve()
      .then(() => {
        if (!active) return null;
        setTableReviewsState({
          pinId,
          data: null,
          loading: true,
          loadingMore: false,
          error: null,
        });
        return listTableReviews(pinId, { limit: TABLE_REVIEWS_PAGE_SIZE, offset: 0 });
      })
      .then((data) => {
        if (!active || data === null) return;
        setTableReviewsState({
          pinId,
          data,
          loading: false,
          loadingMore: false,
          error: null,
        });
      })
      .catch(() => {
        if (!active) return;
        setTableReviewsState({
          pinId,
          data: null,
          loading: false,
          loadingMore: false,
          error: "دریافت نظرات این میز با خطا مواجه شد.",
        });
      });

    return () => {
      active = false;
    };
  }, [activeDetailsPin?.id]);

  async function handleLoadMoreTableReviews() {
    if (!activeDetailsPin || !tableReviewsState.data || tableReviewsState.loadingMore) return;
    const pinId = activeDetailsPin.id;
    const offset = tableReviewsState.data.reviews.length;
    setTableReviewsState((prev) => ({ ...prev, loadingMore: true }));
    try {
      const nextPage = await listTableReviews(pinId, {
        limit: TABLE_REVIEWS_PAGE_SIZE,
        offset,
      });
      setTableReviewsState((prev) => {
        if (prev.pinId !== pinId || !prev.data) return prev;
        return {
          ...prev,
          loadingMore: false,
          data: {
            ...nextPage,
            reviews: [...prev.data.reviews, ...nextPage.reviews],
          },
        };
      });
    } catch {
      setTableReviewsState((prev) =>
        prev.pinId === pinId
          ? {
              ...prev,
              loadingMore: false,
              error: "دریافت نظرات بیشتر با خطا مواجه شد.",
            }
          : prev
      );
    }
  }

  async function handleRetrySpaces() {
    if (retryingSpaces) return;
    setRetryingSpaces(true);
    try {
      const nextSpaces = await listPublicVenueSpaces(venueSlug);
      setSpacesList(nextSpaces);
      setSpacesLoadError(false);
      const firstId = nextSpaces[0]?.id ?? null;
      setSelectedSpaceId(firstId);
      if (firstId !== null) {
        setLoadingSpace(true);
        try {
          const nextPanorama = await getPublicSpacePanorama(firstId);
          setPanorama(nextPanorama);
          setSpaceError(null);
        } catch (err) {
          setPanorama(null);
          if (!(err instanceof ApiError && err.status === 404)) {
            setSpaceError("دریافت تصویر ۳۶۰ درجه این فضا با خطا مواجه شد.");
          }
        } finally {
          setLoadingSpace(false);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setSpacesList([]);
        setSpacesLoadError(false);
      } else {
        setSpacesLoadError(true);
      }
    } finally {
      setRetryingSpaces(false);
    }
  }

  async function handleSelectSpace(spaceId: number) {
    if (isBookingLocked) return;
    if (spaceId === selectedSpaceId) return;
    const reqGen = ++spaceRequestGenRef.current;
    setSelectedSpaceId(spaceId);
    setSelectedPin(null);
    setBookingPin(null);
    setBookingStep(null);
    setPinSwitchNotice(null);
    setSpaceError(null);
    setLoadingSpace(true);

    try {
      const nextPanorama = await getPublicSpacePanorama(spaceId);
      if (spaceRequestGenRef.current !== reqGen) return;
      setPanorama(nextPanorama);
    } catch (err) {
      if (spaceRequestGenRef.current !== reqGen) return;
      if (err instanceof ApiError && err.status === 404) {
        setPanorama(null);
      } else {
        setPanorama(null);
        setSpaceError("دریافت تصویر ۳۶۰ درجه این فضا با خطا مواجه شد.");
      }
    } finally {
      if (spaceRequestGenRef.current === reqGen) {
        setLoadingSpace(false);
      }
    }
  }

  const unmappedPins = useMemo(
    () => (panorama ? getPinsWithoutCoordinates(panorama.pins) : []),
    [panorama]
  );

  if (spacesLoadError) {
    return (
      <Alert className="flex flex-col items-center gap-3 bg-red-100 p-6 text-center text-red-950">
        <AlertDescription>دریافت فهرست فضاهای مجموعه با خطا مواجه شد.</AlertDescription>
        <Button
          type="button"
          variant="neutral"
          size="sm"
          disabled={retryingSpaces}
          onClick={() => void handleRetrySpaces()}
        >
          {retryingSpaces ? "در حال تلاش مجدد" : "تلاش مجدد"}
        </Button>
      </Alert>
    );
  }

  if (spacesList.length === 0) {
    return (
      <Card className="bg-secondary-background p-8 text-center">
        <p className="text-sm font-heading text-foreground/75">هنوز فضایی برای این مجموعه ثبت نشده است</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {resumeNotFoundError ? (
        <Alert className="bg-amber-100 text-amber-950">
          <AlertDescription>{resumeNotFoundError}</AlertDescription>
        </Alert>
      ) : null}

      {spacesList.length > 1 ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="فضاهای مجموعه">
            {spacesList.map((space) => {
              const active = space.id === selectedSpaceId;
              return (
                <Button
                  key={space.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-disabled={isBookingLocked}
                  disabled={isBookingLocked}
                  variant={active ? "default" : "neutral"}
                  size="sm"
                  onClick={() => void handleSelectSpace(space.id)}
                >
                  {space.name}
                </Button>
              );
            })}
          </div>
          {isBookingLocked ? (
            <p className="text-[13px] font-heading text-amber-900">
              در زمان قفل رزرو یا پرداخت امکان تغییر فضا وجود ندارد.
            </p>
          ) : null}
        </div>
      ) : (
        <Badge variant="neutral" className="py-1 text-[13px] font-heading">
          فضا: {spacesList[0]?.name}
        </Badge>
      )}

      {loadingSpace ? (
        <div className="flex h-96 w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background text-sm font-heading shadow-shadow sm:h-[480px]">
          در حال دریافت تصویر ۳۶۰ درجه
        </div>
      ) : spaceError ? (
        <Alert className="bg-red-100 p-6 text-center text-red-950">
          <AlertDescription>{spaceError}</AlertDescription>
        </Alert>
      ) : !panorama ? (
        <Card className="bg-secondary-background p-8 text-center">
          <p className="text-sm font-heading text-foreground/75">
            برای این فضا هنوز تصویر ۳۶۰ درجه ثبت نشده است
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          <div
            dir="rtl"
            aria-label="انتخاب تاریخ و ساعت برای مشاهده وضعیت میزها"
            className="space-y-3 rounded-base border-2 border-border bg-secondary-background p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-heading">
                <Calendar className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>وضعیت لحظه‌ای میزها بر اساس تاریخ و ساعت</span>
              </div>
              <p className="text-xs text-foreground/75">
                مهلت ثبت رزرو: {formatReservationPolicyFa(bookingLeadPolicy, bookingLeadHours)}
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="انتخاب تاریخ وضعیت میزها">
              {availabilityDateOptions.map((dateIso) => {
                const isSelected = dateIso === availabilityDate;
                return (
                  <Button
                    key={dateIso}
                    type="button"
                    size="xs"
                    variant={isSelected ? "default" : "neutral"}
                    aria-pressed={isSelected}
                    disabled={isBookingLocked}
                    onClick={() => {
                      setAvailabilityDate(dateIso);
                      setSelectedSlotStart(null);
                    }}
                    className="min-h-9 tabular-nums"
                  >
                    {formatJalaliFromIsoDate(dateIso)}
                  </Button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-heading text-foreground/80">
                <Clock className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>سانس‌های {formatJalaliFromIsoDate(availabilityDate)}</span>
                {loadingPinStatuses ? (
                  <span className="text-foreground/60">· در حال به‌روزرسانی وضعیت میزها...</span>
                ) : null}
              </div>

              {loadingVenueSlots ? (
                <p className="text-xs text-foreground/70">در حال دریافت سانس‌های این تاریخ...</p>
              ) : venueSlotsError ? (
                <p className="text-xs text-red-900">{venueSlotsError}</p>
              ) : venueSlots.length === 0 ? (
                <p className="text-xs text-foreground/70">
                  در این تاریخ سانسی برای نمایش وضعیت میزها ثبت نشده است.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="انتخاب ساعت وضعیت میزها">
                  {venueSlots.map((slot) => {
                    const isSelected = selectedVenueSlot?.start === slot.start;
                    const label = `${slot.start_jalali} تا ${slot.end_jalali}`;
                    return (
                      <Button
                        key={slot.start}
                        type="button"
                        size="xs"
                        variant={isSelected ? "default" : "neutral"}
                        aria-pressed={isSelected}
                        disabled={isBookingLocked}
                        onClick={() => setSelectedSlotStart(slot.start)}
                        className={cn(
                          "min-h-9 tabular-nums",
                          !slot.is_bookable && !isSelected && "border-dotted opacity-80"
                        )}
                      >
                        <span>{label}</span>
                        {!slot.is_bookable ? (
                          <span className="text-[11px] opacity-80">(خارج از مهلت)</span>
                        ) : null}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>

            <div
              data-testid="pin-status-legend"
              aria-label="راهنمای وضعیت میزها"
              className="flex flex-wrap items-center gap-2 border-t border-border/30 pt-2.5 text-xs"
            >
              <span className="font-heading text-foreground/75">راهنمای نشانگرها:</span>
              {PIN_STATUS_ORDER.map((status) => {
                const meta = PIN_STATUS_VISUALS[status];
                return (
                  <span
                    key={status}
                    data-legend-status={status}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-base border-2 px-2 py-0.5 font-heading",
                      meta.badgeClassName,
                      meta.borderStyleClass
                    )}
                  >
                    <PinStatusIcon status={status} className="size-3.5 shrink-0" />
                    <span>{meta.label}</span>
                  </span>
                );
              })}
            </div>
          </div>

          <PanoramaViewer
            imageUrl={panorama.image_url}
            pins={panorama.pins}
            selectedPinId={activeDetailsPin?.id ?? null}
            pinStatuses={pinStatuses}
            onSelectPin={(pin) => {
              if (!pin) {
                if (!bookingPin) {
                  setSelectedPin(null);
                  setPinSwitchNotice(null);
                }
                return;
              }
              if (bookingPin) {
                if (bookingPin.id === pin.id) {
                  setPinSwitchNotice(null);
                  return;
                }
                if (isBookingLocked) {
                  setPinSwitchNotice(
                    "برای انتخاب میز دیگر، ابتدا فرآیند رزرو یا پرداخت فعلی را تکمیل یا لغو کنید."
                  );
                  return;
                }
                setSelectedPin(pin);
                setBookingPin(pin);
                setBookingSelectionNonce((prev) => prev + 1);
                setPinSwitchNotice(null);
                return;
              }
              setSelectedPin(pin);
              setPinSwitchNotice(null);
            }}
          />

          <p className="text-[13px] font-base text-foreground/80">
            برای مشاهده جزئیات و هزینه رزرو، روی نشانگر میز داخل تصویر ۳۶۰ درجه یا دکمه میز در فهرست زیر بزنید.
          </p>

          {panorama.pins.length > 0 ? (
            <div className="space-y-2 rounded-base border-2 border-border bg-secondary-background p-3">
              <div className="text-[13px] font-heading tabular-nums text-foreground/80">
                میزهای این فضا ({panorama.pins.length})
              </div>
              <div className="flex flex-wrap gap-2 tabular-nums">
                {panorama.pins.map((pin, index) => {
                  const isSelected = activeDetailsPin?.id === pin.id;
                  const pinStatus = pinStatuses[pin.id];
                  const statusMeta = pinStatus ? PIN_STATUS_VISUALS[pinStatus] : null;
                  return (
                    <Button
                      key={pin.id}
                      type="button"
                      size="xs"
                      variant={isSelected ? "default" : "neutral"}
                      data-pin-status={pinStatus}
                      aria-label={
                        statusMeta
                          ? `انتخاب سریع میز ${pin.table_number} — ${statusMeta.label}`
                          : `انتخاب سریع میز ${pin.table_number}`
                      }
                      className={cn(
                        statusMeta && statusMeta.borderStyleClass,
                        statusMeta && !isSelected && statusMeta.pillClassName
                      )}
                      onClick={() => {
                        if (bookingPin) {
                          if (bookingPin.id === pin.id) {
                            setPinSwitchNotice(null);
                            return;
                          }
                          if (isBookingLocked) {
                            setPinSwitchNotice(
                              "برای انتخاب میز دیگر، ابتدا فرآیند رزرو یا پرداخت فعلی را تکمیل یا لغو کنید."
                            );
                            return;
                          }
                          setSelectedPin(pin);
                          setBookingPin(pin);
                          setBookingSelectionNonce((prev) => prev + 1);
                          setPinSwitchNotice(null);
                          return;
                        }
                        setSelectedPin(pin);
                        setPinSwitchNotice(null);
                      }}
                    >
                      <span>
                        {formatPersianDigits(index + 1)}. {pin.table_number} •{" "}
                        {formatPersianDigits(pin.capacity)} نفر •{" "}
                        {formatToman(pin.reservation_fee_toman)}
                      </span>
                      {statusMeta && pinStatus ? (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-base border px-1.5 py-0.5 text-[11px] font-heading leading-none",
                            statusMeta.badgeClassName,
                            statusMeta.borderStyleClass
                          )}
                        >
                          <PinStatusIcon status={pinStatus} className="size-3 shrink-0" />
                          <span>{statusMeta.label}</span>
                        </span>
                      ) : null}
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {unmappedPins.length > 0 ? (
            <Alert className="bg-amber-100 text-[13px] text-amber-950">
              <AlertDescription>
                میزهای {unmappedPins.map((p) => p.table_number).join("، ")} روی تصویر ۳۶۰ درجه نمایش
                داده نمی‌شوند چون مختصات ندارند.
              </AlertDescription>
            </Alert>
          ) : null}

          {pinSwitchNotice ? (
            <Alert className="bg-amber-100 text-[13px] text-amber-950">
              <AlertDescription>{pinSwitchNotice}</AlertDescription>
            </Alert>
          ) : null}

          {activeDetailsPin ? (
            <Card
              role="region"
              aria-label="جزئیات میز انتخاب‌شده"
              className="bg-secondary-background"
            >
              <CardHeader className="flex flex-wrap items-start justify-between gap-4 sm:flex-row">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-lg">{activeDetailsPin.table_number}</CardTitle>
                    {activeDetailsPinStatus ? (
                      <Badge
                        variant="neutral"
                        data-pin-detail-status={activeDetailsPinStatus}
                        className={cn(
                          "gap-1.5 font-heading",
                          PIN_STATUS_VISUALS[activeDetailsPinStatus].badgeClassName,
                          PIN_STATUS_VISUALS[activeDetailsPinStatus].borderStyleClass
                        )}
                      >
                        <PinStatusIcon status={activeDetailsPinStatus} className="size-3.5 shrink-0" />
                        {PIN_STATUS_VISUALS[activeDetailsPinStatus].label}
                      </Badge>
                    ) : null}
                    <Badge variant="default" className="gap-1.5 tabular-nums">
                      <Users className="size-3.5" strokeWidth={1.5} />
                      ظرفیت: {formatPersianDigits(activeDetailsPin.capacity)} نفر
                    </Badge>
                    <Badge variant="neutral">
                      {smokingStatusLabel(activeDetailsPin.is_smoking)}
                    </Badge>
                  </div>
                  <p className="text-sm font-heading tabular-nums">
                    هزینه رزرو آنلاین: {formatToman(activeDetailsPin.reservation_fee_toman)}
                  </p>
                  <p className="text-sm text-foreground/80">
                    وضعیت دخانیات: {smokingStatusLabel(activeDetailsPin.is_smoking)}
                  </p>
                  {activeDetailsPin.description ? (
                    <p className="text-[13px] text-foreground/75">{activeDetailsPin.description}</p>
                  ) : null}
                </div>

                <div className="flex flex-col items-end gap-2">
                  {!bookingPin || bookingPin.id !== activeDetailsPin.id ? (
                    <Button
                      type="button"
                      size="lg"
                      onClick={() => {
                        setBookingPin(activeDetailsPin);
                        setBookingSelectionNonce((prev) => prev + 1);
                      }}
                      className="min-h-11"
                    >
                      انتخاب این میز
                    </Button>
                  ) : null}
                  {!isBookingLocked ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPin(null);
                        setBookingPin(null);
                        setBookingStep(null);
                        setPinSwitchNotice(null);
                      }}
                      className="text-[13px] font-heading underline hover:opacity-75"
                    >
                      بستن
                    </button>
                  ) : null}
                </div>
              </CardHeader>

              <CardContent className="border-t-2 border-border pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-heading">نظرات این میز</h3>
                  {tableReviewsState.pinId === activeDetailsPin.id &&
                  tableReviewsState.data?.average_rating !== null &&
                  tableReviewsState.data?.average_rating !== undefined ? (
                    <Badge variant="default" className="bg-amber-300 font-heading tabular-nums">
                      <Star className="size-3.5 fill-current" strokeWidth={1.5} />
                      {formatPersianDigits(tableReviewsState.data.average_rating.toFixed(1))} (
                      {formatPersianDigits(tableReviewsState.data.review_count)} نظر)
                    </Badge>
                  ) : null}
                </div>
                {tableReviewsState.loading && tableReviewsState.pinId === activeDetailsPin.id ? (
                  <p className="text-[13px] text-foreground/70">در حال بارگذاری نظرات</p>
                ) : tableReviewsState.error && tableReviewsState.pinId === activeDetailsPin.id ? (
                  <Alert className="flex flex-wrap items-center justify-between gap-2 bg-red-100 p-3 text-[13px] text-red-950">
                    <AlertDescription>{tableReviewsState.error}</AlertDescription>
                    <Button
                      type="button"
                      variant="neutral"
                      size="xs"
                      onClick={() => void loadTableReviews(activeDetailsPin.id)}
                    >
                      تلاش مجدد
                    </Button>
                  </Alert>
                ) : !tableReviewsState.data || tableReviewsState.data.review_count === 0 ? (
                  <p className="text-[13px] text-foreground/70">هنوز نظری برای این میز ثبت نشده است</p>
                ) : (
                  <div className="space-y-2">
                    {tableReviewsState.data.reviews.map((review) => (
                      <div
                        key={review.id}
                        className="space-y-1 rounded-base border-2 border-border bg-background p-3 text-[13px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-heading">
                            <bdi>{formatReviewerDisplayName(review.reviewer_name)}</bdi>
                          </span>
                          <div className="flex items-center gap-2 tabular-nums">
                            <Badge variant="default" className="bg-amber-300 text-[13px] font-heading">
                              <Star className="size-3.5 fill-current" strokeWidth={1.5} />
                              {formatPersianDigits(review.rating)} از ۵
                            </Badge>
                            <span className="text-foreground/70">
                              {formatJalaliDate(review.created_at)}
                            </span>
                          </div>
                        </div>
                        <p className="text-foreground/90">{review.text}</p>
                      </div>
                    ))}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[13px] tabular-nums text-foreground/80">
                      <span>
                        نمایش {formatPersianDigits(tableReviewsState.data.reviews.length)} از{" "}
                        {formatPersianDigits(tableReviewsState.data.review_count)} نظر
                      </span>
                      {tableReviewsState.data.reviews.length <
                      tableReviewsState.data.review_count ? (
                        <Button
                          type="button"
                          variant="neutral"
                          size="xs"
                          disabled={tableReviewsState.loadingMore}
                          onClick={() => void handleLoadMoreTableReviews()}
                        >
                          {tableReviewsState.loadingMore ? "در حال بارگذاری" : "نمایش بیشتر"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          {bookingPin ? (
            <BookingFlow
              key={`${bookingPin.id}-${bookingSelectionNonce}`}
              venueId={venueId}
              venueName={venueName}
              venueSlug={venueSlug}
              designAddons={designAddons}
              bookingLeadPolicy={bookingLeadPolicy}
              bookingLeadHours={bookingLeadHours}
              cancellationPolicy={cancellationPolicy}
              cancellationHours={cancellationHours}
              selectedPin={bookingPin}
              initialResume={
                effectiveResume &&
                effectiveResume.pinId === bookingPin.id &&
                bookingSelectionNonce === 0
                  ? effectiveResume
                  : null
              }
              preselectedDate={availabilityDate}
              preselectedSlot={bookingPinPreselectedSlot}
              onStepChange={setBookingStep}
              onChangeTable={() => {
                setBookingPin(null);
                setBookingStep(null);
                setPinSwitchNotice(null);
              }}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
