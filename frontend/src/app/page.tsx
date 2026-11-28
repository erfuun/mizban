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
          <CardTitle className="text-2xl sm:text-3xl">کافه‌ها و رستوران‌ها</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="max-w-2xl text-sm font-base leading-[1.7] sm:text-base">
            پیش از مراجعه، فضای کافه را در نمای ۳۶۰ درجه ببینید، میز دلخواهتان را انتخاب کنید و
            به‌صورت آنلاین رزرو کنید.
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
        <VenueDirectoryClient venues={venues} />
      )}
    </section>
  );
}
