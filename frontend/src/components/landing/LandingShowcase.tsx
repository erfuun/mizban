"use client";

import Link from "next/link";
import React, { useState } from "react";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Compass,
  CreditCard,
  Eye,
  Flame,
  MapPin,
  Sparkles,
  Store,
  Users,
} from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

interface DemoPin {
  id: string;
  tableNumber: string;
  title: string;
  zone: string;
  capacity: number;
  isSmoking: boolean;
  feeToman: string;
  slots: string[];
  top: string;
  left: string;
  accentClass: string;
}

const DEFAULT_PIN: DemoPin = {
  id: "pin-window",
  tableNumber: "میز ۲",
  title: "کنار پنجره آفتاب‌گیر",
  zone: "سالن اصلی",
  capacity: 2,
  isSmoking: false,
  feeToman: "۲۵,۰۰۰ تومان",
  slots: ["۱۷:۰۰", "۱۹:۰۰", "۲۱:۰۰"],
  top: "38%",
  left: "24%",
  accentClass: "bg-main text-main-foreground",
};

const DEMO_PINS: DemoPin[] = [
  DEFAULT_PIN,
  {
    id: "pin-terrace",
    tableNumber: "میز ۵",
    title: "تراس روباز و سرسبز",
    zone: "تراس",
    capacity: 4,
    isSmoking: true,
    feeToman: "۳۵,۰۰۰ تومان",
    slots: ["۱۸:۰۰", "۲۰:۰۰", "۲۲:۰۰"],
    top: "30%",
    left: "68%",
    accentClass: "bg-chart-4 text-foreground",
  },
  {
    id: "pin-cozy",
    tableNumber: "میز ۸",
    title: "گوشه دنج مطالعه و کار",
    zone: "بخش آرام",
    capacity: 2,
    isSmoking: false,
    feeToman: "۲۰,۰۰۰ تومان",
    slots: ["۱۶:۰۰", "۱۸:۰۰", "۲۰:۰۰"],
    top: "64%",
    left: "50%",
    accentClass: "bg-chart-2 text-foreground",
  },
];

