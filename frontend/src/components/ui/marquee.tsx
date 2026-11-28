import * as React from "react";

import { cn } from "@/lib/utils";

export interface MarqueeProps {
  items: string[];
  className?: string;
}

export function Marquee({ items, className }: MarqueeProps) {
  return (
    <div
      dir="ltr"
      className={cn(
        "group relative flex w-full overflow-x-hidden rounded-base border-2 border-border bg-secondary-background font-heading text-foreground shadow-shadow",
        className
      )}
    >
      <div className="flex shrink-0 animate-marquee items-center whitespace-nowrap py-3.5 group-hover:[animation-play-state:paused]">
        {items.map((item, idx) => (
          <span
            key={`a-${idx}-${item}`}
            className="inline-flex items-center gap-3 px-4 text-sm sm:text-base"
          >
            <bdi dir="rtl">{item}</bdi>
            <span
              aria-hidden="true"
              className="inline-block size-2.5 rotate-45 border-2 border-border bg-main"
            />
          </span>
        ))}
      </div>

      <div
        aria-hidden="true"
        className="flex shrink-0 animate-marquee items-center whitespace-nowrap py-3.5 group-hover:[animation-play-state:paused]"
      >
        {items.map((item, idx) => (
          <span
            key={`b-${idx}-${item}`}
            className="inline-flex items-center gap-3 px-4 text-sm sm:text-base"
          >
            <bdi dir="rtl">{item}</bdi>
            <span className="inline-block size-2.5 rotate-45 border-2 border-border bg-chart-4" />
          </span>
        ))}
      </div>
    </div>
  );
}
