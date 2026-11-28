"use client";

import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { Check, ChevronDown, X } from "lucide-react";
import React, { useMemo } from "react";

import { IRAN_CITIES, matchesIranCity, type IranCity } from "@/lib/iran-cities";
import { cn } from "@/lib/utils";

export interface CityComboboxProps {
  id?: string;
  value: string;
  onChange: (city: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function CityCombobox({
  id,
  value,
  onChange,
  placeholder = "انتخاب یا جستجوی شهر",
  required = false,
  disabled = false,
  ariaLabel,
  className,
}: CityComboboxProps) {
  const items = useMemo<readonly IranCity[]>(() => {
    const trimmed = value.trim();
    if (!trimmed || IRAN_CITIES.some((c) => c.name === trimmed)) {
      return IRAN_CITIES;
    }
    return [{ name: trimmed, province: "" }, ...IRAN_CITIES];
  }, [value]);

  const selectedCity = useMemo<IranCity | null>(() => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    return items.find((c) => c.name === trimmed) ?? { name: trimmed, province: "" };
  }, [items, value]);

  return (
    <ComboboxPrimitive.Root
      items={items}
      value={selectedCity}
      onValueChange={(nextValue) => {
        onChange(nextValue ? nextValue.name : "");
      }}
      onInputValueChange={(nextInputValue, details) => {
        if (details.reason === "input-clear" || nextInputValue === "") {
          onChange("");
        }
      }}
      itemToStringLabel={(item) => item.name}
      itemToStringValue={(item) => item.name}
      isItemEqualToValue={(item, val) => item.name === val.name}
      filter={(item, query) => matchesIranCity(item, query)}
      autoHighlight
      openOnInputClick
      disabled={disabled}
      required={required}
    >
      <div className={cn("relative flex items-center", className)}>
        <ComboboxPrimitive.Input
          id={id}
          aria-label={ariaLabel}
          placeholder={placeholder}
          required={required}
          className={cn(
            "flex h-10 w-full rounded-base border-2 border-border bg-secondary-background selection:bg-main selection:text-main-foreground ps-3 py-2 text-sm font-base text-foreground placeholder:text-foreground/55 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
            selectedCity ? "pe-14" : "pe-9"
          )}
        />
        {selectedCity ? (
          <ComboboxPrimitive.Clear
            type="button"
            aria-label="پاک کردن شهر"
            className="absolute end-8 flex size-6 items-center justify-center rounded-base text-foreground/60 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-black"
          >
            <X className="size-3.5" strokeWidth={1.75} />
          </ComboboxPrimitive.Clear>
        ) : null}
        <ComboboxPrimitive.Trigger
          type="button"
          aria-label="فهرست شهرها"
          className="absolute end-2 flex size-6 items-center justify-center rounded-base text-foreground/70 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-black"
        >
          <ChevronDown className="size-4" strokeWidth={1.75} />
        </ComboboxPrimitive.Trigger>
      </div>

      <ComboboxPrimitive.Portal>
        <ComboboxPrimitive.Positioner
          side="bottom"
          sideOffset={4}
          align="start"
          className="isolate z-50"
        >
          <ComboboxPrimitive.Popup className="z-50 max-h-64 w-(--anchor-width) min-w-56 overflow-y-auto rounded-base border-2 border-border bg-secondary-background text-foreground shadow-shadow outline-none">
            <ComboboxPrimitive.Empty className="px-3 py-3 text-center text-sm text-foreground/65 empty:hidden">
              شهری با این نام پیدا نشد.
            </ComboboxPrimitive.Empty>
            <ComboboxPrimitive.List className="p-1">
              {(item: IranCity) => (
                <ComboboxPrimitive.Item
                  key={item.name}
                  value={item}
                  aria-label={item.name}
                  className="relative flex w-full cursor-default select-none items-center justify-between gap-2 rounded-base border-2 border-transparent py-1.5 pe-8 ps-2 text-sm font-base outline-none hover:border-border hover:bg-main hover:text-main-foreground data-highlighted:border-border data-highlighted:bg-main data-highlighted:text-main-foreground"
                >
                  <span className="truncate">{item.name}</span>
                  {item.province ? (
                    <span aria-hidden="true" className="shrink-0 text-xs text-foreground/60">
                      {item.province}
                    </span>
                  ) : null}
                  <ComboboxPrimitive.ItemIndicator
                    render={
                      <span className="pointer-events-none absolute end-2 flex size-3.5 items-center justify-center" />
                    }
                  >
                    <Check className="size-4" />
                  </ComboboxPrimitive.ItemIndicator>
                </ComboboxPrimitive.Item>
              )}
            </ComboboxPrimitive.List>
          </ComboboxPrimitive.Popup>
        </ComboboxPrimitive.Positioner>
      </ComboboxPrimitive.Portal>
    </ComboboxPrimitive.Root>
  );
}
