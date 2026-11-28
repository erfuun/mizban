// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import OwnerSpaceStudioPage from "@/app/owner/venues/[id]/spaces/[spaceId]/page";
import NewOwnerVenuePage from "@/app/owner/venues/new/page";
import { OwnerVenueDashboard } from "@/components/OwnerVenueDashboard";
import {
  ApiError,
  createOwnerSpace,
  createOwnerVenue,
  createSpaceTablePin,
  deactivateTablePin,
  deleteTablePin,
  getOwnerPanoramaPreview,
  getOwnerSpace,
  getOwnerVenue,
  getOwnerVenueSubscription,
  listOwnerVenueBookings,
  listOwnerVenueSpaces,
  listSpaceTablePins,
  listVenueAddons,
  updateOwnerSpace,
  updateOwnerVenue,
  uploadSpacePanorama,
} from "@/lib/api";

const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
};

let mockParams = { id: "1", spaceId: "10" };

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  useParams: () => mockParams,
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

const mockAuthState = {
  user: { id: 7, phone: "09123334455", role: "VENUE_OWNER" },
  loading: false,
  logout: vi.fn(),
};

vi.mock("@/lib/auth", () => ({
  useAuth: () => mockAuthState,
}));

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    createOwnerVenue: vi.fn(),
    updateOwnerVenue: vi.fn(),
    getOwnerVenue: vi.fn(),
    getOwnerVenueSubscription: vi.fn(),
    listOwnerVenueSpaces: vi.fn(),
    listSpaceTablePins: vi.fn(),
    listVenueAddons: vi.fn(),
    listOwnerVenueBookings: vi.fn(),
    createOwnerSpace: vi.fn(),
    getOwnerSpace: vi.fn(),
    updateOwnerSpace: vi.fn(),
    uploadSpacePanorama: vi.fn(),
    getOwnerPanoramaPreview: vi.fn(),
    createSpaceTablePin: vi.fn(),
    deactivateTablePin: vi.fn(),
    deleteTablePin: vi.fn(),
  };
});

