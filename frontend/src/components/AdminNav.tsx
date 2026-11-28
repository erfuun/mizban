"use client";

import Link from "next/link";
import React from "react";
import { BarChart3, CreditCard, LayoutDashboard, MessageSquare, Store } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface AdminNavProps {
  current: "overview" | "venues" | "reviews" | "subscriptions" | "financial";
  pendingVenuesCount?: number;
}

export function AdminNav({ current, pendingVenuesCount }: AdminNavProps) {
  const items: Array<{
    key: AdminNavProps["current"];
    href: string;
    label: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    badge?: number;
  }> = [
    { key: "overview", href: "/admin", label: "نمای کلی", icon: LayoutDashboard },
    {
      key: "venues",
      href: "/admin/venues",
      label: "مدیریت کافه‌ها",
      icon: Store,
      badge: pendingVenuesCount,
    },
    { key: "reviews", href: "/admin/reviews", label: "مدیریت نظرها", icon: MessageSquare },
    { key: "subscriptions", href: "/admin/subscriptions", label: "اشتراک‌ها", icon: CreditCard },
    { key: "financial", href: "/admin/financial-report", label: "گزارش مالی", icon: BarChart3 },
  ];

  return (
    <nav
      aria-label="ناوبری پنل مدیریت"
      className="flex flex-wrap items-center gap-2 rounded-base border-2 border-border bg-secondary-background p-2 shadow-shadow"
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.key === current;
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "inline-flex items-center gap-2 rounded-base border-2 px-3 py-1.5 text-sm font-heading transition",
              active
                ? "border-border bg-main text-main-foreground shadow-shadow"
                : "border-transparent text-foreground hover:border-border hover:bg-background"
            )}
          >
            <Icon className="size-4" strokeWidth={1.5} />
            <span>{item.label}</span>
            {typeof item.badge === "number" && item.badge > 0 ? (
              <Badge variant="default" className="bg-amber-300 px-1.5 py-0 text-[11px] text-black">
                {item.badge}
              </Badge>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
