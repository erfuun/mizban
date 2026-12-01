"use client";

import dynamic from "next/dynamic";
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
import type { PublicTablePinOut } from "@/lib/api";
import { formatPersianDigits } from "@/lib/jalali";
import { cn } from "@/lib/utils";

const PanoramaViewer = dynamic(() => import("@/components/PanoramaViewer"), {
  ssr: false,
});

interface DemoScene {
  id: string;
  label: string;
  imageUrl: string;
}

interface DemoPin {
  id: string;
  numericId: number;
  sceneId: string;
  tableNumber: string;
  title: string;
  zone: string;
  capacity: number;
  isSmoking: boolean;
  feeToman: string;
  feeAmount: number;
  slots: string[];
  pitch: number;
  yaw: number;
  top: string;
  left: string;
  accentClass: string;
}

const DEFAULT_SCENE: DemoScene = {
  id: "cafe",
  label: "سالن کافه",
  imageUrl: "/images/previews/cafe-360.webp",
};

const DEMO_SCENES: DemoScene[] = [
  DEFAULT_SCENE,
  {
    id: "terrace",
    label: "تراس روباز",
    imageUrl: "/images/previews/terrace-360.webp",
  },
  {
    id: "restaurant",
    label: "سالن عصرانه",
    imageUrl: "/images/previews/restaurant-360.webp",
  },
];

const DEFAULT_PIN: DemoPin = {
  id: "pin-window",
  numericId: 102,
  sceneId: "cafe",
  tableNumber: "میز ۲",
  title: "کنار پنجره آفتاب‌گیر",
  zone: "سالن اصلی",
  capacity: 2,
  isSmoking: false,
  feeToman: "۲۵,۰۰۰ تومان",
  feeAmount: 25_000,
  slots: ["۱۷:۰۰", "۱۹:۰۰", "۲۱:۰۰"],
  pitch: -22,
  yaw: -90,
  top: "62%",
  left: "25%",
  accentClass: "bg-main text-main-foreground",
};

const DEMO_PINS: DemoPin[] = [
  DEFAULT_PIN,
  {
    id: "pin-terrace",
    numericId: 105,
    sceneId: "terrace",
    tableNumber: "میز ۵",
    title: "تراس روباز و سرسبز",
    zone: "تراس",
    capacity: 4,
    isSmoking: true,
    feeToman: "۳۵,۰۰۰ تومان",
    feeAmount: 35_000,
    slots: ["۱۸:۰۰", "۲۰:۰۰", "۲۲:۰۰"],
    pitch: -23,
    yaw: 0,
    top: "63%",
    left: "50%",
    accentClass: "bg-chart-4 text-foreground",
  },
  {
    id: "pin-cozy",
    numericId: 108,
    sceneId: "restaurant",
    tableNumber: "میز ۸",
    title: "گوشه دنج مطالعه و کار",
    zone: "بخش آرام",
    capacity: 2,
    isSmoking: false,
    feeToman: "۲۰,۰۰۰ تومان",
    feeAmount: 20_000,
    slots: ["۱۶:۰۰", "۱۸:۰۰", "۲۰:۰۰"],
    pitch: -23,
    yaw: -112,
    top: "63%",
    left: "19%",
    accentClass: "bg-chart-2 text-foreground",
  },
];

function toPublicPin(pin: DemoPin): PublicTablePinOut {
  return {
    id: pin.numericId,
    table_number: pin.tableNumber,
    capacity: pin.capacity,
    pitch: pin.pitch,
    yaw: pin.yaw,
    description: pin.title,
    reservation_fee_toman: pin.feeAmount,
    is_smoking: pin.isSmoking,
  };
}

