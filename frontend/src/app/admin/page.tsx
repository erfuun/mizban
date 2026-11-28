"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useEffect } from "react";
import { BarChart3, MessageSquare, ShieldCheck, Store } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/lib/auth";

export default function AdminDashboardPage() {
  const router = useRouter();
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/login?next=${encodeURIComponent("/admin")}`);
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <Card className="bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (user.role !== "ADMIN") {
    return (
      <Alert className="bg-red-100 text-red-950">
        <AlertDescription>فقط مدیران کل پلتفرم به پنل مدیریت دسترسی دارند.</AlertDescription>
      </Alert>
    );
  }

  const sections = [
    {
      href: "/admin/venues",
      title: "مدیریت و تایید مجموعه‌ها",
      description: "بررسی کافه‌ها و رستوران‌های در انتظار تایید، تایید نهایی یا رد با ثبت دلیل.",
      icon: Store,
      cta: "ورود به صف بررسی کافه‌ها",
    },
    {
      href: "/admin/reviews",
      title: "مدیریت و پایش نظرها",
      description: "مشاهده نظرهای مشتریان به تفکیک مجموعه و پنهان یا نمایان کردن نظرات.",
      icon: MessageSquare,
      cta: "مدیریت نظرها",
    },
    {
      href: "/admin/financial-report",
      title: "گزارش مالی پلتفرم",
      description: "گزارش تراکنش‌های درگاه پرداخت، دفتر کل کیف پول و اشتراک‌ها بر اساس تاریخ تهران.",
      icon: BarChart3,
      cta: "مشاهده گزارش مالی",
    },
  ];

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-heading">
            <ShieldCheck className="size-6" />
            پنل مدیریت پلتفرم
          </h1>
          <p className="text-sm text-foreground/80">
            مدیریت بررسی مجموعه‌ها، پایش نظرات کاربران و گزارش‌های مالی
          </p>
        </div>
        <Link href="/" className={buttonVariants({ variant: "neutral", size: "sm" })}>
          بازگشت به صفحه اصلی
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {sections.map((section) => {
          const Icon = section.icon;
          return (
            <Card key={section.href} className="flex flex-col justify-between bg-secondary-background">
              <CardHeader>
                <div className="mb-2 flex size-10 items-center justify-center rounded-base border-2 border-border bg-main text-main-foreground">
                  <Icon className="size-5" />
                </div>
                <CardTitle className="text-lg">{section.title}</CardTitle>
                <CardDescription>{section.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  href={section.href}
                  className={buttonVariants({ variant: "default", size: "sm", className: "w-full" })}
                >
                  {section.cta}
                </Link>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
