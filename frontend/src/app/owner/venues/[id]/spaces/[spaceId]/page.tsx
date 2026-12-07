"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import React, { useCallback, useEffect, useState } from "react";
import { Compass, ImagePlus, MapPin, Plus, Trash2 } from "lucide-react";

import { OwnerForbidden } from "@/components/OwnerForbidden";
import OwnerPanoramaPicker from "@/components/OwnerPanoramaPicker";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiError,
  createSpaceTablePin,
  deactivateOwnerSpace,
  deactivateTablePin,
  deleteOwnerSpace,
  deleteTablePin,
  getOwnerPanoramaPreview,
  getOwnerSpace,
  updateOwnerSpace,
  uploadSpacePanorama,
  type OwnerPanoramaPreviewOut,
  type SpaceOut,
  type TablePinOut,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { getPanoramaStatusLabel, isForbiddenError } from "@/lib/owner";
import { formatToman, smokingStatusLabel } from "@/lib/panorama";

function mapStudioErrorToPersian(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    switch (err.errorCode) {
      case "FILE_TOO_LARGE":
        return "حجم فایل پانوراما بیشتر از ۲۰ مگابایت است.";
      case "INVALID_IMAGE":
      case "IMAGE_DECOMPRESSION_BOMB":
        return "فایل انتخاب‌شده یک تصویر معتبر JPEG، PNG یا WebP نیست.";
      case "TABLE_NUMBER_ALREADY_EXISTS":
        return "این شماره میز قبلاً در این مجموعه ثبت شده است.";
      case "TABLE_PIN_PROTECTED":
        return "به دلیل داشتن سابقه رزرو، امکان حذف وجود ندارد؛ از گزینه غیرفعال‌سازی استفاده کنید.";
      case "VALIDATION_ERROR":
        return err.message || "مقادیر واردشده معتبر نیستند.";
      default:
        break;
    }
    if (err.status === 404 || err.errorCode === "NOT_FOUND") {
      return "فضا یا میز مورد نظر یافت نشد.";
    }
  }
  return fallback;
}

