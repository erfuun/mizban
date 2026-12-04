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
        "group relative flex w-full overflow-x-hidden border-y-2 border-border bg-foreground font-heading text-secondary-background",
        className
      )}
    >
      <div className="flex shrink-0 animate-marquee items-center whitespace-nowrap py-3.5 group-hover:[animation-play-state:paused]">
        {items.map((item, idx) => (
          <span
            key={`a-${idx}-${item}`}
            className="inline-flex items-center gap-4 px-5 text-sm tracking-normal sm:text-[15px]"
          >
            <bdi dir="rtl">{item}</bdi>
            <span aria-hidden="true" className="inline-block size-2 rotate-45 bg-main" />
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
            className="inline-flex items-center gap-4 px-5 text-sm tracking-normal sm:text-[15px]"
          >
            <bdi dir="rtl">{item}</bdi>
            <span className="inline-block size-2 rotate-45 bg-accent" />
          </span>
        ))}
      </div>
    </div>
  );
}
