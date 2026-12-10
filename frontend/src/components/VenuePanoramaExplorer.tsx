"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import { Star, Users } from "lucide-react";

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
  type DesignAddonOut,
  type PublicPanoramaOut,
  type PublicTablePinOut,
  type ReviewListOut,
  type SpaceOut,
} from "@/lib/api";
import {
  parseBookingResumeParams,
  parseRawResumePinId,
  type BookingResumeParams,
  type BookingStep,
} from "@/lib/booking";
import { formatJalaliDate, formatPersianDigits, formatReviewerDisplayName } from "@/lib/jalali";
import { formatToman, getPinsWithoutCoordinates, smokingStatusLabel } from "@/lib/panorama";

const PanoramaViewer = dynamic(() => import("@/components/PanoramaViewer"), {
  ssr: false,
  loading: () => (
    <div className="flex h-96 w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background text-sm font-heading shadow-shadow sm:h-[480px]">
      در حال آماده‌سازی نمایشگر ۳۶۰ درجه
    </div>
  ),
});

const TABLE_REVIEWS_PAGE_SIZE = 20;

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
    setSelectedSpaceId(spaceId);
    setSelectedPin(null);
    setBookingPin(null);
    setBookingStep(null);
    setPinSwitchNotice(null);
    setSpaceError(null);
    setLoadingSpace(true);

    try {
      const nextPanorama = await getPublicSpacePanorama(spaceId);
      setPanorama(nextPanorama);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setPanorama(null);
      } else {
        setPanorama(null);
        setSpaceError("دریافت تصویر ۳۶۰ درجه این فضا با خطا مواجه شد.");
      }
    } finally {
      setLoadingSpace(false);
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
          <PanoramaViewer
            imageUrl={panorama.image_url}
            pins={panorama.pins}
            selectedPinId={activeDetailsPin?.id ?? null}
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
                  return (
                    <Button
                      key={pin.id}
                      type="button"
                      size="xs"
                      variant={isSelected ? "default" : "neutral"}
                      aria-label={`انتخاب سریع میز ${pin.table_number}`}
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
                      {formatPersianDigits(index + 1)}. {pin.table_number} •{" "}
                      {formatPersianDigits(pin.capacity)} نفر •{" "}
                      {formatToman(pin.reservation_fee_toman)}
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
