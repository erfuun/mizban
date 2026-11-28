import Link from "next/link";
import { ArrowLeft, MapPin, Sparkles } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { ApiError, listPublicVenues, type VenuePublicItemOut } from "@/lib/api";

export const dynamic = "force-dynamic";

const VENUE_TYPE_LABELS: Record<string, string> = {
  CAFE: "کافه",
  RESTAURANT: "رستوران",
};

export default async function HomePage() {
  let venues: VenuePublicItemOut[] = [];
  let loadError: string | null = null;

  try {
    venues = await listPublicVenues();
  } catch (err) {
    loadError =
      err instanceof ApiError
        ? err.message
        : "دریافت فهرست کافه‌ها با خطا مواجه شد. لطفاً دوباره تلاش کنید.";
  }

  return (
    <section className="space-y-8">
      <Card className="bg-main text-main-foreground">
        <CardHeader className="gap-2">
          <div className="inline-flex w-fit items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 py-1 text-xs font-heading text-foreground">
            <Sparkles className="size-3.5" />
            تور ۳۶۰ درجه و انتخاب دقیق میز
          </div>
          <CardTitle className="text-2xl sm:text-3xl">کافه‌ها و رستوران‌ها</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm sm:text-base font-base">
            فضای کافه را پیش از رفتن با نمای ۳۶۰ درجه ببینید، میز دلخواهتان را روی نقشه انتخاب کنید
            و به صورت آنلاین رزرو کنید.
          </p>
        </CardContent>
      </Card>

      {loadError ? (
        <Alert className="bg-red-100 text-red-950">
          <AlertTitle>خطا در دریافت اطلاعات</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : venues.length === 0 ? (
        <Card className="bg-secondary-background p-10 text-center">
          <p className="text-sm font-heading text-foreground/80">هنوز کافه‌ای ثبت نشده است</p>
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {venues.map((venue) => (
            <Link key={venue.id} href={`/venues/${venue.slug}`} className="group block">
              <Card className="h-full justify-between bg-secondary-background transition hover:translate-x-boxShadowX hover:translate-y-boxShadowY hover:shadow-none">
                <CardHeader className="gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-lg">{venue.name}</CardTitle>
                    <Badge variant="default">
                      {VENUE_TYPE_LABELS[venue.venue_type] ?? venue.venue_type}
                    </Badge>
                  </div>
                  <p className="flex items-center gap-1.5 text-xs font-base text-foreground/75">
                    <MapPin className="size-3.5 shrink-0" />
                    <span>
                      {venue.city} — {venue.address}
                    </span>
                  </p>
                </CardHeader>
                {venue.description ? (
                  <CardContent>
                    <p className="line-clamp-2 text-sm text-foreground/85">{venue.description}</p>
                  </CardContent>
                ) : null}
                <CardFooter className="border-t-2 border-border pt-4 justify-between text-xs font-heading">
                  <span>مشاهده فضای ۳۶۰ درجه و رزرو</span>
                  <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-1" />
                </CardFooter>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
