"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ApiError,
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationOut,
} from "@/lib/api";
import { formatJalaliDate } from "@/lib/jalali";

const PAGE_SIZE = 20;

function mapNotificationErrorToPersian(err: unknown): string {
  if (err instanceof ApiError && (err.status === 403 || err.errorCode === "FORBIDDEN")) {
    return "شما دسترسی لازم برای مشاهده یا تغییر وضعیت اعلان‌ها را ندارید.";
  }
  return "دریافت یا به‌روزرسانی اعلان‌ها با خطا مواجه شد.";
}

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<NotificationOut[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const listRequestGenRef = useRef(0);

  useEffect(() => {
    let active = true;
    getUnreadCount()
      .then((res) => {
        if (active) setUnreadCount(res.unread_count);
      })
      .catch(() => {
        // Keep badge at 0 if initial count fails.
      });
    return () => {
      active = false;
    };
  }, []);

  async function loadFirstPage() {
    const gen = ++listRequestGenRef.current;
    setLoadingList(true);
    setLoadingMore(false);
    setErrorMessage(null);
    try {
      const items = await listNotifications({ limit: PAGE_SIZE, offset: 0 });
      if (listRequestGenRef.current !== gen) return;
      setNotifications(items);
      setHasMore(items.length === PAGE_SIZE);
    } catch (err) {
      if (listRequestGenRef.current !== gen) return;
      setErrorMessage(mapNotificationErrorToPersian(err));
    } finally {
      if (listRequestGenRef.current === gen) {
        setLoadingList(false);
      }
    }
  }

  async function handleToggleOpen() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      await loadFirstPage();
    }
  }

  async function handleLoadMore() {
    const gen = listRequestGenRef.current;
    setLoadingMore(true);
    setErrorMessage(null);
    try {
      const items = await listNotifications({
        limit: PAGE_SIZE,
        offset: notifications.length,
      });
      if (listRequestGenRef.current !== gen) return;
      setNotifications((prev) => [...prev, ...items]);
      setHasMore(items.length === PAGE_SIZE);
    } catch (err) {
      if (listRequestGenRef.current !== gen) return;
      setErrorMessage(mapNotificationErrorToPersian(err));
    } finally {
      if (listRequestGenRef.current === gen) {
        setLoadingMore(false);
      }
    }
  }

  async function handleMarkRead(notification: NotificationOut) {
    if (notification.is_read) return;
    setErrorMessage(null);
    try {
      const updated = await markNotificationRead(notification.id);
      setNotifications((prev) =>
        prev.map((item) => (item.id === notification.id ? updated : item))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      setErrorMessage(mapNotificationErrorToPersian(err));
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    setErrorMessage(null);
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      setErrorMessage(mapNotificationErrorToPersian(err));
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div className="relative">
      <Button
        type="button"
        variant="neutral"
        size="icon-sm"
        aria-label="اعلان‌ها"
        title="اعلان‌ها"
        aria-expanded={open}
        onClick={() => void handleToggleOpen()}
        className="relative"
      >
        <Bell className="size-4" strokeWidth={1.75} />
        {unreadCount > 0 ? (
          <span
            data-testid="notifications-unread-badge"
            className="pointer-events-none absolute -top-2 -end-2 inline-flex h-5 min-w-5 items-center justify-center rounded-base border-2 border-border bg-main px-1 text-[11px] leading-none font-heading tabular-nums text-main-foreground"
          >
            {unreadCount}
          </span>
        ) : null}
      </Button>

      {open ? (
        <div
          role="region"
          aria-label="فهرست اعلان‌ها"
          className="absolute end-0 z-30 mt-2 w-80 space-y-3 rounded-base border-2 border-border bg-secondary-background p-4 shadow-shadow sm:w-96"
        >
          <div className="flex items-center justify-between gap-2 border-b-2 border-border pb-2">
            <h2 className="text-sm font-heading">اعلان‌ها</h2>
            {notifications.some((n) => !n.is_read) || unreadCount > 0 ? (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                className="text-[13px] font-heading underline hover:opacity-75 disabled:opacity-50"
              >
                {markingAll ? "در حال ثبت" : "علامت‌گذاری همه به‌عنوان خوانده‌شده"}
              </button>
            ) : null}
          </div>

          {errorMessage ? (
            <Alert className="bg-red-100 p-2.5 text-[13px] text-red-950">
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          ) : null}

          {loadingList ? (
            <p className="text-[13px] text-foreground/75">در حال دریافت اعلان‌ها</p>
          ) : notifications.length === 0 ? (
            <p className="text-[13px] text-foreground/75">اعلانی وجود ندارد.</p>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto overscroll-contain">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void handleMarkRead(n)}
                  data-unread={n.is_read ? "false" : "true"}
                  className={`w-full space-y-1 rounded-base border-2 border-border p-3 text-start text-[13px] transition-[background-color,box-shadow] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    n.is_read
                      ? "bg-secondary-background text-foreground/70"
                      : "bg-background text-foreground shadow-shadow"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={n.is_read ? "font-base" : "font-heading"}>{n.title}</span>
                    {!n.is_read ? (
                      <Badge variant="default" className="bg-main text-[13px] font-heading">
                        خوانده‌نشده
                      </Badge>
                    ) : null}
                  </div>
                  <p>{n.body}</p>
                  <div className="text-[13px] text-foreground/70 tabular-nums">
                    {formatJalaliDate(n.created_at, { includeTime: true })}
                  </div>
                </button>
              ))}

              {hasMore ? (
                <Button
                  type="button"
                  variant="neutral"
                  size="xs"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                  className="w-full"
                >
                  {loadingMore ? "در حال بارگذاری" : "نمایش اعلان‌های بیشتر"}
                </Button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
