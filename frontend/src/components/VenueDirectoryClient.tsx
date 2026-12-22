"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";
import { ArrowLeft, MapPin, Search, Star, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { VenuePublicItemOut } from "@/lib/api";
import { formatPersianDigits } from "@/lib/jalali";
import { getVenueTypeLabel } from "@/lib/owner";

export interface VenueDirectoryClientProps {
  venues: VenuePublicItemOut[];
}

export function VenueDirectoryClient({ venues }: VenueDirectoryClientProps) {
  const [query, setQuery] = useState("");
  const [cityFilter, setCityFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");

  const cities = useMemo(() => {
    const unique = new Set(venues.map((v) => v.city.trim()).filter(Boolean));
    return Array.from(unique);
  }, [venues]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return venues.filter((v) => {
      if (cityFilter !== "all" && v.city.trim() !== cityFilter) return false;
      if (typeFilter !== "all" && v.venue_type !== typeFilter) return false;
      if (q) {
        const haystack = `${v.name} ${v.city} ${v.address} ${v.description}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [venues, query, cityFilter, typeFilter]);

  const hasActiveFilter = query.trim() !== "" || cityFilter !== "all" || typeFilter !== "all";

  return (
    <div className="space-y-5">
      <Card className="bg-secondary-background">
        <CardContent className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <div className="space-y-1.5 sm:col-span-2">
            <label htmlFor="venue-search-input" className="block text-[13px] font-heading">
              جستجوی کافه یا رستوران
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-foreground/60"
                strokeWidth={1.5}
              />
              <Input
                id="venue-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="نام کافه، محله یا آدرس"
                className="ps-9"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="venue-city-filter" className="block text-[13px] font-heading">
              شهر
            </label>
            <Select value={cityFilter} onValueChange={(v) => setCityFilter(v ?? "all")}>
              <SelectTrigger id="venue-city-filter" aria-label="فیلتر شهر" className="w-full">
                <SelectValue>{cityFilter === "all" ? "همه شهرها" : cityFilter}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه شهرها</SelectItem>
                {cities.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="venue-type-filter" className="block text-[13px] font-heading">
              نوع مجموعه
            </label>
            <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v ?? "all")}>
              <SelectTrigger id="venue-type-filter" aria-label="فیلتر نوع" className="w-full">
                <SelectValue>
                  {typeFilter === "all" ? "همه" : getVenueTypeLabel(typeFilter)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">همه</SelectItem>
                <SelectItem value="CAFE">کافه</SelectItem>
                <SelectItem value="RESTAURANT">رستوران</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <span className="font-heading tabular-nums text-foreground/80">
          {filtered.length} مجموعه قابل رزرو
        </span>
        {hasActiveFilter ? (
          <Button
            type="button"
            variant="neutral"
            size="xs"
            onClick={() => {
              setQuery("");
              setCityFilter("all");
              setTypeFilter("all");
            }}
          >
            <X className="size-3.5" strokeWidth={1.5} />
            پاک کردن فیلترها
          </Button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <Card className="space-y-3 bg-secondary-background p-8 text-center">
          <p className="text-sm font-heading text-foreground/80">
            مجموعه‌ای با این مشخصات پیدا نشد
          </p>
          {hasActiveFilter ? (
            <div>
              <Button
                type="button"
                variant="neutral"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setCityFilter("all");
                  setTypeFilter("all");
                }}
              >
                نمایش همه مجموعه‌ها
              </Button>
            </div>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((venue) => (
            <Link key={venue.id} href={`/venues/${venue.slug}`} className="group block">
              <Card className="h-full justify-between bg-secondary-background transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:translate-x-boxShadowX hover:translate-y-boxShadowY hover:shadow-none">
                <CardHeader className="gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-lg">
                      <bdi>{venue.name}</bdi>
                    </CardTitle>
                    <Badge variant="default">{getVenueTypeLabel(venue.venue_type)}</Badge>
                  </div>
                  <p className="flex items-center gap-1.5 text-[13px] font-base text-foreground/75">
                    <MapPin className="size-4 shrink-0" strokeWidth={1.5} />
                    <span>
                      {venue.city}، {venue.address}
                    </span>
                  </p>
                  {typeof venue.review_count === "number" &&
                  venue.review_count > 0 &&
                  typeof venue.average_rating === "number" ? (
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant="default"
                        className="bg-amber-300 font-heading text-foreground tabular-nums"
                      >
                        <Star className="size-3.5 fill-current" strokeWidth={1.5} />
                        <span>{formatPersianDigits(venue.average_rating.toFixed(1))}</span>
                      </Badge>
                      <span className="text-xs text-foreground/70 tabular-nums">
                        ({formatPersianDigits(venue.review_count)} نظر)
                      </span>
                    </div>
                  ) : null}
                </CardHeader>
                {venue.description ? (
                  <CardContent>
                    <p className="line-clamp-2 text-sm text-foreground/85">{venue.description}</p>
                  </CardContent>
                ) : null}
                <CardFooter className="justify-between border-t-2 border-border pt-4 text-[13px] font-heading">
                  <span>مشاهده فضای ۳۶۰ درجه و رزرو</span>
                  <ArrowLeft
                    className="size-4 transition-transform duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-x-1"
                    strokeWidth={1.5}
                  />
                </CardFooter>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
