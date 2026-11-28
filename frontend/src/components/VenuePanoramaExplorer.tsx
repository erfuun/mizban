"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import { Users } from "lucide-react";

import { BookingFlow } from "@/components/BookingFlow";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ApiError,
  getPublicSpacePanorama,
  listTableReviews,
  type DesignAddonOut,
  type PublicPanoramaOut,
  type PublicTablePinOut,
  type ReviewListOut,
  type SpaceOut,
} from "@/lib/api";
import { parseBookingResumeParams } from "@/lib/booking";
import { formatJalaliDate } from "@/lib/jalali";
import { formatToman, smokingStatusLabel } from "@/lib/panorama";

const PanoramaViewer = dynamic(() => import("@/components/PanoramaViewer"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[380px] w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background text-sm font-heading shadow-shadow sm:h-[480px]">
      در حال آماده‌سازی نمایشگر ۳۶۰ درجه...
    </div>
  ),
});

export interface VenuePanoramaExplorerProps {
  venueId: number;
  venueName: string;
  venueSlug: string;
  designAddons: DesignAddonOut[];
  spaces: SpaceOut[];
  initialSpaceId: number | null;
  initialPanorama: PublicPanoramaOut | null;
}

export function VenuePanoramaExplorer({
  venueId,
  venueName,
  venueSlug,
  designAddons,
  spaces,
  initialSpaceId,
  initialPanorama,
}: VenuePanoramaExplorerProps) {
  const searchParams = useSearchParams();
  const initialResume = useMemo(
    () =>
      parseBookingResumeParams(
        searchParams,
        (initialPanorama?.pins ?? []).map((p) => p.id),
        designAddons.filter((a) => a.is_active).map((a) => a.id)
      ),
    [searchParams, initialPanorama, designAddons]
  );
  const resumedPin = useMemo(
    () =>
      initialResume
        ? ((initialPanorama?.pins ?? []).find((p) => p.id === initialResume.pinId) ?? null)
        : null,
    [initialResume, initialPanorama]
  );

  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(initialSpaceId);
  const [panorama, setPanorama] = useState<PublicPanoramaOut | null>(initialPanorama);
  const [loadingSpace, setLoadingSpace] = useState(false);
  const [spaceError, setSpaceError] = useState<string | null>(null);
  const [selectedPin, setSelectedPin] = useState<PublicTablePinOut | null>(resumedPin);
  const [bookingPin, setBookingPin] = useState<PublicTablePinOut | null>(resumedPin);
  const [bookingSelectionNonce, setBookingSelectionNonce] = useState(0);
  const [tableReviewsState, setTableReviewsState] = useState<{
    pinId: number | null;
    data: ReviewListOut | null;
    loading: boolean;
  }>({
    pinId: null,
    data: null,
    loading: false,
  });

  useEffect(() => {
    if (!selectedPin) return;
    const pinId = selectedPin.id;
    let active = true;
    setTableReviewsState({ pinId, data: null, loading: true });

    listTableReviews(pinId, { limit: 20, offset: 0 })
      .then((data) => {
        if (!active) return;
        setTableReviewsState({ pinId, data, loading: false });
      })
      .catch(() => {
        if (!active) return;
        setTableReviewsState({
          pinId,
          data: { average_rating: null, review_count: 0, reviews: [] },
          loading: false,
        });
      });

    return () => {
      active = false;
    };
  }, [selectedPin]);

  async function handleSelectSpace(spaceId: number) {
    if (spaceId === selectedSpaceId) return;
    setSelectedSpaceId(spaceId);
    setSelectedPin(null);
    setBookingPin(null);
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

  if (spaces.length === 0) {
    return (
      <Card className="bg-secondary-background p-8 text-center">
        <p className="text-sm font-heading text-foreground/75">هنوز فضایی برای این مجموعه ثبت نشده است.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {spaces.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="فضاهای مجموعه">
          {spaces.map((space) => {
            const active = space.id === selectedSpaceId;
            return (
              <Button
                key={space.id}
                type="button"
                role="tab"
                aria-selected={active}
                variant={active ? "default" : "neutral"}
                size="sm"
                onClick={() => void handleSelectSpace(space.id)}
              >
                {space.name}
              </Button>
            );
          })}
        </div>
      ) : (
        <Badge variant="neutral" className="py-1 text-xs font-heading">
          فضا: {spaces[0]?.name}
        </Badge>
      )}

      {loadingSpace ? (
        <div className="flex h-[380px] w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background text-sm font-heading shadow-shadow sm:h-[480px]">
          در حال دریافت تصویر ۳۶۰ درجه...
        </div>
      ) : spaceError ? (
        <Alert className="bg-red-100 p-6 text-center text-red-950">
          <AlertDescription>{spaceError}</AlertDescription>
        </Alert>
      ) : !panorama ? (
        <Card className="bg-secondary-background p-8 text-center">
          <p className="text-sm font-heading text-foreground/75">
            برای این فضا هنوز تصویر ۳۶۰ درجه ثبت نشده است.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          <PanoramaViewer
            imageUrl={panorama.image_url}
            pins={panorama.pins}
            selectedPinId={selectedPin?.id ?? null}
            onSelectPin={(pin) => {
              setSelectedPin(pin);
            }}
          />

          <p className="text-xs font-base text-foreground/80">
            برای مشاهده جزئیات و هزینه رزرو، روی نشانگر میز داخل تصویر ۳۶۰ درجه بزنید.
          </p>

          {selectedPin ? (
            <Card
              role="region"
              aria-label="جزئیات میز انتخاب‌شده"
              className="bg-secondary-background"
            >
              <CardHeader className="flex flex-wrap items-start justify-between gap-4 sm:flex-row">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-lg">{selectedPin.table_number}</CardTitle>
                    <Badge variant="default" className="gap-1">
                      <Users className="size-3" />
                      ظرفیت: {selectedPin.capacity} نفر
                    </Badge>
                    <Badge variant="neutral">
                      {smokingStatusLabel(selectedPin.is_smoking)}
                    </Badge>
                  </div>
                  <p className="text-sm font-heading">
                    هزینه رزرو آنلاین: {formatToman(selectedPin.reservation_fee_toman)}
                  </p>
                  <p className="text-sm text-foreground/80">
                    وضعیت دخانیات: {smokingStatusLabel(selectedPin.is_smoking)}
                  </p>
                  {selectedPin.description ? (
                    <p className="text-xs text-foreground/75">{selectedPin.description}</p>
                  ) : null}
                </div>

                <div className="flex flex-col items-end gap-2">
                  <Button
                    type="button"
                    size="lg"
                    onClick={() => {
                      setBookingPin(selectedPin);
                      setBookingSelectionNonce((prev) => prev + 1);
                    }}
                    className="min-h-[44px]"
                  >
                    انتخاب این میز
                  </Button>
                  <button
                    type="button"
                    onClick={() => setSelectedPin(null)}
                    className="text-xs font-heading underline hover:opacity-75"
                  >
                    بستن
                  </button>
                </div>
              </CardHeader>

              <CardContent className="border-t-2 border-border pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-heading">نظرات این میز</h3>
                  {tableReviewsState.pinId === selectedPin.id &&
                  tableReviewsState.data?.average_rating !== null &&
                  tableReviewsState.data?.average_rating !== undefined ? (
                    <Badge variant="default" className="bg-amber-300 font-heading">
                      ★ {tableReviewsState.data.average_rating.toFixed(1)} (
                      {tableReviewsState.data.review_count} نظر)
                    </Badge>
                  ) : null}
                </div>
                {tableReviewsState.loading && tableReviewsState.pinId === selectedPin.id ? (
                  <p className="text-xs text-foreground/70">در حال بارگذاری نظرات...</p>
                ) : !tableReviewsState.data || tableReviewsState.data.review_count === 0 ? (
                  <p className="text-xs text-foreground/70">هنوز نظری برای این میز ثبت نشده است.</p>
                ) : (
                  <div className="space-y-2">
                    {tableReviewsState.data.reviews.map((review) => (
                      <div
                        key={review.id}
                        className="space-y-1 rounded-base border-2 border-border bg-background p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-heading">{review.reviewer_name}</span>
                          <div className="flex items-center gap-2">
                            <Badge variant="default" className="bg-amber-300 text-[11px] font-heading">
                              ★ {review.rating} از ۵
                            </Badge>
                            <span className="text-foreground/70">
                              {formatJalaliDate(review.created_at)}
                            </span>
                          </div>
                        </div>
                        <p className="text-foreground/90">{review.text}</p>
                      </div>
                    ))}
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
              selectedPin={bookingPin}
              initialResume={
                initialResume &&
                initialResume.pinId === bookingPin.id &&
                bookingSelectionNonce === 0
                  ? initialResume
                  : null
              }
              onChangeTable={() => setBookingPin(null)}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