export function HeroInteractivePreview() {
  const [activePinId, setActivePinId] = useState<string>(DEFAULT_PIN.id);
  const [selectedSlot, setSelectedSlot] = useState<string>(DEFAULT_PIN.slots[1] ?? "۱۹:۰۰");

  const activePin = DEMO_PINS.find((pin) => pin.id === activePinId) ?? DEFAULT_PIN;
  const activeScene =
    DEMO_SCENES.find((scene) => scene.id === activePin.sceneId) ?? DEFAULT_SCENE;
  const scenePins = DEMO_PINS.filter((pin) => pin.sceneId === activeScene.id).map(toPublicPin);

  function handleSelectPin(pin: DemoPin) {
    setActivePinId(pin.id);
    setSelectedSlot(pin.slots[0] ?? "۱۸:۰۰");
  }

  function handleSelectScene(sceneId: string) {
    const firstPinForScene = DEMO_PINS.find((pin) => pin.sceneId === sceneId);
    if (firstPinForScene) {
      handleSelectPin(firstPinForScene);
    }
  }

  const staticFallback = (
    <div className="relative h-64 overflow-hidden bg-black sm:h-72">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={activeScene.imageUrl}
        alt={`پیش‌نمایش ۳۶۰ درجه ${activeScene.label}`}
        className="h-full w-full object-cover"
      />
      <div
        aria-hidden="true"
        style={{ top: activePin.top, left: activePin.left }}
        className={cn(
          "pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-base border-2 border-border px-2.5 py-1 text-xs font-heading shadow-shadow",
          activePin.accentClass
        )}
      >
        <span className="inline-flex items-center gap-1">
          <MapPin className="size-3.5 shrink-0" strokeWidth={2.2} />
          {activePin.tableNumber}
        </span>
      </div>
    </div>
  );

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

      {/* Scene selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-border bg-background px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="انتخاب فضا">
          {DEMO_SCENES.map((scene) => {
            const isCurrentScene = scene.id === activeScene.id;
            return (
              <button
                key={scene.id}
                type="button"
                onClick={() => handleSelectScene(scene.id)}
                aria-pressed={isCurrentScene}
                className={cn(
                  "cursor-pointer rounded-base border-2 border-border px-2.5 py-0.5 text-xs font-heading transition-colors",
                  isCurrentScene
                    ? "bg-main text-main-foreground"
                    : "bg-secondary-background text-foreground hover:bg-main/20"
                )}
              >
                {scene.label}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-heading text-foreground/75">
          بکشید و بچرخانید (۴K)
        </span>
      </div>

      {/* Interactive 360 panorama canvas */}
      <div className="relative border-b-2 border-border">
        <PanoramaViewer
          imageUrl={activeScene.imageUrl}
          pins={scenePins}
          selectedPinId={activePin.numericId}
          onSelectPin={(selected) => {
            if (!selected) return;
            const match = DEMO_PINS.find((p) => p.numericId === selected.id);
            if (match) handleSelectPin(match);
          }}
          className="h-64 rounded-none border-0 shadow-none sm:h-72"
          fallback={staticFallback}
        />

        {/* Quick-jump pin selector overlay */}
        <div className="flex flex-wrap items-center gap-2 border-t-2 border-border bg-background/95 px-3.5 py-2">
          <span className="text-[11px] font-heading text-foreground/75">پین‌های نمونه:</span>
          {DEMO_PINS.map((pin) => {
            const isActive = pin.id === activePin.id;
            return (
              <button
                key={pin.id}
                type="button"
                onClick={() => handleSelectPin(pin)}
                aria-pressed={isActive}
                className={cn(
                  "cursor-pointer rounded-base border-2 border-border px-2.5 py-0.5 text-xs font-heading transition-[transform,box-shadow] duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-black",
                  isActive
                    ? cn(pin.accentClass, "shadow-shadow")
                    : "bg-secondary-background text-foreground hover:bg-main/20"
                )}
              >
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3 shrink-0" strokeWidth={2.2} />
                  {pin.tableNumber}
                </span>
              </button>
            );
          })}
        </div>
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
                ظرفیت {formatPersianDigits(activePin.capacity)} نفر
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
