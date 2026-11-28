import { Sparkles } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { VenueDirectoryClient } from "@/components/VenueDirectoryClient";
import { ApiError, listPublicVenues, type VenuePublicItemOut } from "@/lib/api";

export const dynamic = "force-dynamic";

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
    <section className="space-y-6">
      <Card className="bg-main text-main-foreground">
        <CardHeader className="gap-2">
          <div className="inline-flex w-fit items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 py-1 text-xs font-heading text-foreground">
            <Sparkles className="size-3.5" />
            تور ۳۶۰ درجه و انتخاب دقیق میز
          </div>
          <CardTitle className="text-2xl sm:text-3xl">کافه‌ها و رستوران‌ها</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm font-base sm:text-base">
            فضای کافه را پیش از رفتن با نمای ۳۶۰ درجه ببینید، میز دلخواهتان را انتخاب کنید و
            به‌صورت آنلاین رزرو کنید.
          </p>
          <div className="flex flex-wrap gap-2 text-xs font-heading">
            <span className="rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 text-foreground">
              ۱. انتخاب کافه و سالن
            </span>
            <span className="rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 text-foreground">
              ۲. کلیک روی میز در نمای ۳۶۰°
            </span>
            <span className="rounded-base border-2 border-border bg-secondary-background px-2.5 py-1 text-foreground">
              ۳. پرداخت آنلاین و دریافت رسید
            </span>
          </div>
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
        <VenueDirectoryClient venues={venues} />
      )}
    </section>
  );
}
