import Link from "next/link";
import {
  ArrowLeft,
  Clock,
  Compass,
  Lock,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
  Wallet,
} from "lucide-react";

import {
  HeroInteractivePreview,
  HowItWorksTabs,
  LandingFaqSection,
} from "@/components/landing/LandingShowcase";
import { StarBurst, StarFour } from "@/components/landing/NeobrutalismStars";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Marquee } from "@/components/ui/marquee";
import { cn } from "@/lib/utils";

const MARQUEE_ITEMS = [
  "تور ۳۶۰ درجه واقعی",
  "انتخاب دقیق میز روی تصویر",
  "اسلات‌های ۹۰ دقیقه‌ای منظم",
  "قفل ۱۰ دقیقه‌ای حین پرداخت",
  "لغو رایگان تا ۳۶ ساعت قبل",
  "بازگشت ۱۰۰٪ به کیف پول",
  "رسید شفاف آنلاین و حضوری",
  "پنل اختصاصی کافه‌داران",
];

const BENTO_FEATURES = [
  {
    title: "اول ببین، بعد میز را انتخاب کن",
    description:
      "به‌جای حدس‌زدن یا عکس‌های پراکنده، در نمای ۳۶۰ درجه واقعی داخل کافه بچرخید، نور و زاویه دید میزها را ببینید و روی پین میز دلخواه بزنید.",
    icon: Compass,
    cardClass: "bg-main text-main-foreground lg:col-span-2",
    iconWrapClass: "bg-secondary-background text-foreground",
  },
  {
    title: "قفل ۱۰ دقیقه‌ای بدون تداخل",
    description:
      "به محض تایید پیش‌فاکتور، میز انتخاب‌شده به مدت ۱۰ دقیقه به نام شما قفل می‌شود تا بدون استرس پرداخت را تکمیل کنید.",
    icon: Lock,
    cardClass: "bg-chart-4 text-foreground",
    iconWrapClass: "bg-secondary-background text-foreground",
  },
  {
    title: "اسلات ۹۰ دقیقه‌ای + ۳۰ دقیقه آماده‌سازی",
    description:
      "هر نوبت ۹۰ دقیقه است و ۳۰ دقیقه فاصله پس از آن برای نظافت و چیدمان میز در نظر گرفته می‌شود.",
    icon: Clock,
    cardClass: "bg-secondary-background text-foreground",
    iconWrapClass: "bg-main/25 text-foreground",
  },
  {
    title: "رسید تفکیک‌شده: آنلاین و حضوری",
    description:
      "در درگاه آنلاین فقط هزینه رزرو میز پرداخت می‌شود؛ افزودنی‌های طراحی مثل گل یا شمع در رسید جداگانه ثبت و در کافه تسویه می‌شوند.",
    icon: Receipt,
    cardClass: "bg-chart-5/25 text-foreground",
    iconWrapClass: "bg-secondary-background text-foreground",
  },
  {
    title: "لغو تا ۳۶ ساعت قبل با بازگشت کامل",
    description:
      "اگر برنامه‌تان تغییر کرد، تا ۳۶ ساعت قبل از نوبت لغو کنید و ۱۰۰٪ هزینه رزرو میز را در کیف پول میزبان پس بگیرید.",
    icon: RefreshCw,
    cardClass: "bg-chart-2/25 text-foreground",
    iconWrapClass: "bg-secondary-background text-foreground",
  },
];

