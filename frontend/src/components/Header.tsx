"use client";

import Image from "next/image";
import Link from "next/link";
import React, { useEffect, useState } from "react";
import { LogOut, Menu, User, X } from "lucide-react";

import { NotificationsBell } from "@/components/NotificationsBell";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

function normalizePathname(raw: string): string {
  if (!raw || raw === "/") return "/";
  return raw.replace(/\/+$/, "") || "/";
}

function getNavLinkClass(active: boolean) {
  return cn(
    "rounded-base border-2 px-3 py-1.5 text-sm font-heading transition-[transform,box-shadow,background-color,border-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] whitespace-nowrap",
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

    const sync = () => {
      const next = normalizePathname(window.location.pathname);
      setPathname((prev) => (prev === next ? prev : next));
    };

    const scheduleSync = () => {
      if (typeof queueMicrotask === "function") {
        queueMicrotask(sync);
      } else {
        window.setTimeout(sync, 0);
      }
    };

    sync();

    const origPushState = window.history.pushState.bind(window.history);
    const origReplaceState = window.history.replaceState.bind(window.history);

    window.history.pushState = function (...args) {
      const result = origPushState(...args);
      scheduleSync();
      return result;
    };

    window.history.replaceState = function (...args) {
      const result = origReplaceState(...args);
      scheduleSync();
      return result;
    };

    window.addEventListener("popstate", sync);
    return () => {
      window.history.pushState = origPushState;
      window.history.replaceState = origReplaceState;
      window.removeEventListener("popstate", sync);
    };
  }, []);

  const isActive = (href: string, prefix = false) => {
    if (!pathname) return false;
    const cleanHref = normalizePathname(href);
    if (cleanHref === "/") return pathname === "/";
    return prefix
      ? pathname === cleanHref || pathname.startsWith(`${cleanHref}/`)
      : pathname === cleanHref;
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

      {!loading && user?.role === "CUSTOMER" ? (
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
        <Link
          href="/admin"
          className={getNavLinkClass(isActive("/admin", true))}
          onClick={() => {
            setPathname("/admin");
            setMobileOpen(false);
          }}
        >
          پنل مدیریت
        </Link>
      ) : null}
    </>
  );

  return (
    <header className="sticky top-0 z-40 border-b-2 border-border bg-secondary-background">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            onClick={() => setPathname("/")}
            className="inline-flex items-center gap-2 rounded-base border-2 border-border bg-main px-3 py-1 text-lg font-heading text-main-foreground shadow-shadow transition-[transform,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:translate-x-boxShadowX hover:translate-y-boxShadowY hover:shadow-none"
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

        <div className="flex items-center gap-3">
          {!loading && user?.role === "VENUE_OWNER" ? <NotificationsBell /> : null}

          {loading ? (
            <span className="px-2 text-[13px] font-heading text-foreground/65">در حال بررسی</span>
          ) : user ? (
            <div className="inline-flex h-9 items-stretch overflow-hidden rounded-base border-2 border-border bg-secondary-background shadow-shadow">
              <span
                className="hidden sm:inline-flex items-center gap-1.5 bg-background px-3 text-[13px] font-heading tabular-nums text-foreground"
                title="حساب کاربری"
              >
                <User className="size-4 shrink-0" strokeWidth={1.75} />
                <bdi dir="ltr">{user.phone}</bdi>
              </span>
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex cursor-pointer items-center gap-1.5 border-border bg-secondary-background px-3 text-[13px] font-heading text-foreground transition-[background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-red-50 hover:text-red-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black sm:border-s-2"
              >
                <LogOut className="size-4 shrink-0 rtl:-scale-x-100" strokeWidth={1.75} />
                <span>خروج</span>
              </button>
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
            {mobileOpen ? (
              <X className="size-4" strokeWidth={1.5} />
            ) : (
              <Menu className="size-4" strokeWidth={1.5} />
            )}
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
