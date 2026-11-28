import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import { Header } from "@/components/Header";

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
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
          <footer className="border-t-2 border-border bg-secondary-background py-6 text-center text-[13px] font-base text-foreground/80">
            میزبان، سامانه رزرو آنلاین میز کافه و رستوران
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