export default function HomePage() {
  return (
    <div className="space-y-12 pb-6 sm:space-y-16">
      {/* 1. Hero Section (Neobrutalist Grid + Interactive 360 Windowed Mockup) */}
      <section className="relative overflow-hidden rounded-base border-2 border-border bg-secondary-background p-5 shadow-shadow nb-grid-bg sm:p-8 lg:p-10">
        <StarFour
          fill="#FFBF00"
          className="pointer-events-none absolute -top-3 -start-3 hidden size-12 rotate-12 sm:block"
        />
        <StarBurst
          fill="#FF7A05"
          className="pointer-events-none absolute -bottom-4 -end-4 hidden size-14 -rotate-6 sm:block"
        />

        <div className="relative z-10 grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-6">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default" className="bg-chart-4 font-heading">
                <Sparkles className="size-3.5" strokeWidth={2} />
                تور ۳۶۰ درجه + رزرو قطعی میز
              </Badge>
              <Badge variant="neutral" className="bg-background font-heading">
                میزبان کافه‌ها و رستوران‌ها
              </Badge>
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl font-heading leading-[1.3] sm:text-4xl lg:text-[42px]">
                میز دلخواهت رو قبل از رفتن توی{" "}
                <span className="inline-block rounded-base border-2 border-border bg-main px-2.5 py-0.5 text-main-foreground shadow-shadow">
                  ۳۶۰ درجه
                </span>{" "}
                ببین و قفل کن
              </h1>
              <p className="max-w-xl text-sm font-base leading-[1.8] text-foreground/85 sm:text-base">
                با میزبان، فضای کافه یا رستوران را به‌صورت ۳۶۰ درجه بگردید، پین دقیق میز مورد نظرتان
                را انتخاب کنید، اسلات ۹۰ دقیقه‌ای بردارید و رزروتان را آنلاین قطعی کنید.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/venues"
                className={cn(buttonVariants({ variant: "default", size: "lg" }), "text-base")}
              >
                مشاهده کافه‌ها و رزرو میز
                <ArrowLeft className="size-4" strokeWidth={2} />
              </Link>
              <Link
                href="/owner/venues/new"
                className={cn(buttonVariants({ variant: "neutral", size: "lg" }), "text-base")}
              >
                <Store className="size-4" strokeWidth={2} />
                ثبت کافه یا رستوران
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-3">
              <div className="flex items-center gap-2 rounded-base border-2 border-border bg-background px-3 py-2 text-xs font-heading">
                <Clock className="size-4 shrink-0 text-foreground" strokeWidth={2} />
                <span>نوبت‌های ۹۰ دقیقه‌ای</span>
              </div>
              <div className="flex items-center gap-2 rounded-base border-2 border-border bg-background px-3 py-2 text-xs font-heading">
                <Lock className="size-4 shrink-0 text-foreground" strokeWidth={2} />
                <span>قفل ۱۰ دقیقه‌ای پرداخت</span>
              </div>
              <div className="flex items-center gap-2 rounded-base border-2 border-border bg-background px-3 py-2 text-xs font-heading">
                <Wallet className="size-4 shrink-0 text-foreground" strokeWidth={2} />
                <span>لغو تا ۳۶ ساعت قبل</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <HeroInteractivePreview />
          </div>
        </div>
      </section>

      {/* 2. Neobrutalism.dev Marquee Ticker */}
      <Marquee items={MARQUEE_ITEMS} />

      {/* 3. Bento Features Grid */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <Badge variant="default" className="bg-main font-heading">
              امکانات پلتفرم
            </Badge>
            <h2 className="text-2xl font-heading sm:text-3xl">چرا میزبان متفاوت است؟</h2>
          </div>
          <p className="max-w-md text-sm text-foreground/80">
            طراحی‌شده برای اینکه هم مهمان با خیال راحت میز واقعی‌اش را رزرو کند و هم کافه مدیریت
            دقیق و بدون تداخل داشته باشد.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {BENTO_FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card
                key={feature.title}
                className={cn(
                  "justify-between transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:translate-x-boxShadowX hover:translate-y-boxShadowY hover:shadow-none",
                  feature.cardClass
                )}
              >
                <CardHeader className="gap-3">
                  <div
                    className={cn(
                      "inline-flex size-11 items-center justify-center rounded-base border-2 border-border shadow-shadow",
                      feature.iconWrapClass
                    )}
                  >
                    <Icon className="size-5" strokeWidth={2} />
                  </div>
                  <CardTitle className="text-lg sm:text-xl">{feature.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-[1.75] opacity-90">{feature.description}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* 4. Interactive How-It-Works (Customers & Venue Owners) */}
      <section>
        <HowItWorksTabs />
      </section>

      {/* 5. Venue Owners Spotlight Banner */}
      <section className="relative overflow-hidden rounded-base border-2 border-border bg-chart-4 p-6 shadow-shadow sm:p-8">
        <div className="grid items-center gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-8">
            <Badge variant="neutral" className="bg-secondary-background font-heading">
              <Store className="size-3.5" strokeWidth={2} />
              برای صاحبان کافه و رستوران
            </Badge>
            <h2 className="text-2xl font-heading sm:text-3xl">
              استودیوی ۳۶۰ درجه و مدیریت حرفه‌ای رزرو میز
            </h2>
            <p className="max-w-2xl text-sm leading-[1.8] text-foreground/90 sm:text-base">
              فضاهای مجموعه را با عکس ۳۶۰ درجه معرفی کنید، پین هر میز را با ظرفیت و تعرفه دلخواه روی
              تصویر بگذارید، افزودنی‌های تزئینی تعریف کنید و رزروها را بدون تداخل زمانی در پنل
              اختصاصی مدیریت کنید.
            </p>
            <div className="flex flex-wrap gap-2 pt-1 text-xs font-heading">
              <span className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 py-1.5">
                <Compass className="size-3.5" strokeWidth={2} />
                استودیوی چیدمان پین ۳۶۰
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 py-1.5">
                <ShieldCheck className="size-3.5" strokeWidth={2} />
                مسدودسازی اسلات‌های خاص
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-3 py-1.5">
                <Sparkles className="size-3.5" strokeWidth={2} />
                افزودنی‌های طراحی میز
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row lg:col-span-4 lg:flex-col lg:items-end">
            <Link
              href="/owner/venues/new"
              className={cn(
                buttonVariants({ variant: "neutral", size: "lg" }),
                "w-full justify-center bg-secondary-background lg:w-auto"
              )}
            >
              ثبت مجموعه جدید
              <ArrowLeft className="size-4" strokeWidth={2} />
            </Link>
            <Link
              href="/owner"
              className={cn(
                buttonVariants({ variant: "default", size: "lg" }),
                "w-full justify-center bg-secondary-background text-foreground lg:w-auto"
              )}
            >
              ورود به پنل کافه‌دار
            </Link>
          </div>
        </div>
      </section>

      {/* 6. FAQ Section (neobrutalism.dev Accordion) */}
      <LandingFaqSection />

      {/* 7. Final Closing CTA */}
      <section className="relative overflow-hidden rounded-base border-2 border-border bg-main p-6 text-center text-main-foreground shadow-shadow sm:p-10">
        <StarFour
          fill="#FFFFFF"
          className="pointer-events-none absolute top-4 start-6 hidden size-10 rotate-12 sm:block"
        />
        <StarBurst
          fill="#FFBF00"
          className="pointer-events-none absolute bottom-4 end-6 hidden size-12 -rotate-12 sm:block"
        />

        <div className="relative z-10 mx-auto max-w-2xl space-y-4">
          <h2 className="text-2xl font-heading sm:text-3xl">
            آماده‌اید میز بعدی خودتان را از زاویه ۳۶۰ درجه ببینید؟
          </h2>
          <p className="text-sm leading-[1.75] sm:text-base">
            همین حالا فهرست کافه‌ها و رستوران‌های فعال را ببینید یا با شماره موبایل وارد حساب میزبان
            شوید.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link
              href="/venues"
              className={cn(
                buttonVariants({ variant: "neutral", size: "lg" }),
                "bg-secondary-background"
              )}
            >
              مشاهده فهرست کافه‌ها
              <ArrowLeft className="size-4" strokeWidth={2} />
            </Link>
            <Link
              href="/login"
              className={cn(
                buttonVariants({ variant: "neutral", size: "lg" }),
                "bg-chart-4 text-foreground"
              )}
            >
              ورود با شماره موبایل
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