export function HeroInteractivePreview() {
  const [activePinId, setActivePinId] = useState<string>(DEFAULT_PIN.id);
  const [selectedSlot, setSelectedSlot] = useState<string>(DEFAULT_PIN.slots[1] ?? "۱۹:۰۰");

  const activePin = DEMO_PINS.find((pin) => pin.id === activePinId) ?? DEFAULT_PIN;

  function handleSelectPin(pin: DemoPin) {
    setActivePinId(pin.id);
    setSelectedSlot(pin.slots[0] ?? "۱۸:۰۰");
  }

  return (
    <div className="overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-shadow">
      {/* Windowed browser chrome inspired by neobrutalism.dev windowed template */}
      <div className="flex items-center justify-between border-b-2 border-border bg-chart-4 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex size-3.5 rounded-full border-2 border-border bg-secondary-background" />
          <span className="inline-flex size-3.5 rounded-full border-2 border-border bg-main" />
          <span className="inline-flex size-3.5 rounded-full border-2 border-border bg-chart-2" />
        </div>
        <span className="text-xs font-heading text-foreground sm:text-[13px]">
          پیش‌نمایش تور ۳۶۰ درجه میزبان
        </span>
        <Badge variant="neutral" className="bg-secondary-background text-xs">
          <Compass className="size-3.5" strokeWidth={2} />
          ۳۶۰° تعاملی
        </Badge>
      </div>

      {/* Interactive panorama canvas */}
      <div className="relative h-64 overflow-hidden border-b-2 border-border bg-background nb-grid-bg sm:h-72">
        {/* Decorative architectural cafe backdrop SVG */}
        <svg
          viewBox="0 0 600 280"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        >
          {/* Horizon / panorama curve */}
          <path
            d="M0 185 Q150 155 300 185 T600 185 L600 280 L0 280 Z"
            fill="#FFFFFF"
            stroke="#000000"
            strokeWidth="3"
          />
          {/* Window frame on left */}
          <rect
            x="42"
            y="34"
            width="148"
            height="120"
            rx="6"
            fill="#FFF3C4"
            stroke="#000000"
            strokeWidth="3"
          />
          <line x1="116" y1="34" x2="116" y2="154" stroke="#000000" strokeWidth="3" />
          <line x1="42" y1="94" x2="190" y2="94" stroke="#000000" strokeWidth="3" />

          {/* Hanging pendant lamps */}
          <line x1="295" y1="0" x2="295" y2="48" stroke="#000000" strokeWidth="3" />
          <path
            d="M275 48H315L325 70H265L275 48Z"
            fill="#00B8C4"
            stroke="#000000"
            strokeWidth="3"
          />

          {/* Terrace glass door & greenery on right */}
          <rect
            x="375"
            y="28"
            width="180"
            height="136"
            rx="6"
            fill="#D8F8F6"
            stroke="#000000"
            strokeWidth="3"
          />
          <circle cx="498" cy="126" r="24" fill="#7A83FF" stroke="#000000" strokeWidth="3" />
          <circle cx="524" cy="110" r="20" fill="#00B8C4" stroke="#000000" strokeWidth="3" />

          {/* Stylized tables */}
          <ellipse
            cx="145"
            cy="198"
            rx="44"
            ry="15"
            fill="#FFBF00"
            stroke="#000000"
            strokeWidth="3"
          />
          <ellipse
            cx="410"
            cy="184"
            rx="52"
            ry="16"
            fill="#00B8C4"
            stroke="#000000"
            strokeWidth="3"
          />
          <ellipse
            cx="300"
            cy="232"
            rx="46"
            ry="15"
            fill="#FF7A05"
            stroke="#000000"
            strokeWidth="3"
          />
        </svg>

        {/* Interactive compass hint pill */}
        <div className="pointer-events-none absolute top-3 start-3 rounded-base border-2 border-border bg-secondary-background/95 px-2.5 py-1 text-xs font-heading shadow-shadow">
          روی یکی از پین‌های میز کلیک کنید
        </div>

        {/* Interactive Hotspot Pins */}
        {DEMO_PINS.map((pin) => {
          const isActive = pin.id === activePin.id;
          return (
            <button
              key={pin.id}
              type="button"
              onClick={() => handleSelectPin(pin)}
              aria-pressed={isActive}
              style={{ top: pin.top, left: pin.left }}
              className={cn(
                "absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-base border-2 border-border px-2.5 py-1 text-xs font-heading transition-[transform,box-shadow] duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-black",
                isActive
                  ? cn(pin.accentClass, "z-20 scale-110 shadow-shadow")
                  : "z-10 bg-secondary-background text-foreground shadow-shadow hover:scale-105"
              )}
            >
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5 shrink-0" strokeWidth={2.2} />
                {pin.tableNumber}
              </span>
            </button>
          );
        })}
      </div>

      {/* Live Selected Table Summary */}
      <div className="space-y-3 bg-secondary-background p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-heading">
                {activePin.tableNumber} — {activePin.title}
              </span>
              <Badge variant="default" className="bg-background text-xs">
                {activePin.zone}
              </Badge>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-foreground/80">
              <span className="inline-flex items-center gap-1">
                <Users className="size-3.5" strokeWidth={1.75} />
                ظرفیت {activePin.capacity} نفر
              </span>
              <span>{activePin.isSmoking ? "فضای آزاد / سیگار مجاز" : "غیرسیگاری"}</span>
            </div>
          </div>

          <div className="rounded-base border-2 border-border bg-main/25 px-2.5 py-1 text-xs font-heading tabular-nums">
            رزرو: {activePin.feeToman}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-border pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-heading text-foreground/75">اسلات ۹۰ دقیقه‌ای:</span>
            {activePin.slots.map((slot) => (
              <button
                key={slot}
                type="button"
                onClick={() => setSelectedSlot(slot)}
                className={cn(
                  "cursor-pointer rounded-base border-2 border-border px-2 py-0.5 text-xs font-heading tabular-nums transition-colors",
                  selectedSlot === slot
                    ? "bg-main text-main-foreground"
                    : "bg-background text-foreground hover:bg-main/25"
                )}
              >
                {slot}
              </button>
            ))}
          </div>

          <Link href="/venues" className={cn(buttonVariants({ variant: "default", size: "xs" }))}>
            انتخاب کافه واقعی
            <ArrowLeft className="size-3.5" strokeWidth={2} />
          </Link>
        </div>
      </div>
    </div>
  );
}

