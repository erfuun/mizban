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
} from "lucide-react";

import {
  HeroInteractivePreview,
  HowItWorksTabs,
  LandingFaqSection,
} from "@/components/landing/LandingShowcase";
import { buttonVariants } from "@/components/ui/button";
import { Marquee } from "@/components/ui/marquee";
import { cn } from "@/lib/utils";

const MARQUEE_ITEMS = [
  "تور ۳۶۰ درجه واقعی",
  "انتخاب دقیق میز روی تصویر",
  "اسلات‌های ۹۰ دقیقه‌ای منظم",
  "قفل ۱۰ دقیقه‌ای حین پرداخت",
  "لغو رایگان طبق قوانین کافه",
  "بازگشت ۱۰۰٪ به کیف پول",
  "رسید شفاف آنلاین و حضوری",
  "پنل اختصاصی کافه‌داران",
];

const EDITORIAL_FEATURES = [
  {
    index: "۰۱",
    title: "اول ببین، بعد میز را انتخاب کن",
    description:
      "به‌جای حدس‌زدن یا عکس‌های پراکنده، در نمای ۳۶۰ درجه واقعی داخل کافه بچرخید، نور و زاویه دید میزها را ببینید و روی پین میز دلخواه بزنید.",
    icon: Compass,
    cellClass: "bg-main text-main-foreground lg:col-span-2",
    iconClass: "bg-secondary-background text-foreground",
    indexClass: "text-main-foreground/45",
    bodyClass: "text-main-foreground/90",
  },
  {
    index: "۰۲",
    title: "قفل ۱۰ دقیقه‌ای بدون تداخل",
    description:
      "به محض تایید پیش‌فاکتور، میز انتخاب‌شده به مدت ۱۰ دقیقه به نام شما قفل می‌شود تا بدون استرس پرداخت را تکمیل کنید.",
    icon: Lock,
    cellClass: "bg-secondary-background text-foreground",
    iconClass: "bg-accent text-foreground",
    indexClass: "text-foreground/30",
    bodyClass: "text-foreground/80",
  },
  {
    index: "۰۳",
    title: "اسلات ۹۰ دقیقه‌ای + ۳۰ دقیقه آماده‌سازی",
    description:
      "هر نوبت ۹۰ دقیقه است و ۳۰ دقیقه فاصله پس از آن برای نظافت و چیدمان میز در نظر گرفته می‌شود.",
    icon: Clock,
    cellClass: "bg-background text-foreground",
    iconClass: "bg-secondary-background text-foreground",
    indexClass: "text-foreground/30",
    bodyClass: "text-foreground/80",
  },
  {
    index: "۰۴",
    title: "رسید تفکیک‌شده: آنلاین و حضوری",
    description:
      "در درگاه آنلاین فقط هزینه رزرو میز پرداخت می‌شود؛ افزودنی‌های طراحی مثل گل یا شمع در رسید جداگانه ثبت و در کافه تسویه می‌شوند.",
    icon: Receipt,
    cellClass: "bg-secondary-background text-foreground",
    iconClass: "bg-secondary-background text-foreground",
    indexClass: "text-foreground/30",
    bodyClass: "text-foreground/80",
  },
  {
    index: "۰۵",
    title: "لغو منعطف با بازگشت کامل به کیف پول",
    description:
      "اگر برنامه‌تان تغییر کرد، در مهلت تعیین‌شده کافه (پیش‌فرض تا ۱۲ ساعت قبل از نوبت) لغو کنید و ۱۰۰٪ هزینه رزرو میز را در کیف پول میزبان پس بگیرید.",
    icon: RefreshCw,
    cellClass: "bg-background text-foreground",
    iconClass: "bg-main text-main-foreground",
    indexClass: "text-foreground/30",
    bodyClass: "text-foreground/80",
  },
];

const OWNER_HIGHLIGHTS = [
  {
    icon: Compass,
    title: "استودیوی چیدمان پین ۳۶۰",
    detail: "هر میز را با ظرفیت و تعرفه روی تصویر واقعی سالن ثبت کنید.",
  },
  {
    icon: ShieldCheck,
    title: "مسدودسازی اسلات‌های خاص",
    detail: "مراسم اختصاصی یا تعمیرات را بدون تداخل با رزروها مدیریت کنید.",
  },
  {
    icon: Sparkles,
    title: "افزودنی‌های طراحی میز",
    detail: "گل‌آرایی، کیک و شمع را با تسویه حضوری شفاف به مهمان پیشنهاد دهید.",
  },
];