describe("Owner venue creation, space creation, and 360 studio", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockParams = { id: "1", spaceId: "10" };
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => "blob:mock-preview");
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    }
  });

  afterEach(() => {
    cleanup();
  });

  it("creates a new venue via /owner/venues/new and redirects to venue dashboard", async () => {
    const user = userEvent.setup();
    vi.mocked(createOwnerVenue).mockResolvedValueOnce({
      id: 55,
      name: "کافه جدید",
      slug: "new-cafe",
      city: "شیراز",
      venue_type: "RESTAURANT",
      address: "بلوار چمران",
      description: "توضیح",
      operating_hours: [],
      design_addons: [],
      is_approved: false,
      review_status: "DRAFT",
      rejection_reason: "",
      submitted_for_review_at: null,
      subscription_status: "INACTIVE",
      is_publicly_visible: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    render(React.createElement(NewOwnerVenuePage));

    await user.type(screen.getByLabelText("نام مجموعه"), "کافه جدید");
    await user.type(screen.getByLabelText("شهر"), "شیراز");
    await user.click(await screen.findByRole("option", { name: /شیراز/ }));
    await user.click(screen.getByLabelText("نوع مجموعه"));
    await user.click(await screen.findByRole("option", { name: "رستوران" }));
    await user.type(screen.getByLabelText("آدرس"), "بلوار چمران");
    await user.type(screen.getByLabelText("نامک نشانی (اختیاری، انگلیسی)"), "new-cafe");
    await user.type(screen.getByLabelText("توضیحات"), "توضیح");

    await user.click(screen.getByRole("button", { name: "ثبت مجموعه" }));

    await waitFor(() =>
      expect(createOwnerVenue).toHaveBeenCalledWith({
        name: "کافه جدید",
        city: "شیراز",
        venue_type: "RESTAURANT",
        address: "بلوار چمران",
        slug: "new-cafe",
        description: "توضیح",
      })
    );
    expect(mockRouter.push).toHaveBeenCalledWith("/owner/venues/55");
  });

  it("edits venue metadata and creates a space from OwnerVenueDashboard", async () => {
    const user = userEvent.setup();
    const baseVenue = {
      id: 1,
      name: "کافه تست",
      slug: "test-cafe",
      city: "تهران",
      venue_type: "CAFE",
      address: "آدرس قدیم",
      description: "",
      operating_hours: [],
      design_addons: [],
      is_approved: false,
      review_status: "DRAFT",
      rejection_reason: "",
      submitted_for_review_at: null,
      subscription_status: "INACTIVE",
      is_publicly_visible: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };

    vi.mocked(getOwnerVenue).mockResolvedValue(baseVenue);
    vi.mocked(getOwnerVenueSubscription).mockResolvedValue({
      is_active: false,
      plan_name: null,
      starts_at: null,
      expires_at: null,
      jalali_expires_at: null,
      days_remaining: 0,
      has_ever_subscribed: false,
    });
    vi.mocked(listOwnerVenueSpaces).mockResolvedValue([]);
    vi.mocked(listSpaceTablePins).mockResolvedValue([]);
    vi.mocked(listVenueAddons).mockResolvedValue([]);
    vi.mocked(listOwnerVenueBookings).mockResolvedValue([]);
    vi.mocked(updateOwnerVenue).mockResolvedValue({
      ...baseVenue,
      name: "کافه تست ویرایش‌شده",
      city: "اصفهان",
    });
    vi.mocked(createOwnerSpace).mockResolvedValue({
      id: 22,
      venue_id: 1,
      name: "تراس بالا",
      description: "",
      display_order: 1,
      is_active: true,
      active_panorama_id: null,
      panorama_status: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    render(React.createElement(OwnerVenueDashboard, { venueId: 1 }));
    expect(await screen.findByText("کافه تست")).toBeInTheDocument();

    // Edit venue metadata
    await user.click(screen.getByRole("button", { name: "ویرایش مشخصات مجموعه" }));
    const nameInput = screen.getByLabelText("نام مجموعه");
    await user.clear(nameInput);
    await user.type(nameInput, "کافه تست ویرایش‌شده");
    const cityInput = screen.getByLabelText("شهر");
    expect(cityInput).toHaveValue("تهران");
    await user.click(screen.getByRole("button", { name: "پاک کردن شهر" }));
    await user.type(cityInput, "اصفهان");
    await user.click(await screen.findByRole("option", { name: /اصفهان/ }));
    await user.click(screen.getByRole("button", { name: "ذخیره تغییرات مجموعه" }));

    await waitFor(() =>
      expect(updateOwnerVenue).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          name: "کافه تست ویرایش‌شده",
          city: "اصفهان",
        })
      )
    );
    expect(await screen.findByText("کافه تست ویرایش‌شده")).toBeInTheDocument();

    // Create a space and check studio link
    await user.click(screen.getByRole("button", { name: "افزودن فضا" }));
    await user.type(screen.getByLabelText("نام فضا"), "تراس بالا");
    await user.click(screen.getByRole("button", { name: "ایجاد فضا" }));

    expect(await screen.findByText("تراس بالا")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "مدیریت فضا، ۳۶۰° و پین‌ها" })).toHaveAttribute(
      "href",
      "/owner/venues/1/spaces/22"
    );
  });

  it("manages space metadata, panorama upload, pin creation, and protected pin errors in studio", async () => {
    const user = userEvent.setup();
    vi.mocked(getOwnerSpace).mockResolvedValue({
      id: 10,
      venue_id: 1,
      name: "سالن اصلی",
      description: "طبقه اول",
      display_order: 0,
      is_active: true,
      active_panorama_id: null,
      panorama_status: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(getOwnerPanoramaPreview).mockResolvedValue({
      space_id: 10,
      space_name: "سالن اصلی",
      venue_id: 1,
      venue_name: "کافه تست",
      panorama_image_id: null,
      status: null,
      image_url: null,
      thumbnail_url: null,
      width: null,
      height: null,
      pins: [
        {
          id: 50,
          venue_id: 1,
          space_id: 10,
          panorama_image_id: null,
          table_number: "T1",
          capacity: 4,
          pitch: 10,
          yaw: 20,
          description: "",
          reservation_fee_toman: 120000,
          is_smoking: false,
          is_active: true,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ],
    });
    vi.mocked(updateOwnerSpace).mockResolvedValue({
      id: 10,
      venue_id: 1,
      name: "سالن VIP",
      description: "طبقه اول",
      display_order: 0,
      is_active: true,
      active_panorama_id: null,
      panorama_status: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(uploadSpacePanorama).mockResolvedValue({
      id: "11111111-1111-1111-1111-111111111111",
      space_id: 10,
      venue_id: 1,
      status: "UPLOADED",
      original_file: "panoramas/1/test.jpg",
      file_size_bytes: 1234,
      width: 2048,
      height: 1024,
      created_at: "2026-01-01T00:00:00Z",
      message: "queued",
    });
    vi.mocked(createSpaceTablePin).mockResolvedValue({
      id: 51,
      venue_id: 1,
      space_id: 10,
      panorama_image_id: null,
      table_number: "T2",
      capacity: 2,
      pitch: 5,
      yaw: 15,
      description: "",
      reservation_fee_toman: 100000,
      is_smoking: false,
      is_active: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });
    vi.mocked(deleteTablePin).mockRejectedValueOnce(
      new ApiError(409, "TABLE_PIN_PROTECTED", "Protected pin")
    );
    vi.mocked(deactivateTablePin).mockResolvedValueOnce({
      id: 50,
      venue_id: 1,
      space_id: 10,
      panorama_image_id: null,
      table_number: "T1",
      capacity: 4,
      pitch: 10,
      yaw: 20,
      description: "",
      reservation_fee_toman: 120000,
      is_smoking: false,
      is_active: false,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    });

    render(React.createElement(OwnerSpaceStudioPage));
    expect(await screen.findByText(/استودیوی فضا: سالن اصلی/)).toBeInTheDocument();

    // Update space name
    const spaceNameInput = screen.getByLabelText("نام فضا");
    await user.clear(spaceNameInput);
    await user.type(spaceNameInput, "سالن VIP");
    await user.click(screen.getByRole("button", { name: "ذخیره مشخصات فضا" }));
    await waitFor(() => expect(updateOwnerSpace).toHaveBeenCalled());

    // Upload panorama file
    const file = new File(["fake-jpeg"], "pano.jpg", { type: "image/jpeg" });
    await user.upload(screen.getByLabelText("انتخاب فایل ۳۶۰ درجه"), file);
    await user.click(screen.getByRole("button", { name: "آپلود و پردازش تصویر ۳۶۰" }));
    await waitFor(() => expect(uploadSpacePanorama).toHaveBeenCalledWith(10, file));

    // Create new pin
    await user.type(screen.getByLabelText("شماره میز"), "T2");
    await user.click(screen.getByRole("button", { name: "ثبت میز جدید" }));
    await waitFor(() => expect(createSpaceTablePin).toHaveBeenCalled());
    expect(await screen.findByText("T2")).toBeInTheDocument();

    // Delete protected pin -> error guidance -> deactivate succeeds
    const deleteBtns = screen.getAllByRole("button", { name: "حذف" });
    await user.click(deleteBtns[0]!);
    expect(
      await screen.findByText(/به دلیل داشتن سابقه رزرو، امکان حذف وجود ندارد/)
    ).toBeInTheDocument();

    const deactivateBtns = screen.getAllByRole("button", { name: "غیرفعال‌سازی" });
    await user.click(deactivateBtns[0]!);
    await waitFor(() => expect(deactivateTablePin).toHaveBeenCalledWith(50));
  });
});