const CUSTOMER_STEPS = [
  {
    step: "۰۱",
    title: "کافه را پیدا کن و وارد تور ۳۶۰ شو",
    description:
      "بین کافه‌ها و رستوران‌های تاییدشده جستجو کن و قبل از هر تصمیمی، بخش‌های مختلف سالن و تراس را در نمای ۳۶۰ درجه ببین.",
    icon: Eye,
    bgClass: "bg-main/25",
  },
  {
    step: "۰۲",
    title: "پین میز دلخواهت را انتخاب کن",
    description:
      "روی پین هر میز کلیک کن تا ظرفیت، وضعیت سیگار، نظرات مهمان‌های قبلی و هزینه رزرو میز را ببینی.",
    icon: MapPin,
    bgClass: "bg-chart-4/45",
  },
  {
    step: "۰۳",
    title: "اسلات ۹۰ دقیقه‌ای و تزئینات را بچین",
    description:
      "تاریخ شمسی (حداقل ۲۴ ساعت قبل) و بازه ۹۰ دقیقه‌ای خالی را بردار و در صورت نیاز افزودنی‌های طراحی مثل گل یا شمع اضافه کن.",
    icon: CalendarClock,
    bgClass: "bg-chart-2/30",
  },
  {
    step: "۰۴",
    title: "پرداخت با قفل ۱۰ دقیقه‌ای و رسید شفاف",
    description:
      "میز ۱۰ دقیقه برای تو قفل می‌ماند؛ هزینه میز را با درگاه یا کیف پول بپرداز و رسید تفکیک‌شده (آنلاین + حضوری) بگیر.",
    icon: CreditCard,
    bgClass: "bg-chart-5/30",
  },
];

const OWNER_STEPS = [
  {
    step: "۰۱",
    title: "ثبت مجموعه و تنظیم ساعات کاری",
    description:
      "مشخصات کافه یا رستوران، شهر، آدرس و برنامه کاری هفتگی (حتی تا پاسی از شب) را در پنل مالک ثبت کن.",
    icon: Store,
    bgClass: "bg-chart-4/45",
  },
  {
    step: "۰۲",
    title: "آپلود تصویر ۳۶۰ درجه و چیدمان پین‌ها",
    description:
      "عکس پانورامای ۳۶۰ درجه هر فضا را بارگذاری کن و پین میزها را دقیقاً سر جای واقعی‌شان با ظرفیت و تعرفه بچین.",
    icon: Compass,
    bgClass: "bg-main/25",
  },
  {
    step: "۰۳",
    title: "تعریف افزودنی‌های طراحی و مدیریت اسلات",
    description:
      "خدمات طراحی میز (گل‌آرایی، کیک، شمع...) را برای پرداخت حضوری تعریف کن و هر زمان لازم بود اسلات خاصی را مسدود کن.",
    icon: Sparkles,
    bgClass: "bg-chart-5/30",
  },
  {
    step: "۰۴",
    title: "تایید مجموعه، اشتراک فعال و دریافت رزرو",
    description:
      "پس از تایید و فعال‌سازی اشتراک، مجموعه در صفحه عمومی نمایش داده می‌شود و رزروها با اعلان آنی به دستت می‌رسد.",
    icon: CheckCircle2,
    bgClass: "bg-chart-2/30",
  },
];

export function HowItWorksTabs() {
  return (
    <Tabs defaultValue="customer" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Badge variant="default" className="bg-chart-4 font-heading">
            <Flame className="size-3.5" strokeWidth={2} />
            مسیر ساده و شفاف
          </Badge>
          <h2 className="text-2xl font-heading sm:text-3xl">میزبان چطور کار می‌کند؟</h2>
        </div>

        <TabsList className="bg-secondary-background shadow-shadow">
          <TabsTrigger value="customer">برای مهمان‌ها</TabsTrigger>
          <TabsTrigger value="owner">برای کافه‌داران</TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="customer">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CUSTOMER_STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.step} className="justify-between bg-secondary-background">
                <CardHeader className="gap-3">
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "inline-flex size-10 items-center justify-center rounded-base border-2 border-border shadow-shadow",
                        item.bgClass
                      )}
                    >
                      <Icon className="size-5" strokeWidth={2} />
                    </span>
                    <span className="rounded-base border-2 border-border bg-background px-2.5 py-0.5 text-sm font-heading tabular-nums">
                      {item.step}
                    </span>
                  </div>
                  <CardTitle className="text-base sm:text-lg">{item.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-[1.7] text-foreground/80">{item.description}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </TabsContent>

      <TabsContent value="owner">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {OWNER_STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.step} className="justify-between bg-secondary-background">
                <CardHeader className="gap-3">
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "inline-flex size-10 items-center justify-center rounded-base border-2 border-border shadow-shadow",
                        item.bgClass
                      )}
                    >
                      <Icon className="size-5" strokeWidth={2} />
                    </span>
                    <span className="rounded-base border-2 border-border bg-background px-2.5 py-0.5 text-sm font-heading tabular-nums">
                      {item.step}
                    </span>
                  </div>
                  <CardTitle className="text-base sm:text-lg">{item.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-[1.7] text-foreground/80">{item.description}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-base border-2 border-border bg-main/20 p-4">
          <p className="text-sm font-heading">آماده معرفی فضای کافه‌تان با تور ۳۶۰ درجه هستید؟</p>
          <Link
            href="/owner/venues/new"
            className={buttonVariants({ variant: "default", size: "sm" })}
          >
            شروع ثبت مجموعه
            <ArrowLeft className="size-4" strokeWidth={2} />
          </Link>
        </div>
      </TabsContent>
    </Tabs>
  );
}

