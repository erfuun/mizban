import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import { Header } from "@/components/Header";
import { MainShell } from "@/components/MainShell";

export const metadata: Metadata = {
  title: "میزبان | رزرو آنلاین میز کافه و رستوران",
  description: "پلتفرم رزرو آنلاین میز کافه و رستوران با تور ۳۶۰ درجه",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fa" dir="rtl">
      <body className="flex min-h-screen flex-col bg-background text-foreground antialiased">
        <AuthProvider>
          <Header />
          <MainShell>{children}</MainShell>
          <footer className="border-t-2 border-border bg-foreground text-secondary-background">
            <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-12 md:items-end">
              <div className="space-y-3 md:col-span-6">
                <Link href="/" className="inline-flex items-center gap-2.5 text-xl font-heading">
                  <span className="inline-flex items-center justify-center rounded-base border-2 border-secondary-background/20 bg-secondary-background p-1">
                    <Image
                      src="/images/mizban-icon.png"
                      alt=""
                      width={36}
                      height={22}
                      unoptimized
                      className="h-5 w-auto shrink-0"
                    />
                  </span>
                  <span>میزبان</span>
                </Link>
                <p className="max-w-md text-sm leading-[1.8] text-secondary-background/75">
                  سامانه رزرو آنلاین میز کافه و رستوران با تور ۳۶۰ درجه واقعی؛ قبل از رفتن فضای سالن
                  را ببینید و دقیقاً همان میز دلخواهتان را قفل کنید.
                </p>
              </div>

              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-heading md:col-span-6 md:justify-end">
                <Link
                  href="/venues"
                  className="text-secondary-background/90 underline-offset-4 transition-colors hover:text-main hover:underline"
                >
                  فهرست کافه‌ها
                </Link>
                <Link
                  href="/owner/venues/new"
                  className="text-secondary-background/90 underline-offset-4 transition-colors hover:text-accent hover:underline"
                >
                  ثبت کافه یا رستوران
                </Link>
                <Link
                  href="/login"
                  className="text-secondary-background/90 underline-offset-4 transition-colors hover:text-main hover:underline"
                >
                  ورود به حساب
                </Link>
              </div>
            </div>

            <div className="border-t border-secondary-background/15">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-secondary-background/60 sm:px-6">
                <span>میزبان، سامانه رزرو آنلاین میز کافه و رستوران</span>
                <span>اسلات ۹۰ دقیقه‌ای · پرداخت شفاف · تور ۳۶۰ درجه</span>
              </div>
            </div>
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
