"use client";

import React, { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  formatJalaliFromIsoDate,
  formatPersianDigits,
  getJalaliMonthLength,
  getJalaliMonthStartWeekday,
  getJalaliPartsFromIsoDate,
  getTehranDateIso,
  JALALI_MONTH_NAMES,
  JALALI_WEEKDAY_SHORT,
  jalaliToIsoDate,
} from "@/lib/jalali";
import { cn } from "@/lib/utils";

export interface JalaliDatePickerProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  className?: string;
}

export function JalaliDatePicker({
  id,
  ariaLabel,
  value,
  onChange,
  placeholder = "انتخاب تاریخ جلالی",
  className,
}: JalaliDatePickerProps) {
  const todayIso = useMemo(() => getTehranDateIso(0), []);
  const todayJalali = useMemo(() => getJalaliPartsFromIsoDate(todayIso), [todayIso]);

  const selectedParts = useMemo(() => {
    if (!value) return null;
    try {
      return getJalaliPartsFromIsoDate(value);
    } catch {
      return null;
    }
  }, [value]);

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => selectedParts?.jy ?? todayJalali.jy);
  const [viewMonth, setViewMonth] = useState(() => selectedParts?.jm ?? todayJalali.jm);

  const monthLength = getJalaliMonthLength(viewYear, viewMonth);
  const startWeekday = getJalaliMonthStartWeekday(viewYear, viewMonth);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      const anchor = selectedParts ?? todayJalali;
      setViewYear(anchor.jy);
      setViewMonth(anchor.jm);
    }
  }

  function goToPrevMonth() {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function goToNextMonth() {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleSelectDay(day: number) {
    const iso = jalaliToIsoDate(viewYear, viewMonth, day);
    onChange(iso);
    setOpen(false);
  }

  const displayLabel = value ? formatJalaliFromIsoDate(value) : placeholder;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        id={id}
        type="button"
        aria-label={ariaLabel}
        className={cn(
          "flex h-10 min-w-[172px] items-center justify-between gap-2 rounded-base border-2 border-border bg-secondary-background px-3 py-2 text-sm font-base text-foreground shadow-shadow transition-[border-color,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2",
          !value && "text-foreground/60",
          className
        )}
      >
        <span className="tabular-nums">{displayLabel}</span>
        <CalendarDays className="size-4 shrink-0 text-foreground" strokeWidth={1.5} />
      </PopoverTrigger>

      <PopoverContent align="start" className="w-72 bg-secondary-background p-3 shadow-shadow">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 border-b-2 border-border pb-2">
            <Button
              type="button"
              variant="neutral"
              size="icon-xs"
              aria-label="ماه قبل"
              onClick={goToPrevMonth}
            >
              <ChevronRight className="size-4" strokeWidth={1.5} />
            </Button>

            <div className="text-sm font-heading tabular-nums">
              {JALALI_MONTH_NAMES[viewMonth - 1]} {formatPersianDigits(viewYear)}
            </div>

            <Button
              type="button"
              variant="neutral"
              size="icon-xs"
              aria-label="ماه بعد"
              onClick={goToNextMonth}
            >
              <ChevronLeft className="size-4" strokeWidth={1.5} />
            </Button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[13px] font-heading text-foreground/75">
            {JALALI_WEEKDAY_SHORT.map((dayName) => (
              <div key={dayName} className="py-1">
                {dayName}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: startWeekday }, (_, idx) => (
              <div key={`empty-${idx}`} />
            ))}
            {Array.from({ length: monthLength }, (_, idx) => {
              const day = idx + 1;
              const isSelected =
                selectedParts?.jy === viewYear &&
                selectedParts?.jm === viewMonth &&
                selectedParts?.jd === day;
              const isToday =
                todayJalali.jy === viewYear &&
                todayJalali.jm === viewMonth &&
                todayJalali.jd === day;

              return (
                <button
                  key={day}
                  type="button"
                  aria-label={`${formatPersianDigits(day)} ${JALALI_MONTH_NAMES[viewMonth - 1]} ${formatPersianDigits(viewYear)}`}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectDay(day)}
                  className={cn(
                    "flex h-8 w-full items-center justify-center rounded-base border-2 text-[13px] font-heading tabular-nums transition-[background-color,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]",
                    isSelected
                      ? "border-border bg-main text-main-foreground shadow-[2px_2px_0px_0px_var(--border)]"
                      : isToday
                        ? "border-border bg-background text-foreground"
                        : "border-transparent bg-transparent text-foreground hover:border-border hover:bg-background"
                  )}
                >
                  {formatPersianDigits(day)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 border-t-2 border-border pt-2">
            <Button
              type="button"
              variant="neutral"
              size="xs"
              onClick={() => {
                onChange(todayIso);
                setOpen(false);
              }}
            >
              امروز
            </Button>
            {value ? (
              <Button
                type="button"
                variant="neutral"
                size="xs"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className="gap-1 bg-red-100 text-red-950"
              >
                <X className="size-3.5" strokeWidth={1.5} />
                پاک کردن
              </Button>
            ) : null}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
