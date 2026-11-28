"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { KeyRound, Smartphone } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, otpRequest } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const IRANIAN_MOBILE_REGEX = /^09\d{9}$/;

function getSafeNextPath(rawNext: string | null): string {
  if (!rawNext) return "/";
  const trimmed = rawNext.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  return "/";
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();

  const rawNext = searchParams.get("next");
  const nextPath = getSafeNextPath(rawNext);

  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (step !== "code" || secondsLeft <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, secondsLeft]);

  async function handleRequestOtp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmed = phone.trim();
    if (!IRANIAN_MOBILE_REGEX.test(trimmed)) {
      setErrorMessage("لطفاً شماره موبایل معتبر ایرانی (مانند 09123456789) وارد کنید.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await otpRequest(trimmed);
      setSecondsLeft(res.expires_in_seconds || 120);
      setStep("code");
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === "OTP_RATE_LIMITED") {
        setErrorMessage("تعداد درخواست‌ها بیش از حد مجاز است. لطفاً چند دقیقه دیگر تلاش کنید.");
      } else {
        setErrorMessage("ارسال کد تایید انجام نشد. لطفاً دوباره تلاش کنید.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    const trimmedCode = code.trim();
    if (!/^\d{5}$/.test(trimmedCode)) {
      setErrorMessage("کد تایید باید ۵ رقم باشد.");
      return;
    }

    setSubmitting(true);
    try {
      const verified = await login(phone.trim(), trimmedCode);
      if (rawNext) {
        router.push(nextPath);
      } else if (verified.role === "ADMIN") {
        router.push("/admin");
      } else if (verified.role === "VENUE_OWNER") {
        router.push("/owner");
      } else {
        router.push("/venues");
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMessage("کد وارد شده نامعتبر یا منقضی شده است.");
      } else {
        setErrorMessage("خطایی در ورود رخ داد. لطفاً دوباره تلاش کنید.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="mx-auto max-w-md overflow-hidden bg-secondary-background pt-0">
      <CardHeader className="border-b-2 border-border bg-main/30 py-(--card-spacing)">
        <div className="mb-1 inline-flex size-10 items-center justify-center rounded-base border-2 border-border bg-main shadow-shadow">
          {step === "phone" ? (
            <Smartphone className="size-5" strokeWidth={2} />
          ) : (
            <KeyRound className="size-5" strokeWidth={2} />
          )}
        </div>
        <CardTitle className="text-xl">ورود با شماره موبایل</CardTitle>
        <CardDescription>کد تایید یک‌بارمصرف به شماره موبایل شما ارسال می‌شود.</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {errorMessage ? (
          <Alert className="bg-red-100 text-red-950">
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        ) : null}

        {step === "phone" ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="phone">شماره موبایل</Label>
              <Input
                id="phone"
                name="phone"
                type="tel"
                dir="ltr"
                placeholder="09123456789"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="text-end tabular-nums"
                required
              />
            </div>
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "در حال ارسال" : "دریافت کد تایید"}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="rounded-base border-2 border-border bg-background px-3 py-2 text-[13px] font-base">
              کد به شماره{" "}
              <bdi dir="ltr" className="font-heading tabular-nums">
                {phone}
              </bdi>{" "}
              ارسال شد.{" "}
              {secondsLeft > 0 ? (
                <span className="tabular-nums">اعتبار کد: {secondsLeft} ثانیه</span>
              ) : (
                <span className="font-heading text-red-700">زمان کد به پایان رسید</span>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="code">کد تایید ۵ رقمی</Label>
              <Input
                id="code"
                name="code"
                type="text"
                inputMode="numeric"
                dir="ltr"
                maxLength={5}
                placeholder="12345"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="text-center text-base tracking-widest tabular-nums"
                required
              />
            </div>
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? "در حال بررسی" : "ورود"}
            </Button>
            <Button
              type="button"
              variant="neutral"
              size="sm"
              onClick={() => {
                setStep("phone");
                setCode("");
                setErrorMessage(null);
              }}
              className="w-full"
            >
              تغییر شماره موبایل
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <Card className="mx-auto max-w-md bg-secondary-background p-6 text-sm">
          در حال بارگذاری
        </Card>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