export default function HomePage() {
  return (
    <div>
      {/* 1. Full-Bleed Editorial Hero Band */}
      <section className="border-b-2 border-border bg-background nb-grid-bg">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-12 lg:gap-12 lg:py-20">
          <div className="space-y-7 lg:col-span-5">
            <p className="inline-flex items-center gap-2 text-xs font-heading text-foreground/80 sm:text-sm">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 border border-border bg-main"
              />
              تور ۳۶۰ درجه + رزرو قطعی میز
            </p>

            <div className="space-y-4">
              <h1 className="text-[clamp(2.15rem,1.4rem+2.6vw,3.45rem)] font-heading leading-[1.22] text-foreground">
                میز دلخواهت رو قبل از رفتن توی{" "}
                <span className="px-1 shadow-[inset_0_-0.3em_0_0_var(--main)]">۳۶۰ درجه</span> ببین
                و قفل کن
              </h1>
              <p className="max-w-[44ch] text-base leading-[1.85] text-foreground/80">
                با میزبان، فضای کافه یا رستوران را به‌صورت ۳۶۰ درجه بگردید، پین دقیق میز مورد نظرتان
                را انتخاب کنید، اسلات ۹۰ دقیقه‌ای بردارید و رزروتان را آنلاین قطعی کنید.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-3">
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

            <dl className="grid grid-cols-3 gap-4 border-t-2 border-border pt-6">
              <div>
                <dt className="text-xs text-foreground/70">نوبت رزرو</dt>
                <dd className="mt-0.5 text-lg font-heading tabular-nums">۹۰ دقیقه</dd>
              </div>
              <div className="border-s-2 border-border/20 ps-4">
                <dt className="text-xs text-foreground/70">قفل پرداخت</dt>
                <dd className="mt-0.5 text-lg font-heading tabular-nums">۱۰ دقیقه</dd>
              </div>
              <div className="border-s-2 border-border/20 ps-4">
                <dt className="text-xs text-foreground/70">لغو رایگان</dt>
                <dd className="mt-0.5 text-lg font-heading tabular-nums">تا ۱۲ ساعت</dd>
              </div>
            </dl>
          </div>

          <div className="lg:col-span-7">
            <HeroInteractivePreview />
          </div>
        </div>
      </section>

      {/* 2. Full-Bleed Dark-Ink Marquee */}
      <Marquee items={MARQUEE_ITEMS} className="border-t-0" />

      {/* 3. Architectural Shared-Border Feature Grid */}
      <section className="border-b-2 border-border bg-secondary-background py-16 sm:py-20">
        <div className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
          <div className="grid gap-4 lg:grid-cols-12 lg:items-end">
            <div className="space-y-2 lg:col-span-7">
              <p className="inline-flex items-center gap-2 text-xs font-heading text-foreground/75">
                <span
                  aria-hidden="true"
                  className="inline-block size-2.5 border border-border bg-main"
                />
                امکانات پلتفرم
              </p>
              <h2 className="text-[clamp(1.75rem,1.25rem+1.6vw,2.5rem)] font-heading">
                چرا میزبان متفاوت است؟
              </h2>
            </div>
            <p className="max-w-[44ch] text-sm leading-[1.85] text-foreground/75 lg:col-span-5 lg:justify-self-end">
              طراحی‌شده برای اینکه هم مهمان با خیال راحت میز واقعی‌اش را رزرو کند و هم کافه مدیریت
              دقیق و بدون تداخل داشته باشد.
            </p>
          </div>

          <div className="grid gap-[2px] overflow-hidden rounded-base border-2 border-border bg-border shadow-shadow md:grid-cols-2 lg:grid-cols-3">
            {EDITORIAL_FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <article
                  key={feature.title}
                  className={cn(
                    "flex flex-col justify-between gap-8 p-6 sm:p-8",
                    feature.cellClass
                  )}
                >
                  <div className="space-y-5">
                    <div className="flex items-center justify-between">
                      <span
                        className={cn(
                          "inline-flex size-11 items-center justify-center rounded-base border-2 border-border",
                          feature.iconClass
                        )}
                      >
                        <Icon className="size-5" strokeWidth={2} />
                      </span>
                      <span
                        className={cn("text-2xl font-heading tabular-nums", feature.indexClass)}
                      >
                        {feature.index}
                      </span>
                    </div>
                    <h3 className="text-xl font-heading leading-[1.3]">{feature.title}</h3>
                  </div>

                  <p className={cn("text-sm leading-[1.85]", feature.bodyClass)}>
                    {feature.description}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Interactive How-It-Works Band */}
      <section className="border-b-2 border-border bg-background py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <HowItWorksTabs />
        </div>
      </section>

      {/* 5. Venue Owners Editorial Poster Band */}
      <section className="border-b-2 border-border bg-accent py-16 sm:py-20">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-6 lg:col-span-6">
            <p className="inline-flex items-center gap-2 text-xs font-heading text-foreground">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 border border-border bg-foreground"
              />
              برای صاحبان کافه و رستوران
            </p>
            <h2 className="text-[clamp(1.8rem,1.25rem+1.8vw,2.75rem)] font-heading leading-[1.2]">
              استودیوی ۳۶۰ درجه و مدیریت حرفه‌ای رزرو میز
            </h2>
            <p className="max-w-[46ch] text-base leading-[1.85] text-foreground/85">
              فضاهای مجموعه را با عکس ۳۶۰ درجه معرفی کنید، پین هر میز را با ظرفیت و تعرفه دلخواه روی
              تصویر بگذارید، افزودنی‌های تزئینی تعریف کنید و رزروها را بدون تداخل زمانی در پنل
              اختصاصی مدیریت کنید.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/owner/venues/new"
                className={cn(
                  buttonVariants({ variant: "neutral", size: "lg" }),
                  "bg-foreground text-secondary-background hover:bg-foreground/95"
                )}
              >
                ثبت مجموعه جدید
                <ArrowLeft className="size-4" strokeWidth={2} />
              </Link>
              <Link
                href="/owner"
                className={cn(
                  buttonVariants({ variant: "neutral", size: "lg" }),
                  "bg-secondary-background text-foreground"
                )}
              >
                ورود به پنل کافه‌دار
              </Link>
            </div>
          </div>

          <div className="lg:col-span-6">
            <ul className="divide-y-2 divide-border overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-lg-brutal">
              {OWNER_HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.title} className="flex items-start gap-4 p-5 sm:p-6">
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-base border-2 border-border bg-background text-foreground">
                      <Icon className="size-5" strokeWidth={2} />
                    </span>
                    <div className="space-y-1">
                      <h3 className="text-base font-heading">{item.title}</h3>
                      <p className="text-sm leading-[1.75] text-foreground/75">{item.detail}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </section>

      {/* 6. Editorial FAQ Band */}
      <section className="border-b-2 border-border bg-secondary-background py-16 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <LandingFaqSection />
        </div>
      </section>

      {/* 7. Closing Editorial CTA Band */}
      <section className="bg-main py-16 text-main-foreground sm:py-20">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-4 sm:px-6 lg:flex-row lg:items-center">
          <div className="space-y-3">
            <h2 className="max-w-2xl text-[clamp(1.75rem,1.25rem+1.7vw,2.6rem)] font-heading leading-[1.22]">
              آماده‌اید میز بعدی خودتان را از زاویه ۳۶۰ درجه ببینید؟
            </h2>
            <p className="max-w-[52ch] text-base leading-[1.8] text-main-foreground/85">
              همین حالا فهرست کافه‌ها و رستوران‌های فعال را ببینید یا با شماره موبایل وارد حساب
              میزبان شوید.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <Link
              href="/venues"
              className={cn(
                buttonVariants({ variant: "neutral", size: "lg" }),
                "bg-foreground text-secondary-background hover:bg-foreground/95"
              )}
            >
              مشاهده فهرست کافه‌ها
              <ArrowLeft className="size-4" strokeWidth={2} />
            </Link>
            <Link
              href="/login"
              className={cn(
                buttonVariants({ variant: "neutral", size: "lg" }),
                "bg-secondary-background text-foreground"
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
