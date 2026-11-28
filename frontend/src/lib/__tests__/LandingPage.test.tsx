// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import HomePage from "@/app/page";
import VenuesPage from "@/app/venues/page";
import { Header } from "@/components/Header";
import {
  HeroInteractivePreview,
  HowItWorksTabs,
  LandingFaqSection,
} from "@/components/landing/LandingShowcase";
import { listPublicVenues } from "@/lib/api";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) =>
    React.createElement("a", { href, ...rest }, children),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    listPublicVenues: vi.fn(),
  };
});

describe("Landing page & separated cafe list page", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("switches active table pin in HeroInteractivePreview when a pin is clicked", async () => {
    const user = userEvent.setup();
    render(React.createElement(HeroInteractivePreview));

    expect(screen.getByText(/میز ۲ — کنار پنجره آفتاب‌گیر/)).toBeInTheDocument();
    expect(screen.getByText(/رزرو: ۲۵,۰۰۰ تومان/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /انتخاب کافه واقعی/ })).toHaveAttribute(
      "href",
      "/venues"
    );

    await user.click(screen.getByRole("button", { name: /میز ۵/ }));
    expect(screen.getByText(/میز ۵ — تراس روباز و سرسبز/)).toBeInTheDocument();
    expect(screen.getByText(/رزرو: ۳۵,۰۰۰ تومان/)).toBeInTheDocument();
    expect(screen.getByText(/ظرفیت 4 نفر/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "سالن عصرانه" }));
    expect(screen.getByText(/میز ۸ — گوشه دنج مطالعه و کار/)).toBeInTheDocument();
    expect(screen.getByText(/رزرو: ۲۰,۰۰۰ تومان/)).toBeInTheDocument();
  });

  it("toggles between customer and owner workflows in HowItWorksTabs", async () => {
    const user = userEvent.setup();
    render(React.createElement(HowItWorksTabs));

    expect(screen.getByText("کافه را پیدا کن و وارد تور ۳۶۰ شو")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "برای کافه‌داران" }));
    expect(await screen.findByText("ثبت مجموعه و تنظیم ساعات کاری")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /شروع ثبت مجموعه/ })).toHaveAttribute(
      "href",
      "/owner/venues/new"
    );
  });

  it("expands FAQ items in LandingFaqSection", async () => {
    const user = userEvent.setup();
    render(React.createElement(LandingFaqSection));

    const trigger = screen.getByRole("button", {
      name: /چرا در میزبان می‌توانم دقیقاً خود میز را انتخاب کنم؟/,
    });
    await user.click(trigger);

    expect(
      await screen.findByText(/در هر کافه یا رستوران تاییدشده، فضاها به‌صورت تصویر ۳۶۰ درجه/)
    ).toBeInTheDocument();
  });

  it("renders HomePage as dedicated landing page linking to /venues without embedding directory", () => {
    render(React.createElement(HomePage));

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      /میز دلخواهت رو قبل از رفتن/
    );
    expect(screen.getByText("چرا میزبان متفاوت است؟")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /مشاهده کافه‌ها و رزرو میز/ })).toHaveAttribute(
      "href",
      "/venues"
    );
    expect(screen.getByRole("link", { name: /مشاهده فهرست کافه‌ها/ })).toHaveAttribute(
      "href",
      "/venues"
    );
    expect(screen.queryByLabelText("جستجوی کافه یا رستوران")).not.toBeInTheDocument();
  });

  it("renders VenuesPage as dedicated cafe list page with directory and Header links کافه‌ها to /venues", async () => {
    vi.mocked(listPublicVenues).mockResolvedValueOnce([
      {
        id: 1,
        name: "کافه لمیز",
        slug: "lamiz",
        city: "تهران",
        venue_type: "CAFE",
        address: "خیابان ولیعصر",
        description: "قهوه تخصصی",
      },
    ]);

    render(React.createElement(Header));
    expect(screen.getByRole("link", { name: "کافه‌ها" })).toHaveAttribute("href", "/venues");
    cleanup();

    const element = await VenuesPage();
    render(element);

    expect(screen.getByRole("heading", { name: "کافه‌ها و رستوران‌ها" })).toBeInTheDocument();
    expect(screen.getByText("کافه لمیز")).toBeInTheDocument();
    expect(screen.getByText("1 مجموعه")).toBeInTheDocument();
    expect(screen.getByLabelText("جستجوی کافه یا رستوران")).toBeInTheDocument();
  });
});
