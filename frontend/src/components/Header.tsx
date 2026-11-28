"use client";

import Image from "next/image";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { LogOut, Menu, User, X } from "lucide-react";

import { NotificationsBell } from "@/components/NotificationsBell";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

function getNavLinkClass(active: boolean) {
  return cn(
    "rounded-base border-2 px-3 py-1.5 text-sm font-heading transition whitespace-nowrap",
    active
      ? "border-border bg-main text-main-foreground shadow-shadow"
      : "border-transparent text-foreground hover:border-border hover:bg-background"
  );
}

export function Header() {
  const { user, loading, logout } = useAuth();
  const [pathname, setPathname] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => setPathname(window.location.pathname);
    sync();
    const onDocClick = () => window.setTimeout(sync, 0);
    window.addEventListener("popstate", sync);
    document.addEventListener("click", onDocClick);
    return () => {
      window.removeEventListener("popstate", sync);
      document.removeEventListener("click", onDocClick);
    };
  }, [user]);

  const isActive = (href: string, prefix = false) => {
    if (!pathname) return false;
    if (href === "/") return pathname === "/";
    return prefix ? pathname === href || pathname.startsWith(`${href}/`) : pathname === href;
  };

  const navLinks = (
    <>
      <Link
        href="/"
        className={getNavLinkClass(isActive("/") || isActive("/venues", true))}
        onClick={() => {
          setPathname("/");
          setMobileOpen(false);
        }}
      >
        کافه‌ها
      </Link>

      {!loading && user ? (
        <Link
          href="/my-bookings"
          className={getNavLinkClass(isActive("/my-bookings", true))}
          onClick={() => {
            setPathname("/my-bookings");
            setMobileOpen(false);
          }}
        >
          رزروهای من
        </Link>
      ) : null}

      {!loading && user?.role === "VENUE_OWNER" ? (
        <Link
          href="/owner"
          className={getNavLinkClass(isActive("/owner", true))}
          onClick={() => {
            setPathname("/owner");
            setMobileOpen(false);
          }}
        >
          پنل کافه‌دار
        </Link>
      ) : null}

      {!loading && user?.role === "ADMIN" ? (
        <>
          <Link
            href="/admin"
            className={getNavLinkClass(pathname === "/admin")}
            onClick={() => {
              setPathname("/admin");
              setMobileOpen(false);
            }}
          >
            داشبورد مدیریت
          </Link>
          <Link
            href="/admin/venues"
            className={getNavLinkClass(isActive("/admin/venues", true))}
            onClick={() => {
              setPathname("/admin/venues");
              setMobileOpen(false);
            }}
          >
            مدیریت کافه‌ها
          </Link>
          <Link
            href="/admin/reviews"
            className={getNavLinkClass(isActive("/admin/reviews", true))}
            onClick={() => {
              setPathname("/admin/reviews");
              setMobileOpen(false);
            }}
          >
            مدیریت نظرها
          </Link>
          <Link
            href="/admin/financial-report"
            className={getNavLinkClass(isActive("/admin/financial-report", true))}
            onClick={() => {
              setPathname("/admin/financial-report");
              setMobileOpen(false);
            }}
          >
            گزارش مالی
          </Link>
        </>
      ) : null}
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b-2 border-border bg-secondary-background">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            onClick={() => setPathname("/")}
            className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-main px-3 py-1 text-lg font-heading text-main-foreground shadow-shadow transition hover:translate-x-boxShadowX hover:translate-y-boxShadowY hover:shadow-none"
          >
            <Image
              src="/images/mizban-icon.svg"
              alt=""
              width={26}
              height={26}
              unoptimized
              className="size-[26px] shrink-0"
              priority
            />
            <span>میزبان</span>
          </Link>

          <nav className="hidden md:flex flex-wrap items-center gap-1.5">{navLinks}</nav>
        </div>

        <div className="flex items-center gap-2">
          {!loading && user?.role === "VENUE_OWNER" ? <NotificationsBell /> : null}

          {loading ? (
            <span className="px-2 text-sm font-heading text-foreground/60">...</span>
          ) : user ? (
            <div className="flex items-center gap-2">
              <Badge
                variant="default"
                className="hidden sm:inline-flex gap-1.5 py-1 text-xs font-heading"
                dir="ltr"
              >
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

          <Button
            type="button"
            variant="neutral"
            size="sm"
            className="md:hidden"
            aria-label={mobileOpen ? "بستن منو" : "باز کردن منو"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen ? <X className="size-4" /> : <Menu className="size-4" />}
          </Button>
        </div>
      </div>

      {mobileOpen ? (
        <nav className="flex flex-col gap-2 border-t-2 border-border bg-secondary-background px-4 py-3 md:hidden">
          {navLinks}
        </nav>
      ) : null}
    </header>
  );
}
