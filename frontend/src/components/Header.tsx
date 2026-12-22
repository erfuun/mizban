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
    "rounded-base border-2 px-3.5 py-1.5 text-sm font-heading transition-[background-color,border-color,color] duration-150 whitespace-nowrap",
    active
      ? "border-border bg-foreground text-secondary-background"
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
        href="/venues"
        aria-current={isActive("/venues", true) ? "page" : undefined}
        className={getNavLinkClass(isActive("/venues", true))}
        onClick={() => {
          setPathname("/venues");
          setMobileOpen(false);
        }}
      >
        کافه‌ها
      </Link>

      {!loading && user?.role === "CUSTOMER" ? (
        <>
          <Link
            href="/my-bookings"
            aria-current={isActive("/my-bookings", true) ? "page" : undefined}
            className={getNavLinkClass(isActive("/my-bookings", true))}
            onClick={() => {
              setPathname("/my-bookings");
              setMobileOpen(false);
            }}
          >
            رزروهای من
          </Link>
          <Link
            href="/owner/venues/new"
            aria-current={isActive("/owner/venues/new") ? "page" : undefined}
            className={getNavLinkClass(isActive("/owner/venues/new"))}
            onClick={() => {
              setPathname("/owner/venues/new");
              setMobileOpen(false);
            }}
          >
            ثبت کافه من
          </Link>
        </>
      ) : null}

      {!loading && user ? (
        <>
          <Link
            href="/wallet"
            aria-current={isActive("/wallet", true) ? "page" : undefined}
            className={getNavLinkClass(isActive("/wallet", true))}
            onClick={() => {
              setPathname("/wallet");
              setMobileOpen(false);
            }}
          >
            کیف پول
          </Link>
          <Link
            href="/profile"
            aria-current={isActive("/profile", true) ? "page" : undefined}
            className={getNavLinkClass(isActive("/profile", true))}
            onClick={() => {
              setPathname("/profile");
              setMobileOpen(false);
            }}
          >
            پروفایل
          </Link>
        </>
      ) : null}

      {!loading && user?.role === "VENUE_OWNER" ? (
        <Link
          href="/owner"
          aria-current={isActive("/owner", true) ? "page" : undefined}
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
          aria-current={isActive("/admin", true) ? "page" : undefined}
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
        <div className="flex items-center gap-4">
          <Link
            href="/"
            onClick={() => setPathname("/")}
            className="inline-flex items-center gap-2.5 rounded-base px-1 py-0.5 text-xl font-heading text-foreground transition-opacity duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:opacity-80"
          >
            <Image
              src="/images/mizban-icon.png"
              alt=""
              width={52}
              height={32}
              unoptimized
              className="h-8 w-auto shrink-0"
              priority
            />
            <span>میزبان</span>
          </Link>

          <span aria-hidden="true" className="hidden h-6 w-0.5 bg-border/20 md:block" />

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
