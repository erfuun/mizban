"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { Store } from "lucide-react";

import { CityCombobox } from "@/components/CityCombobox";
import { OwnerForbidden } from "@/components/OwnerForbidden";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { Textarea } from "@/components/ui/textarea";
import { ApiError, createOwnerVenue } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { getVenueTypeLabel, isForbiddenError } from "@/lib/owner";

function mapCreateVenueErrorToPersian(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 403 || err.errorCode === "FORBIDDEN") {
      return "فقط مالکان مجموعه یا مدیران پلتفرم امکان ثبت مجموعه دارند.";
    }
    if (err.status === 422 || err.errorCode === "VALIDATION_ERROR") {
      return "لطفاً اطلاعات ورودی مجموعه را بررسی کنید.";
    }
  }
  return "ثبت مجموعه با خطا مواجه شد.";
}

export default function NewOwnerVenuePage() {
  const router = useRouter();
  const { user, loading: authLoading, refresh } = useAuth();

  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [venueType, setVenueType] = useState("CAFE");
  const [address, setAddress] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const canCreateVenue =
    user?.role === "CUSTOMER" || user?.role === "VENUE_OWNER" || user?.role === "ADMIN";
  const backHref = user?.role === "CUSTOMER" ? "/venues" : "/owner";

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent("/owner/venues/new")}`);
    }
  }, [authLoading, user, router]);

  if (authLoading || (!user && !authLoading)) {
    return (
      <Card className="mx-auto max-w-2xl bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی
      </Card>
    );
  }

  if (!canCreateVenue || forbidden) {
    return <OwnerForbidden />;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanedName = name.trim();
    const cleanedCity = city.trim();
    const cleanedAddress = address.trim();
    if (!cleanedName || !cleanedCity || !cleanedAddress) {
      setError("نام مجموعه، شهر و آدرس الزامی هستند.");
      return;
    }

    setSubmitting(true);
    try {
      const wasCustomer = user?.role === "CUSTOMER";
      const created = await createOwnerVenue({
        name: cleanedName,
        city: cleanedCity,
        venue_type: venueType,
        address: cleanedAddress,
        description: description.trim(),
        ...(slug.trim() ? { slug: slug.trim() } : {}),
      });
      if (wasCustomer) {
        await refresh();
      }
      router.push(`/owner/venues/${created.id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?next=${encodeURIComponent("/owner/venues/new")}`);
        return;
      }
      if (isForbiddenError(err)) {
        setForbidden(true);
        return;
      }
      setError(mapCreateVenueErrorToPersian(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-heading">
            <Store className="size-5" strokeWidth={1.5} />
            ثبت مجموعه جدید
          </h1>
          <p className="text-sm text-foreground/80">
            اطلاعات کافه یا رستوران خود را ثبت کنید تا پس از بارگذاری فضاها برای بررسی ارسال شود.
          </p>
        </div>
        <Link href={backHref} className={buttonVariants({ variant: "neutral", size: "sm" })}>
          {user?.role === "CUSTOMER" ? "بازگشت به کافه‌ها" : "بازگشت به مجموعه‌ها"}
        </Link>
      </div>

      <Card className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">مشخصات مجموعه</CardTitle>
          <CardDescription>
            مجموعه پس از ثبت در وضعیت پیش‌نویس ایجاد می‌شود و پس از تایید مدیر پلتفرم منتشر خواهد شد.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="venue-name">نام مجموعه</Label>
                <Input
                  id="venue-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثلاً کافه باغ"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="venue-city">شهر</Label>
                <CityCombobox
                  id="venue-city"
                  value={city}
                  onChange={setCity}
                  placeholder="تهران"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="venue-type-select">نوع مجموعه</Label>
                <Select
                  value={venueType}
                  onValueChange={(value) => setVenueType(value ?? "CAFE")}
                >
                  <SelectTrigger id="venue-type-select" aria-label="نوع مجموعه" className="w-full">
                    <SelectValue>{getVenueTypeLabel(venueType)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CAFE">کافه</SelectItem>
                    <SelectItem value="RESTAURANT">رستوران</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="venue-slug">نامک نشانی (اختیاری، انگلیسی)</Label>
                <Input
                  id="venue-slug"
                  dir="ltr"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="cafe-bagh"
                  className="text-end"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="venue-address">آدرس</Label>
              <Input
                id="venue-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="خیابان ولیعصر"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="venue-description">توضیحات</Label>
              <Textarea
                id="venue-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="توضیح کوتاه درباره فضا، امکانات و سبک کافه یا رستوران"
              />
            </div>

            {error ? (
              <Alert className="bg-red-100 text-[13px] text-red-950">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex items-center gap-3">
              <Button type="submit" disabled={submitting}>
                {submitting ? "در حال ثبت" : "ثبت مجموعه"}
              </Button>
              <Link href={backHref} className={buttonVariants({ variant: "neutral" })}>
                انصراف
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
