import Link from "next/link";
import { CalendarCheck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { VenueDirectoryClient } from "@/components/VenueDirectoryClient";
import { ApiError, listPublicVenues, type VenuePublicItemOut } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function VenuesPage() {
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
    <section className="space-y-6">
      <Card className="bg-main text-main-foreground">
        <CardHeader className="flex flex-wrap items-start justify-between gap-3 sm:flex-row sm:items-center">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-heading leading-[1.35] sm:text-3xl">
                کافه‌ها و رستوران‌ها
              </h1>
              {!loadError ? (
                <Badge variant="neutral" className="bg-secondary-background tabular-nums">
                  {venues.length} مجموعه
                </Badge>
              ) : null}
            </div>
            <p className="max-w-2xl text-sm font-base leading-[1.7] sm:text-base">
              پیش از مراجعه، فضای کافه را در نمای ۳۶۰ درجه ببینید، میز دلخواهتان را انتخاب کنید و
              به‌صورت آنلاین رزرو کنید.
            </p>
          </div>

          <Link href="/my-bookings" className={buttonVariants({ variant: "neutral", size: "sm" })}>
            <CalendarCheck className="size-4" strokeWidth={2} />
            رزروهای من
          </Link>
        </CardHeader>
      </Card>

      {loadError ? (
        <Alert className="bg-red-100 text-red-950">
          <AlertTitle>خطا در دریافت اطلاعات</AlertTitle>
          <AlertDescription>{loadError}</AlertDescription>
        </Alert>
      ) : venues.length === 0 ? (
        <Card className="space-y-3 bg-secondary-background p-10 text-center">
          <p className="text-base font-heading text-foreground/85">هنوز کافه‌ای ثبت نشده است</p>
          <p className="text-sm text-foreground/70">
            اگر صاحب کافه یا رستوران هستید، می‌توانید اولین مجموعه را با تور ۳۶۰ درجه ثبت کنید.
          </p>
          <div>
            <Link
              href="/owner/venues/new"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              ثبت اولین مجموعه
            </Link>
          </div>
        </Card>
      ) : (
        <VenueDirectoryClient venues={venues} />
      )}
    </section>
  );
}