export default function OwnerSpaceStudioPage() {
  const params = useParams<{ id: string; spaceId: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const venueId = Number(params.id);
  const spaceId = Number(params.spaceId);
  const validIds =
    Number.isInteger(venueId) && venueId > 0 && Number.isInteger(spaceId) && spaceId > 0;
  const isOwnerRole = user?.role === "VENUE_OWNER" || user?.role === "ADMIN";

  const [space, setSpace] = useState<SpaceOut | null>(null);
  const [preview, setPreview] = useState<OwnerPanoramaPreviewOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [notFoundError, setNotFoundError] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  // Space edit state
  const [spaceName, setSpaceName] = useState("");
  const [spaceDescription, setSpaceDescription] = useState("");
  const [spaceOrder, setSpaceOrder] = useState("0");
  const [spaceActive, setSpaceActive] = useState(true);
  const [savingSpace, setSavingSpace] = useState(false);
  const [spaceMessage, setSpaceMessage] = useState<string | null>(null);
  const [spaceError, setSpaceError] = useState<string | null>(null);

  // Panorama upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [uploadingPanorama, setUploadingPanorama] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Pin create / manage state
  const [newPinNumber, setNewPinNumber] = useState("");
  const [newPinCapacity, setNewPinCapacity] = useState("2");
  const [newPinFee, setNewPinFee] = useState("100000");
  const [newPinPitch, setNewPinPitch] = useState("0");
  const [newPinYaw, setNewPinYaw] = useState("0");
  const [newPinSmoking, setNewPinSmoking] = useState(false);
  const [newPinActive, setNewPinActive] = useState(true);
  const [newPinDescription, setNewPinDescription] = useState("");
  const [pickedCoords, setPickedCoords] = useState<{ pitch: number; yaw: number } | null>(null);
  const [creatingPin, setCreatingPin] = useState(false);
  const [mutatingPinId, setMutatingPinId] = useState<number | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSuccess, setPinSuccess] = useState<string | null>(null);

  const loadStudio = useCallback(async () => {
    const [spaceData, previewData] = await Promise.all([
      getOwnerSpace(spaceId),
      getOwnerPanoramaPreview(spaceId),
    ]);
    setSpace(spaceData);
    setSpaceName(spaceData.name);
    setSpaceDescription(spaceData.description);
    setSpaceOrder(String(spaceData.display_order));
    setSpaceActive(spaceData.is_active);
    setPreview(previewData);
  }, [spaceId]);

  useEffect(() => {
    if (!localPreviewUrl) return;
    return () => {
      URL.revokeObjectURL(localPreviewUrl);
    };
  }, [localPreviewUrl]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace(
        `/login?next=${encodeURIComponent(`/owner/venues/${params.id}/spaces/${params.spaceId}`)}`
      );
      return;
    }
    if (!isOwnerRole) return;
    let active = true;
    if (!validIds) {
      void Promise.resolve().then(() => {
        if (!active) return;
        setNotFoundError(true);
        setLoading(false);
      });
      return () => {
        active = false;
      };
    }

    void Promise.resolve()
      .then(() => {
        if (!active) return;
        setLoading(true);
        setPageError(null);
        return loadStudio();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.status === 401) {
          router.replace(
            `/login?next=${encodeURIComponent(`/owner/venues/${params.id}/spaces/${params.spaceId}`)}`
          );
          return;
        }
        if (isForbiddenError(err)) {
          setForbidden(true);
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setNotFoundError(true);
          return;
        }
        setPageError(mapStudioErrorToPersian(err, "بارگذاری استودیوی فضا با خطا مواجه شد."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, user, isOwnerRole, validIds, params.id, params.spaceId, router, loadStudio]);

  const effectivePanoramaStatus = preview?.status ?? space?.panorama_status ?? null;
  useEffect(() => {
    if (effectivePanoramaStatus !== "UPLOADED" && effectivePanoramaStatus !== "PROCESSING") {
      return;
    }
    const timer = window.setInterval(() => {
      void getOwnerPanoramaPreview(spaceId)
        .then((nextPreview) => {
          setPreview(nextPreview);
        })
        .catch(() => {
          // Ignore transient polling errors cleanly
        });
    }, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }, [effectivePanoramaStatus, spaceId]);

  async function handleSaveSpace(e: React.FormEvent) {
    e.preventDefault();
    setSpaceError(null);
    setSpaceMessage(null);

    const cleanedName = spaceName.trim();
    if (!cleanedName) {
      setSpaceError("نام فضا نمی‌تواند خالی باشد.");
      return;
    }
    const parsedOrder = Number(spaceOrder.trim() || "0");
    if (!Number.isInteger(parsedOrder) || parsedOrder < 0) {
      setSpaceError("ترتیب نمایش باید عدد صحیح نامنفی باشد.");
      return;
    }

    setSavingSpace(true);
    try {
      const updated = await updateOwnerSpace(spaceId, {
        name: cleanedName,
        description: spaceDescription.trim(),
        display_order: parsedOrder,
        is_active: spaceActive,
      });
      setSpace(updated);
      setSpaceMessage("مشخصات فضا با موفقیت ذخیره شد.");
    } catch (err) {
      setSpaceError(mapStudioErrorToPersian(err, "ذخیره مشخصات فضا با خطا مواجه شد."));
    } finally {
      setSavingSpace(false);
    }
  }

  async function handleDeactivateSpace() {
    setSpaceError(null);
    setSpaceMessage(null);
    setSavingSpace(true);
    try {
      const updated = await deactivateOwnerSpace(spaceId);
      setSpace(updated);
      setSpaceActive(updated.is_active);
      setSpaceMessage("فضا غیرفعال شد.");
    } catch (err) {
      setSpaceError(mapStudioErrorToPersian(err, "غیرفعال‌سازی فضا با خطا مواجه شد."));
    } finally {
      setSavingSpace(false);
    }
  }

  async function handleDeleteSpace() {
    setSpaceError(null);
    setSpaceMessage(null);
    setSavingSpace(true);
    try {
      const result = await deleteOwnerSpace(spaceId);
      if (result) {
        setSpace(result);
        setSpaceActive(result.is_active);
        setSpaceMessage("به دلیل وجود تصویر یا میز، فضا غیرفعال شد.");
      } else {
        router.push(`/owner/venues/${venueId}`);
      }
    } catch (err) {
      setSpaceError(mapStudioErrorToPersian(err, "حذف فضا با خطا مواجه شد."));
    } finally {
      setSavingSpace(false);
    }
  }

  async function handleUploadPanorama(e: React.FormEvent) {
    e.preventDefault();
    setUploadError(null);
    setUploadMessage(null);
    if (!selectedFile) {
      setUploadError("ابتدا یک فایل تصویر ۳۶۰ درجه انتخاب کنید.");
      return;
    }

    setUploadingPanorama(true);
    try {
      const res = await uploadSpacePanorama(spaceId, selectedFile);
      setUploadMessage(
        `تصویر با موفقیت بارگذاری شد (وضعیت: ${getPanoramaStatusLabel(res.status)}).`
      );
      const nextPreview = await getOwnerPanoramaPreview(spaceId);
      setPreview(nextPreview);
    } catch (err) {
      setUploadError(mapStudioErrorToPersian(err, "بارگذاری تصویر ۳۶۰ با خطا مواجه شد."));
    } finally {
      setUploadingPanorama(false);
    }
  }

  async function handleCreatePin(e: React.FormEvent) {
    e.preventDefault();
    setPinError(null);
    setPinSuccess(null);

    const tableNumber = newPinNumber.trim();
    const capacity = Number(newPinCapacity.trim());
    const fee = Number(newPinFee.trim());
    const pitch = Number(newPinPitch.trim());
    const yaw = Number(newPinYaw.trim());

    if (!tableNumber) {
      setPinError("شماره میز الزامی است.");
      return;
    }
    if (!Number.isInteger(capacity) || capacity <= 0) {
      setPinError("ظرفیت میز باید عدد صحیح بزرگ‌تر از صفر باشد.");
      return;
    }
    if (!Number.isInteger(fee) || fee < 0) {
      setPinError("هزینه رزرو باید عدد صحیح نامنفی (تومان) باشد.");
      return;
    }
    if (!Number.isFinite(pitch) || pitch < -90 || pitch > 90) {
      setPinError("مقدار pitch باید بین ۹۰- تا ۹۰+ باشد.");
      return;
    }
    if (!Number.isFinite(yaw) || yaw < -180 || yaw > 180) {
      setPinError("مقدار yaw باید بین ۱۸۰- تا ۱۸۰+ باشد.");
      return;
    }

    setCreatingPin(true);
    try {
      const created = await createSpaceTablePin(spaceId, {
        table_number: tableNumber,
        capacity,
        reservation_fee_toman: fee,
        pitch,
        yaw,
        panorama_image_id: preview?.panorama_image_id ?? undefined,
        description: newPinDescription.trim(),
        is_smoking: newPinSmoking,
        is_active: newPinActive,
      });
      setPreview((prev) =>
        prev ? { ...prev, pins: [...prev.pins, created] } : prev
      );
      setNewPinNumber("");
      setNewPinDescription("");
      setPickedCoords(null);
      setPinSuccess(`میز «${created.table_number}» با موفقیت ثبت شد.`);
    } catch (err) {
      setPinError(mapStudioErrorToPersian(err, "ثبت میز جدید با خطا مواجه شد."));
    } finally {
      setCreatingPin(false);
    }
  }

  async function handleDeactivatePin(pin: TablePinOut) {
    setPinError(null);
    setPinSuccess(null);
    setMutatingPinId(pin.id);
    try {
      const updated = await deactivateTablePin(pin.id);
      setPreview((prev) =>
        prev
          ? { ...prev, pins: prev.pins.map((item) => (item.id === pin.id ? updated : item)) }
          : prev
      );
      setPinSuccess(`میز «${pin.table_number}» غیرفعال شد.`);
    } catch (err) {
      setPinError(mapStudioErrorToPersian(err, "غیرفعال‌سازی میز با خطا مواجه شد."));
    } finally {
      setMutatingPinId(null);
    }
  }

  async function handleDeletePin(pin: TablePinOut) {
    setPinError(null);
    setPinSuccess(null);
    setMutatingPinId(pin.id);
    try {
      await deleteTablePin(pin.id);
      setPreview((prev) =>
        prev ? { ...prev, pins: prev.pins.filter((item) => item.id !== pin.id) } : prev
      );
      setPinSuccess(`میز «${pin.table_number}» حذف شد.`);
    } catch (err) {
      setPinError(mapStudioErrorToPersian(err, "حذف میز با خطا مواجه شد."));
    } finally {
      setMutatingPinId(null);
    }
  }

  if (authLoading || (!user && !authLoading)) {
    return (
      <Card className="bg-secondary-background p-6 text-sm font-heading">
        در حال بررسی دسترسی...
      </Card>
    );
  }

  if (!isOwnerRole || forbidden) {
    return <OwnerForbidden />;
  }

  if (notFoundError) {
    return (
      <Card className="mx-auto max-w-lg bg-secondary-background">
        <CardHeader>
          <CardTitle className="text-lg">فضای مورد نظر یافت نشد</CardTitle>
        </CardHeader>
        <CardContent>
          <Link
            href={Number.isInteger(venueId) && venueId > 0 ? `/owner/venues/${venueId}` : "/owner"}
            className={buttonVariants({ variant: "default" })}
          >
            بازگشت به داشبورد مجموعه
          </Link>
        </CardContent>
      </Card>
    );
  }

  if (loading || !space) {
    return (
      <Card className="bg-secondary-background p-6 text-sm font-heading">
        در حال بارگذاری استودیوی فضا و پانوراما...
      </Card>
    );
  }

  if (pageError) {
    return (
      <Alert className="bg-red-100 text-red-950">
        <AlertDescription>{pageError}</AlertDescription>
      </Alert>
    );
  }

  const viewerImageUrl = preview?.image_url || localPreviewUrl;
  const pins = preview?.pins ?? [];

  const parsedPitch = Number(newPinPitch);
  const parsedYaw = Number(newPinYaw);
  const livePreviewCoords =
    newPinPitch.trim() !== "" &&
    newPinYaw.trim() !== "" &&
    Number.isFinite(parsedPitch) &&
    Number.isFinite(parsedYaw) &&
    parsedPitch >= -90 &&
    parsedPitch <= 90 &&
    parsedYaw >= -180 &&
    parsedYaw <= 180
      ? { pitch: parsedPitch, yaw: parsedYaw }
      : pickedCoords;

  return (
    <section className="space-y-8">
      <nav
        aria-label="مسیر صفحه"
        className="flex flex-wrap items-center gap-1.5 rounded-base border-2 border-border bg-secondary-background px-4 py-2.5 text-xs font-heading shadow-shadow"
      >
        <Link href="/owner" className="underline hover:opacity-75">
          پنل کافه‌دار
        </Link>
        <span className="text-foreground/60">/</span>
        <Link href={`/owner/venues/${venueId}`} className="underline hover:opacity-75">
          داشبورد مجموعه
        </Link>
        <span className="text-foreground/60">/</span>
        <span>{space.name}</span>
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-heading">
            <Compass className="size-5" strokeWidth={1.5} />
            استودیوی فضا: {space.name}
          </h1>
          <p className="text-sm text-foreground/80">
            مدیریت مشخصات فضا، بارگذاری تصویر ۳۶۰ درجه و جانمایی پین‌های میز
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/owner/venues/${venueId}`}
            className={buttonVariants({ variant: "neutral", size: "sm" })}
          >
            بازگشت به داشبورد مجموعه
          </Link>
          <Link href="/owner" className={buttonVariants({ variant: "neutral", size: "sm" })}>
            مجموعه‌های من
          </Link>
        </div>
      </div>

      {/* 1. Space metadata */}
      <Card className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
          <div>
            <CardTitle className="text-lg">مشخصات فضا</CardTitle>
            <CardDescription>ویرایش نام، ترتیب نمایش و وضعیت فعال‌بودن فضا</CardDescription>
          </div>
          <Badge variant={space.is_active ? "default" : "neutral"}>
            {space.is_active ? "فعال" : "غیرفعال"}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={(e) => void handleSaveSpace(e)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="studio-space-name">نام فضا</Label>
                <Input
                  id="studio-space-name"
                  value={spaceName}
                  onChange={(e) => setSpaceName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="studio-space-order">ترتیب نمایش</Label>
                <Input
                  id="studio-space-order"
                  type="number"
                  min={0}
                  value={spaceOrder}
                  onChange={(e) => setSpaceOrder(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="studio-space-active">وضعیت فضا</Label>
                <Select
                  value={spaceActive ? "true" : "false"}
                  onValueChange={(value) => setSpaceActive(value === "true")}
                >
                  <SelectTrigger id="studio-space-active" aria-label="وضعیت فضا" className="w-full">
                    <SelectValue>{spaceActive ? "فعال" : "غیرفعال"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">فعال</SelectItem>
                    <SelectItem value="false">غیرفعال</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="studio-space-desc">توضیحات فضا</Label>
              <Textarea
                id="studio-space-desc"
                rows={2}
                value={spaceDescription}
                onChange={(e) => setSpaceDescription(e.target.value)}
              />
            </div>

            {spaceError ? (
              <Alert className="bg-red-100 text-xs text-red-950">
                <AlertDescription>{spaceError}</AlertDescription>
              </Alert>
            ) : null}
            {spaceMessage ? (
              <Alert role="status" className="bg-main/30 text-xs">
                <AlertDescription>{spaceMessage}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" size="sm" disabled={savingSpace}>
                {savingSpace ? "در حال ذخیره..." : "ذخیره مشخصات فضا"}
              </Button>
              {space.is_active ? (
                <Button
                  type="button"
                  variant="neutral"
                  size="sm"
                  disabled={savingSpace}
                  onClick={() => void handleDeactivateSpace()}
                >
                  غیرفعال‌سازی فضا
                </Button>
              ) : null}
              <Button
                type="button"
                variant="neutral"
                size="sm"
                disabled={savingSpace}
                className="bg-red-100 text-red-950"
                onClick={() => void handleDeleteSpace()}
              >
                <Trash2 className="size-3.5" />
                حذف / غیرفعال‌سازی فضا
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* 2. 360 Panorama Upload */}
      <Card className="bg-secondary-background">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 sm:flex-row">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ImagePlus className="size-5" />
              بارگذاری تصویر پانوراما ۳۶۰ درجه
            </CardTitle>
            <CardDescription>
              فرمت‌های مجاز: JPEG، PNG یا WebP به‌صورت equirectangular (حداکثر ۲۰ مگابایت)
            </CardDescription>
          </div>
          <Badge
            variant="default"
            className={
              effectivePanoramaStatus === "READY"
                ? "bg-main text-main-foreground"
                : effectivePanoramaStatus === "FAILED"
                  ? "bg-red-200 text-red-950"
                  : "bg-amber-300 text-foreground"
            }
          >
            {getPanoramaStatusLabel(effectivePanoramaStatus)}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          <form
            onSubmit={(e) => void handleUploadPanorama(e)}
            className="flex flex-wrap items-end gap-3"
          >
            <div className="space-y-1.5">
              <Label htmlFor="panorama-file-input">انتخاب فایل ۳۶۰ درجه</Label>
              <Input
                id="panorama-file-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  setUploadError(null);
                  setLocalPreviewUrl((prev) => {
                    if (prev) URL.revokeObjectURL(prev);
                    return file ? URL.createObjectURL(file) : null;
                  });
                }}
              />
            </div>

            <Button type="submit" size="sm" disabled={uploadingPanorama || !selectedFile}>
              {uploadingPanorama ? "در حال بارگذاری..." : "آپلود و پردازش تصویر ۳۶۰"}
            </Button>

            <Button
              type="button"
              variant="neutral"
              size="sm"
              onClick={() => void getOwnerPanoramaPreview(spaceId).then(setPreview)}
            >
              بررسی مجدد وضعیت
            </Button>
          </form>

          {effectivePanoramaStatus === "UPLOADED" || effectivePanoramaStatus === "PROCESSING" ? (
            <Alert className="bg-amber-100 text-xs text-amber-950">
              <AlertDescription>
                تصویر در صف پردازش و تبدیل به WebP قرار دارد؛ وضعیت به‌صورت خودکار به‌روزرسانی می‌شود.
              </AlertDescription>
            </Alert>
          ) : null}

          {uploadError ? (
            <Alert className="bg-red-100 text-xs text-red-950">
              <AlertDescription>{uploadError}</AlertDescription>
            </Alert>
          ) : null}
          {uploadMessage ? (
            <Alert role="status" className="bg-main/30 text-xs">
              <AlertDescription>{uploadMessage}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      {/* 3. Interactive 360 Picker + Pin Studio */}
      <Card className="bg-secondary-background">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <MapPin className="size-5" />
            جانمایی و مدیریت پین‌های میز
          </CardTitle>
          <CardDescription>
            برای ثبت پین جدید، روی موقعیت میز در نمای ۳۶۰ درجه کلیک کنید تا مختصات pitch و yaw پر شود، یا مختصات را دستی وارد کنید.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {viewerImageUrl ? (
            <div className="space-y-2">
              <OwnerPanoramaPicker
                imageUrl={viewerImageUrl}
                pins={pins}
                pickedCoords={livePreviewCoords}
                onPickCoords={(coords) => {
                  setPickedCoords(coords);
                  setNewPinPitch(String(coords.pitch));
                  setNewPinYaw(String(coords.yaw));
                }}
              />
              {livePreviewCoords ? (
                <p className="text-[13px] font-heading tabular-nums text-foreground/80">
                  مختصات انتخاب‌شده:{" "}
                  <bdi dir="ltr">
                    pitch={livePreviewCoords.pitch}, yaw={livePreviewCoords.yaw}
                  </bdi>
                </p>
              ) : null}
            </div>
          ) : (
            <Alert className="bg-background text-xs">
              <AlertDescription>
                هنوز تصویر آماده ۳۶۰ درجه برای این فضا بارگذاری نشده است. می‌توانید ابتدا تصویر را آپلود کنید یا مختصات پین را دستی ثبت نمایید.
              </AlertDescription>
            </Alert>
          )}

          {/* Create Pin Form */}
          <form
            onSubmit={(e) => void handleCreatePin(e)}
            className="space-y-4 rounded-base border-2 border-border bg-background p-4"
          >
            <div className="flex items-center gap-2 text-sm font-heading">
              <Plus className="size-4" />
              افزودن میز جدید
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="new-pin-number" className="text-xs">
                  شماره میز
                </Label>
                <Input
                  id="new-pin-number"
                  value={newPinNumber}
                  onChange={(e) => setNewPinNumber(e.target.value)}
                  placeholder="مثلاً T-01"
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-pin-capacity" className="text-xs">
                  ظرفیت (نفر)
                </Label>
                <Input
                  id="new-pin-capacity"
                  type="number"
                  min={1}
                  value={newPinCapacity}
                  onChange={(e) => setNewPinCapacity(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-pin-fee" className="text-xs">
                  هزینه رزرو آنلاین (تومان)
                </Label>
                <Input
                  id="new-pin-fee"
                  type="number"
                  min={0}
                  step={1000}
                  value={newPinFee}
                  onChange={(e) => setNewPinFee(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-pin-smoking" className="text-xs">
                  وضعیت دخانیات
                </Label>
                <Select
                  value={newPinSmoking ? "true" : "false"}
                  onValueChange={(val) => setNewPinSmoking(val === "true")}
                >
                  <SelectTrigger id="new-pin-smoking" aria-label="وضعیت دخانیات میز" className="w-full">
                    <SelectValue>{smokingStatusLabel(newPinSmoking)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="false">ممنوع</SelectItem>
                    <SelectItem value="true">آزاد</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-pin-pitch" className="text-xs">
                  مختصات Pitch (-90 تا 90)
                </Label>
                <Input
                  id="new-pin-pitch"
                  dir="ltr"
                  type="number"
                  step="0.01"
                  min={-90}
                  max={90}
                  value={newPinPitch}
                  onChange={(e) => {
                    setPickedCoords(null);
                    setNewPinPitch(e.target.value);
                  }}
                  className="text-end tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-pin-yaw" className="text-xs">
                  مختصات Yaw (-180 تا 180)
                </Label>
                <Input
                  id="new-pin-yaw"
                  dir="ltr"
                  type="number"
                  step="0.01"
                  min={-180}
                  max={180}
                  value={newPinYaw}
                  onChange={(e) => {
                    setPickedCoords(null);
                    setNewPinYaw(e.target.value);
                  }}
                  className="text-end tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-pin-active" className="text-xs">
                  وضعیت اولیه میز
                </Label>
                <Select
                  value={newPinActive ? "true" : "false"}
                  onValueChange={(val) => setNewPinActive(val === "true")}
                >
                  <SelectTrigger id="new-pin-active" aria-label="وضعیت اولیه میز" className="w-full">
                    <SelectValue>{newPinActive ? "فعال" : "غیرفعال"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">فعال</SelectItem>
                    <SelectItem value="false">غیرفعال</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="new-pin-desc" className="text-xs">
                  توضیحات میز (اختیاری)
                </Label>
                <Input
                  id="new-pin-desc"
                  value={newPinDescription}
                  onChange={(e) => setNewPinDescription(e.target.value)}
                  placeholder="کنار پنجره / پریز برق"
                />
              </div>
            </div>

            {pinError ? (
              <Alert className="bg-red-100 text-xs text-red-950">
                <AlertDescription>{pinError}</AlertDescription>
              </Alert>
            ) : null}
            {pinSuccess ? (
              <Alert role="status" className="bg-main/30 text-xs">
                <AlertDescription>{pinSuccess}</AlertDescription>
              </Alert>
            ) : null}

            <Button type="submit" size="sm" disabled={creatingPin}>
              {creatingPin ? "در حال ثبت..." : "ثبت میز جدید"}
            </Button>
          </form>

          {/* Existing Space Pins List */}
          {pins.length === 0 ? (
            <p className="text-sm text-foreground/75">هنوز میزی در این فضا ثبت نشده است.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-main/25">
                  <TableHead>شماره میز</TableHead>
                  <TableHead>ظرفیت</TableHead>
                  <TableHead>هزینه رزرو</TableHead>
                  <TableHead>مختصات (Pitch / Yaw)</TableHead>
                  <TableHead>دخانیات</TableHead>
                  <TableHead>وضعیت</TableHead>
                  <TableHead>عملیات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pins.map((pin) => {
                  const busy = mutatingPinId === pin.id;
                  return (
                    <TableRow key={pin.id} className="bg-secondary-background">
                      <TableCell className="font-heading">{pin.table_number}</TableCell>
                      <TableCell className="tabular-nums">{pin.capacity} نفر</TableCell>
                      <TableCell className="font-heading tabular-nums">
                        {formatToman(pin.reservation_fee_toman)}
                      </TableCell>
                      <TableCell className="font-mono text-[13px] tabular-nums">
                        {pin.pitch !== null && pin.yaw !== null ? (
                          <bdi dir="ltr">
                            {pin.pitch}, {pin.yaw}
                          </bdi>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>{smokingStatusLabel(pin.is_smoking)}</TableCell>
                      <TableCell>
                        <Badge variant={pin.is_active ? "default" : "neutral"}>
                          {pin.is_active ? "فعال" : "غیرفعال"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          {pin.is_active ? (
                            <Button
                              type="button"
                              variant="neutral"
                              size="xs"
                              disabled={busy}
                              onClick={() => void handleDeactivatePin(pin)}
                            >
                              غیرفعال‌سازی
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="neutral"
                            size="xs"
                            disabled={busy}
                            className="bg-red-100 text-red-950"
                            onClick={() => void handleDeletePin(pin)}
                          >
                            حذف
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
