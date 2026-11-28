"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "pannellum/build/pannellum.css";

import { Alert, AlertDescription } from "@/components/ui/alert";
import type { TablePinOut } from "@/lib/api";
import { formatToman } from "@/lib/panorama";
import type { PannellumHotspotConfig, PannellumViewerInstance } from "@/types/pannellum";

export interface OwnerPanoramaPickerProps {
  imageUrl: string;
  pins: TablePinOut[];
  pickedCoords: { pitch: number; yaw: number } | null;
  onPickCoords: (coords: { pitch: number; yaw: number }) => void;
  onSelectPin?: (pin: TablePinOut) => void;
}

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalizeYaw(yaw: number): number {
  let y = yaw;
  while (y > 180) y -= 360;
  while (y < -180) y += 360;
  return y;
}

export default function OwnerPanoramaPicker({
  imageUrl,
  pins,
  pickedCoords,
  onPickCoords,
  onSelectPin,
}: OwnerPanoramaPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<PannellumViewerInstance | null>(null);
  const hotspotIdsRef = useRef<string[]>([]);
  const onPickCoordsRef = useRef(onPickCoords);
  const onSelectPinRef = useRef(onSelectPin);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);

  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{ url: string; message: string } | null>(null);

  const webglSupported = useMemo(() => isWebGLAvailable(), []);
  const loadError = errorState?.url === imageUrl ? errorState.message : null;
  const loading = webglSupported && loadedUrl !== imageUrl && loadError === null;

  useEffect(() => {
    onPickCoordsRef.current = onPickCoords;
  }, [onPickCoords]);

  useEffect(() => {
    onSelectPinRef.current = onSelectPin;
  }, [onSelectPin]);

  const placedPins = useMemo(
    () => pins.filter((p) => p.pitch !== null && p.yaw !== null),
    [pins]
  );

  const buildHotSpots = useCallback(
    (pinList: TablePinOut[], preview: { pitch: number; yaw: number } | null): PannellumHotspotConfig[] => {
      const list: PannellumHotspotConfig[] = pinList.map((pin) => ({
        id: `owner-pin-${pin.id}`,
        pitch: pin.pitch as number,
        yaw: pin.yaw as number,
        cssClass: "mizban-pin-hotspot",
        createTooltipFunc: (hotSpotDiv: HTMLElement) => {
          hotSpotDiv.style.pointerEvents = "auto";
          hotSpotDiv.style.width = "14px";
          hotSpotDiv.style.height = "14px";
          hotSpotDiv.innerHTML = "";

          const wrapper = document.createElement("div");
          wrapper.className = "relative flex h-3.5 w-3.5 items-center justify-center";

          const dot = document.createElement("span");
          dot.className = `block h-3.5 w-3.5 rounded-full border-2 border-black shadow-[0_0_0_2px_rgba(255,255,255,0.85)] ${
            pin.is_active ? "bg-secondary-background" : "bg-stone-300"
          }`;
          wrapper.appendChild(dot);

          const stem = document.createElement("span");
          stem.className =
            "pointer-events-none absolute bottom-3 left-1/2 h-3 w-[2px] -translate-x-1/2 bg-black";
          wrapper.appendChild(stem);

          const pillWrap = document.createElement("div");
          pillWrap.className = "absolute bottom-6 left-1/2 -translate-x-1/2";

          const btn = document.createElement("button");
          btn.type = "button";
          btn.dir = "rtl";
          btn.className = `flex items-center gap-1.5 whitespace-nowrap rounded-base border-2 border-border px-2.5 py-1 text-xs font-heading shadow-[3px_3px_0px_0px_#000] transition duration-150 ease-out hover:-translate-y-0.5 active:translate-y-0 active:shadow-none ${
            pin.is_active
              ? "bg-secondary-background text-foreground hover:bg-main/20"
              : "bg-stone-200 text-foreground/70"
          }`;
          btn.textContent = `${pin.table_number} • ${formatToman(pin.reservation_fee_toman)}`;
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            onSelectPinRef.current?.(pin);
          });
          pillWrap.appendChild(btn);
          wrapper.appendChild(pillWrap);

          hotSpotDiv.appendChild(wrapper);
        },
      }));

      if (preview) {
        list.push({
          id: "owner-picked-preview",
          pitch: preview.pitch,
          yaw: preview.yaw,
          cssClass: "mizban-pin-hotspot mizban-preview-hotspot",
          createTooltipFunc: (hotSpotDiv: HTMLElement) => {
            hotSpotDiv.style.pointerEvents = "none";
            hotSpotDiv.style.width = "18px";
            hotSpotDiv.style.height = "18px";
            hotSpotDiv.innerHTML = "";

            const wrapper = document.createElement("div");
            wrapper.className = "relative flex h-[18px] w-[18px] items-center justify-center";

            const pulse = document.createElement("span");
            pulse.className =
              "absolute inset-0 animate-ping rounded-full bg-main opacity-75";
            wrapper.appendChild(pulse);

            const dot = document.createElement("span");
            dot.className =
              "relative block h-4 w-4 rounded-full border-2 border-black bg-main shadow-[0_0_0_2px_rgba(255,255,255,0.9)]";
            wrapper.appendChild(dot);

            const stem = document.createElement("span");
            stem.className =
              "pointer-events-none absolute bottom-4 left-1/2 h-3.5 w-[2px] -translate-x-1/2 bg-black";
            wrapper.appendChild(stem);

            const label = document.createElement("span");
            label.dir = "rtl";
            label.className =
              "absolute bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-base border-2 border-border bg-main px-2.5 py-1 text-xs font-heading text-main-foreground shadow-[3px_3px_0px_0px_#000]";
            label.textContent = "موقعیت جدید";
            wrapper.appendChild(label);

            hotSpotDiv.appendChild(wrapper);
          },
        });
      }

      return list;
    },
    []
  );

  // Store latest build args in refs so initial mount & sync stay consistent without destroying viewer
  const latestHotSpotsRef = useRef<PannellumHotspotConfig[]>([]);
  latestHotSpotsRef.current = buildHotSpots(placedPins, pickedCoords);

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container || !webglSupported || !imageUrl) return;

    async function initViewer() {
      try {
        await import("pannellum/build/pannellum.js");
        if (cancelled || !container || !window.pannellum) return;

        viewerRef.current?.destroy();
        hotspotIdsRef.current = [];

        const initialHotSpots = latestHotSpotsRef.current;
        hotspotIdsRef.current = initialHotSpots
          .map((h) => h.id)
          .filter((id): id is string => Boolean(id));

        const viewer = window.pannellum.viewer(container, {
          type: "equirectangular",
          panorama: imageUrl,
          autoLoad: true,
          showControls: true,
          compass: false,
          hfov: 100,
          minHfov: 50,
          maxHfov: 120,
          hotSpots: initialHotSpots,
        });

        viewer.on("load", () => {
          if (!cancelled) {
            setLoadedUrl(imageUrl);
            setErrorState(null);
          }
        });

        viewer.on("error", () => {
          if (!cancelled) {
            setErrorState({
              url: imageUrl,
              message: "بارگذاری پیش‌نمایش ۳۶۰ درجه با خطا مواجه شد.",
            });
          }
        });

        viewerRef.current = viewer;
      } catch {
        if (!cancelled) {
          setErrorState({
            url: imageUrl,
            message: "راه‌اندازی نمایشگر ۳۶۰ درجه با خطا مواجه شد.",
          });
        }
      }
    }

    void initViewer();

    return () => {
      cancelled = true;
      viewerRef.current?.destroy();
      viewerRef.current = null;
      hotspotIdsRef.current = [];
    };
  }, [imageUrl, webglSupported]);

  // Incrementally update hotspots without resetting camera yaw/pitch/hfov
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !viewer.addHotSpot || !viewer.removeHotSpot || loadedUrl !== imageUrl) {
      return;
    }

    for (const id of hotspotIdsRef.current) {
      try {
        viewer.removeHotSpot(id);
      } catch {
        // Ignore if already removed
      }
    }

    const nextHotSpots = buildHotSpots(placedPins, pickedCoords);
    hotspotIdsRef.current = nextHotSpots
      .map((h) => h.id)
      .filter((id): id is string => Boolean(id));

    for (const hs of nextHotSpots) {
      viewer.addHotSpot(hs);
    }
  }, [placedPins, pickedCoords, loadedUrl, imageUrl, buildHotSpots]);

  if (!webglSupported) {
    return (
      <Alert className="bg-amber-100 p-4 text-xs text-amber-950">
        <AlertDescription>
          مرورگر شما از WebGL پشتیبانی نمی‌کند؛ می‌توانید مختصات pitch و yaw را به‌صورت دستی وارد کنید.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div
      dir="ltr"
      className="relative h-80 w-full overflow-hidden rounded-base border-2 border-border bg-stone-900 shadow-shadow md:h-[420px]"
    >
      <div
        ref={containerRef}
        className="h-full w-full cursor-crosshair"
        onPointerDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest(".mizban-pin-hotspot") || target?.closest(".pnlm-controls-container")) {
            pointerDownRef.current = null;
            return;
          }
          pointerDownRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const down = pointerDownRef.current;
          pointerDownRef.current = null;
          const target = e.target as HTMLElement | null;
          if (target?.closest(".mizban-pin-hotspot") || target?.closest(".pnlm-controls-container")) {
            return;
          }
          if (!down || !viewerRef.current?.mouseEventToCoords) return;
          const dx = Math.abs(e.clientX - down.x);
          const dy = Math.abs(e.clientY - down.y);
          if (dx > 6 || dy > 6) return;
          const coords = viewerRef.current.mouseEventToCoords(e.nativeEvent as MouseEvent);
          if (
            Array.isArray(coords) &&
            coords.length === 2 &&
            Number.isFinite(coords[0]) &&
            Number.isFinite(coords[1])
          ) {
            onPickCoordsRef.current({
              pitch: Number(clamp(coords[0], -90, 90).toFixed(2)),
              yaw: Number(normalizeYaw(coords[1]).toFixed(2)),
            });
          }
        }}
      />
      {loading ? (
        <div
          dir="rtl"
          className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 text-sm font-heading text-white"
        >
          در حال بارگذاری پیش‌نمایش ۳۶۰ درجه...
        </div>
      ) : null}
      {loadError ? (
        <div
          dir="rtl"
          className="absolute inset-0 flex items-center justify-center bg-red-100 p-4 text-center text-sm font-heading text-red-950"
        >
          {loadError}
        </div>
      ) : null}
    </div>
  );
}