const FAQ_ITEMS = [
  {
    value: "faq-1",
    question: "چرا در میزبان می‌توانم دقیقاً خود میز را انتخاب کنم؟",
    answer:
      "در هر کافه یا رستوران تاییدشده، فضاها به‌صورت تصویر ۳۶۰ درجه ثبت شده‌اند و روی هر میز یک پین اختصاصی قرار دارد. با کلیک روی هر پین، دید محیطی، ظرفیت، وضعیت سیگار و مبلغ رزرو همان میز را می‌بینید و دقیقاً همان میز برایتان ثبت می‌شود.",
  },
  {
    value: "faq-2",
    question: "مدت هر نوبت رزرو چقدر است و از کی می‌توانم رزرو کنم؟",
    answer:
      "هر اسلات رزرو دقیقاً ۹۰ دقیقه است و پس از آن ۳۰ دقیقه برای نظافت و آماده‌سازی میز پیش از مهمان بعدی در نظر گرفته می‌شود. برای هماهنگی دقیق‌تر با کافه، رزرو اسلات‌هایی امکان‌پذیر است که حداقل ۲۴ ساعت تا زمان شروع آن‌ها باقی مانده باشد.",
  },
  {
    value: "faq-3",
    question: "هزینه رزرو میز و افزودنی‌های طراحی (مثل گل و شمع) چطور پرداخت می‌شود؟",
    answer:
      "در پرداخت آنلاین (از درگاه بانکی یا کیف پول میزبان) فقط هزینه رزرو میز دریافت می‌شود. اگر افزودنی طراحی میز انتخاب کرده باشید، مبلغ آن به‌صورت جداگانه در رسید شما به عنوان «قابل پرداخت در محل» درج می‌شود تا مستقیماً در کافه تسویه کنید.",
  },
  {
    value: "faq-4",
    question: "اگر برنامه تغییر کرد و رزرو را لغو کنم چه می‌شود؟",
    answer:
      "تا ۳۶ ساعت پیش از شروع زمان رزرو می‌توانید از صفحه «رزروهای من» نوبت خود را لغو کنید. ۱۰۰٪ هزینه رزرو میز بلافاصله به کیف پول میزبان شما برمی‌گردد تا در رزروهای بعدی از آن استفاده کنید (موجودی کیف پول صرفاً برای رزرو در سامانه قابل استفاده است).",
  },
  {
    value: "faq-5",
    question: "چطور کافه یا رستوران خودم را در میزبان ثبت کنم؟",
    answer:
      "با شماره موبایل وارد شوید و از بخش ثبت مجموعه، اطلاعات کافه، ساعات کاری و تصاویر ۳۶۰ درجه فضاها را بارگذاری کنید و پین میزها را بچینید. پس از بررسی و تایید مدیر پلتفرم و فعال بودن اشتراک، صفحه کافه شما برای رزرو آنلاین در دسترس مهمان‌ها قرار می‌گیرد.",
  },
];

export function LandingFaqSection() {
  return (
    <section className="space-y-5">
      <div className="space-y-1">
        <Badge variant="neutral" className="bg-secondary-background font-heading">
          پرسش‌های پرتکرار
        </Badge>
        <h2 className="text-2xl font-heading sm:text-3xl">سوالی دارید؟</h2>
      </div>

      <Accordion className="space-y-3">
        {FAQ_ITEMS.map((item) => (
          <AccordionItem key={item.value} value={item.value}>
            <AccordionTrigger>{item.question}</AccordionTrigger>
            <AccordionContent>{item.answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
