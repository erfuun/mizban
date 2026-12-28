// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import ProfilePage from "@/app/profile/page";
import { updateMyProfile } from "@/lib/api";

const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
};

const mockRefresh = vi.fn().mockResolvedValue(undefined);

let mockAuthState: {
  user: { id: number; phone: string; role: string; first_name?: string } | null;
  loading: boolean;
  refresh: () => Promise<void>;
} = {
  user: { id: 1, phone: "09123456789", role: "CUSTOMER", first_name: "سارا" },
  loading: false,
  refresh: mockRefresh,
};

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
}));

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
  useAuth: () => mockAuthState,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    updateMyProfile: vi.fn(),
  };
});

const mockedUpdateMyProfile = vi.mocked(updateMyProfile);

describe("ProfilePage (/profile)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockRefresh.mockResolvedValue(undefined);
    mockAuthState = {
      user: { id: 1, phone: "09123456789", role: "CUSTOMER", first_name: "سارا" },
      loading: false,
      refresh: mockRefresh,
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("displays read-only phone and role alongside current first name", async () => {
    render(React.createElement(ProfilePage));

    const phoneInput = screen.getByLabelText("شماره موبایل") as HTMLInputElement;
    const roleInput = screen.getByLabelText("نقش کاربری") as HTMLInputElement;
    const firstNameInput = screen.getByLabelText("نام کوچک") as HTMLInputElement;

    expect(phoneInput.value).toBe("09123456789");
    expect(phoneInput).toHaveAttribute("readonly");
    expect(roleInput.value).toBe("مشتری");
    expect(roleInput).toHaveAttribute("readonly");
    expect(firstNameInput.value).toBe("سارا");
  });

  it("saves updated first name and shows success message", async () => {
    const user = userEvent.setup();
    mockedUpdateMyProfile.mockResolvedValueOnce({
      id: 1,
      phone: "09123456789",
      role: "CUSTOMER",
      first_name: "علی",
    });

    render(React.createElement(ProfilePage));

    const firstNameInput = screen.getByLabelText("نام کوچک");
    await user.clear(firstNameInput);
    await user.type(firstNameInput, "علی");
    await user.click(screen.getByRole("button", { name: "ذخیره تغییرات" }));

    await waitFor(() => expect(mockedUpdateMyProfile).toHaveBeenCalledWith("علی"));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("نام کوچک با موفقیت ذخیره شد.")).toBeInTheDocument();
  });

  it("shows Persian validation error when first name exceeds 100 characters", async () => {
    const user = userEvent.setup();
    render(React.createElement(ProfilePage));

    const firstNameInput = screen.getByLabelText("نام کوچک");
    await user.clear(firstNameInput);
    await user.type(firstNameInput, "ا".repeat(101));
    await user.click(screen.getByRole("button", { name: "ذخیره تغییرات" }));

    expect(await screen.findByText("نام کوچک نباید بیشتر از ۱۰۰ کاراکتر باشد.")).toBeInTheDocument();
    expect(mockedUpdateMyProfile).not.toHaveBeenCalled();
  });

  it("redirects unauthenticated user to /login", async () => {
    mockAuthState = { user: null, loading: false, refresh: mockRefresh };
    render(React.createElement(ProfilePage));

    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith(
        `/login?next=${encodeURIComponent("/profile")}`
      )
    );
  });

  it("shows wallet link only for CUSTOMER and hides it for ADMIN and VENUE_OWNER", () => {
    const { rerender } = render(React.createElement(ProfilePage));
    expect(screen.getByRole("link", { name: "کیف پول من" })).toBeInTheDocument();

    mockAuthState = {
      user: { id: 2, phone: "09387995150", role: "ADMIN", first_name: "مدیر" },
      loading: false,
      refresh: mockRefresh,
    };
    rerender(React.createElement(ProfilePage));
    expect(screen.queryByRole("link", { name: "کیف پول من" })).not.toBeInTheDocument();

    mockAuthState = {
      user: { id: 3, phone: "09993351054", role: "VENUE_OWNER", first_name: "مالک" },
      loading: false,
      refresh: mockRefresh,
    };
    rerender(React.createElement(ProfilePage));
    expect(screen.queryByRole("link", { name: "کیف پول من" })).not.toBeInTheDocument();
  });
});
