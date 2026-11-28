"use client";

import Link from "next/link";
import { LogOut, User } from "lucide-react";

import { NotificationsBell } from "@/components/NotificationsBell";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const navLinkClass =
  "rounded-base border-2 border-transparent px-3 py-1.5 text-sm font-heading text-foreground transition hover:border-border hover:bg-background";

export function Header() {
  const { user, loading, logout } = useAuth();

  return (
    <header className="sticky top-0 z-40 border-b-2 border-border bg-secondary-background">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3.5">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-main px-3.5 py-1.5 text-lg font-heading text-main-foreground shadow-shadow transition hover:translate-x-boxShadowX hover:translate-y-boxShadowY hover:shadow-none"
        >
          میزبان
        </Link>

        <nav className="flex flex-wrap items-center gap-2 sm:gap-3">
          <Link href="/" className={navLinkClass}>
            کافه‌ها
          </Link>

          {!loading && user ? (
            <Link href="/my-bookings" className={navLinkClass}>
              رزروهای من
            </Link>
          ) : null}

          {!loading && user?.role === "VENUE_OWNER" ? (
            <Link href="/owner" className={navLinkClass}>
              پنل کافه‌دار
            </Link>
          ) : null}

          {!loading && user?.role === "ADMIN" ? (
            <>
              <Link href="/admin/venues" className={navLinkClass}>
                مدیریت کافه‌ها
              </Link>
              <Link href="/admin/reviews" className={navLinkClass}>
                مدیریت نظرها
              </Link>
              <Link href="/admin/financial-report" className={navLinkClass}>
                گزارش مالی
              </Link>
            </>
          ) : null}

          {!loading && user?.role === "VENUE_OWNER" ? <NotificationsBell /> : null}

          {loading ? (
            <span className="px-2 text-sm font-heading text-foreground/60">...</span>
          ) : user ? (
            <div className="flex items-center gap-2">
              <Badge variant="default" className="gap-1.5 py-1 text-xs font-heading" dir="ltr">
                <User className="size-3.5" />
                {user.phone}
              </Badge>
              <Button
                type="button"
                variant="neutral"
                size="sm"
                onClick={() => void logout()}
                className="gap-1.5"
              >
                <LogOut className="size-3.5" />
                خروج
              </Button>
            </div>
          ) : (
            <Link href="/login" className={cn(buttonVariants({ variant: "default", size: "sm" }))}>
              ورود
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
