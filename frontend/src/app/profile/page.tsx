"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";
import { User } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, updateMyProfile } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: "مشتری",
  VENUE_OWNER: "کافه‌دار",
  ADMIN: "مدیر پلتفرم",
};

export default function ProfilePage() {
  const router = useRouter();
  const { user, loading: authLoading, refresh } = useAuth();

  const [firstName, setFirstName] = useState("");
  const [initializedForUserId, setInitializedForUserId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(`/login?next=${encodeURIComponent("/profile")}`);
      return;
    }
    if (initializedForUserId !== user.id) {
      setFirstName(user.first_name ?? "");
      setInitializedForUserId(user.id);
    }
  }, [authLoading, user, router, initializedForUserId]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    const cleaned = firstName.trim();
    if (cleaned.length > 100) {
      setErrorMessage("نام کوچک نباید بیشتر از ۱۰۰ کاراکتر باشد.");
      return;
    }

    setSaving(true);
    try {
      const updated = await updateMyProfile(cleaned);
      setFirstName(updated.first_name ?? "");
      await refresh();
      setSuccessMessage("نام کوچک با موفقیت ذخیره شد.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace(`/login?next=${encodeURIComponent("/profile")}`);
        return;
      }
      if (err instanceof ApiError && err.status === 422) {
        setErrorMessage("نام کوچک نباید بیشتر از ۱۰۰ کاراکتر باشد.");
        return;
      }
      setErrorMessage("ذخیره اطلاعات پروفایل با خطا مواجه شد. لطفاً دوباره تلاش کنید.");
    } finally {
      setSaving(false);
    }
  }

  if (authLoading) {
    return (
      <Card className="mx-auto max-w-2xl bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (!user) {
    return null;
  }

  const roleLabel = ROLE_LABELS[user.role] ?? "نامشخص";

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-heading">
            <User className="size-6" strokeWidth={1.75} />
            پروفایل من
          </h1>
          <p className="text-sm text-foreground/80">
            مشاهده اطلاعات حساب کاربری و ویرایش نام کوچک برای نمایش در دیدگاه‌ها
          </p>
        </div>
        <Link href="/wallet" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          کیف پول من
        </Link>
      </div>

      <Card className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">اطلاعات حساب</CardTitle>
          <CardDescription>شماره موبایل و نقش کاربری فقط‌خواندنی هستند.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="profile-phone">شماره موبایل</Label>
            <Input
              id="profile-phone"
              type="text"
              dir="ltr"
              value={user.phone}
              readOnly
              className="bg-background text-end tabular-nums"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="profile-role">نقش کاربری</Label>
            <Input
              id="profile-role"
              type="text"
              value={roleLabel}
              readOnly
              className="bg-background"
            />
          </div>
        </CardContent>
      </Card>

      <Card className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">ویرایش نام کوچک</CardTitle>
          <CardDescription>
            این نام در دیدگاه‌های عمومی شما نمایش داده می‌شود؛ با خالی گذاشتن آن، عنوان «Customer»
            نشان داده خواهد شد.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {errorMessage ? (
              <Alert className="bg-red-100 text-red-950">
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            ) : null}

            {successMessage ? (
              <Alert className="bg-emerald-100 text-emerald-950">
                <AlertDescription>{successMessage}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="profile-first-name">نام کوچک</Label>
              <Input
                id="profile-first-name"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="مثلاً سارا"
              />
              <p className="text-xs text-foreground/70">حداکثر ۱۰۰ کاراکتر</p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={saving}>
                {saving ? "در حال ذخیره..." : "ذخیره تغییرات"}
              </Button>
              {firstName ? (
                <Button
                  type="button"
                  variant="neutral"
                  disabled={saving}
                  onClick={() => setFirstName("")}
                >
                  پاک کردن نام
                </Button>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
