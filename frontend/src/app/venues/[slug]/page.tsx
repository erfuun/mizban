import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowRight, MapPin, Star } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { VenuePanoramaExplorer } from "@/components/VenuePanoramaExplorer";
import {
  ApiError,
  getPublicSpacePanorama,
  getPublicVenueBySlug,
  listPublicVenueSpaces,
  listVenueReviews,
  type PublicPanoramaOut,
  type ReviewListOut,
  type SpaceOut,
} from "@/lib/api";
import { formatJalaliDate, formatPersianDigits, formatReviewerDisplayName } from "@/lib/jalali";

export const dynamic = "force-dynamic";

const VENUE_TYPE_LABELS: Record<string, string> = {
  CAFE: "کافه",
  RESTAURANT: "رستوران",
};

export default async function VenueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ reviews_limit?: string }>;
}) {
  const { slug } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const parsedLimit = Number(resolvedSearchParams.reviews_limit ?? "20");
  const reviewsLimit = Number.isInteger(parsedLimit)
    ? Math.min(100, Math.max(20, parsedLimit))
    : 20;

  let spaces: SpaceOut[] = [];
  let spacesError = false;

  const [venueResult, spacesResult] = await Promise.allSettled([
    getPublicVenueBySlug(slug),
    listPublicVenueSpaces(slug),
  ]);

  if (venueResult.status === "rejected") {
    const err = venueResult.reason;
    if (err instanceof ApiError && err.status === 404) {
      notFound();
    }
    throw err;
  }
  const venue = venueResult.value;

  if (spacesResult.status === "fulfilled") {
    spaces = spacesResult.value;
  } else if (!(spacesResult.reason instanceof ApiError && spacesResult.reason.status === 404)) {
    spacesError = true;
  }

  const firstSpaceId = spaces[0]?.id ?? null;
  let initialPanorama: PublicPanoramaOut | null = null;
  let initialPanoramaError = false;
  let venueReviews: ReviewListOut = {
    average_rating: null,
    review_count: 0,
    reviews: [],
  };
  let venueReviewsError = false;

  const [panoramaResult, reviewsResult] = await Promise.allSettled([
    firstSpaceId !== null ? getPublicSpacePanorama(firstSpaceId) : Promise.resolve(null),
    listVenueReviews(venue.id, { limit: reviewsLimit, offset: 0 }),
  ]);

  if (panoramaResult.status === "fulfilled") {
    initialPanorama = panoramaResult.value;
  } else if (!(panoramaResult.reason instanceof ApiError && panoramaResult.reason.status === 404)) {
    initialPanoramaError = true;
  }

  if (reviewsResult.status === "fulfilled") {
    venueReviews = reviewsResult.value;
  } else if (!(reviewsResult.reason instanceof ApiError && reviewsResult.reason.status === 404)) {
    venueReviewsError = true;
  }

  return (
    <section className="space-y-6">
      <Card className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-start justify-between gap-4 sm:flex-row">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-2xl">
                <bdi>{venue.name}</bdi>
              </CardTitle>
              <Badge variant="default" className="bg-main font-heading">
                {VENUE_TYPE_LABELS[venue.venue_type] ?? venue.venue_type}
              </Badge>
            </div>
            <p className="flex items-center gap-1.5 text-sm text-foreground/80">
              <MapPin className="size-4 shrink-0" strokeWidth={1.5} />
              <span>
                {venue.city}، {venue.address}
              </span>
            </p>
            {venue.description ? (
              <p className="pt-1 text-sm text-foreground/85">{venue.description}</p>
            ) : null}
          </div>

          <Link href="/venues" className={buttonVariants({ variant: "neutral", size: "sm" })}>
            <ArrowRight className="size-4" strokeWidth={1.5} />
            بازگشت به فهرست کافه‌ها
          </Link>
        </CardHeader>
      </Card>

      <Suspense
        fallback={
          <div className="flex h-96 w-full items-center justify-center rounded-base border-2 border-border bg-secondary-background text-sm font-heading shadow-shadow sm:h-[480px]">
            در حال بارگذاری نمایشگر ۳۶۰ درجه
          </div>
        }
      >
        <VenuePanoramaExplorer
          venueId={venue.id}
          venueName={venue.name}
          venueSlug={venue.slug}
          designAddons={venue.design_addons}
          bookingLeadPolicy={venue.booking_lead_policy}
          bookingLeadHours={venue.booking_lead_hours}
          cancellationPolicy={venue.cancellation_policy}
          cancellationHours={venue.cancellation_hours}
          spaces={spaces}
          initialSpaceId={firstSpaceId}
          initialPanorama={initialPanorama}
          spacesError={spacesError}
          initialPanoramaError={initialPanoramaError}
        />
      </Suspense>

      <Card className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-border sm:flex-row">
          <CardTitle className="text-lg">نظرات مشتریان</CardTitle>
          {venueReviews.average_rating !== null ? (
            <div className="flex items-center gap-2 text-sm tabular-nums">
              <Badge variant="default" className="bg-amber-300 font-heading">
                <Star className="size-3.5 fill-current" strokeWidth={1.5} />
                {formatPersianDigits(venueReviews.average_rating.toFixed(1))}
              </Badge>
              <span className="text-foreground/75">
                ({formatPersianDigits(venueReviews.review_count)} نظر)
              </span>
            </div>
          ) : (
            <span className="text-[13px] tabular-nums text-foreground/70">
              ({formatPersianDigits(venueReviews.review_count)} نظر)
            </span>
          )}
        </CardHeader>

        <CardContent>
          {venueReviewsError ? (
            <Alert className="bg-red-100 text-red-950">
              <AlertDescription>دریافت نظرات مشتریان با خطا مواجه شد.</AlertDescription>
            </Alert>
          ) : venueReviews.review_count === 0 ? (
            <p className="text-sm text-foreground/70">هنوز نظری ثبت نشده است</p>
          ) : (
            <div className="space-y-3">
              {venueReviews.reviews.map((review) => (
                <div
                  key={review.id}
                  className="space-y-2 rounded-base border-2 border-border bg-background p-4 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-heading">
                        <bdi>{formatReviewerDisplayName(review.reviewer_name)}</bdi>
                      </span>
                      <Badge variant="neutral">میز {review.table_number}</Badge>
                    </div>
                    <div className="flex items-center gap-3 text-[13px] tabular-nums">
                      <Badge variant="default" className="bg-amber-300 font-heading">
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

              {venueReviews.reviews.length < venueReviews.review_count && reviewsLimit < 100 ? (
                <div className="pt-2">
                  <Link
                    href={`/venues/${encodeURIComponent(venue.slug)}?reviews_limit=${Math.min(100, reviewsLimit + 20)}`}
                    scroll={false}
                    className={buttonVariants({ variant: "neutral", size: "sm" })}
                  >
                    نمایش نظرات بیشتر
                  </Link>
                </div>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
