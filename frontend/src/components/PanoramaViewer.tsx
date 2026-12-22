"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import "pannellum/build/pannellum.css";

import { Alert, AlertDescription } from "@/components/ui/alert";
import type { PublicTablePinOut } from "@/lib/api";
import {
  mapPinsToHotspots,
  PIN_STATUS_VISUALS,
  type PinAvailabilityStatus,
} from "@/lib/panorama";
import { cn } from "@/lib/utils";
import type { PannellumViewerInstance } from "@/types/pannellum";

export interface PanoramaViewerProps {
  imageUrl: string;
  pins: PublicTablePinOut[];
  selectedPinId: number | null;
  onSelectPin: (pin: PublicTablePinOut | null) => void;
  pinStatuses?: Record<number, PinAvailabilityStatus>;
  className?: string;
  fallback?: React.ReactNode;
}

const SVG_NS = "http://www.w3.org/2000/svg";

const MANAGED_BUTTON_CLASSES = [
  "bg-main",
  "text-main-foreground",
  "bg-secondary-background",
  "text-foreground",
  "border-border",
  "bg-emerald-100",
  "text-emerald-950",
  "border-emerald-900",
  "bg-amber-200",
  "text-amber-950",
  "border-amber-950",
  "bg-stone-200",
  "text-stone-800",
  "border-stone-700",
  "border-solid",
  "border-dashed",
  "border-dotted",
  "scale-105",
  "ring-4",
  "ring-black",
];

const MANAGED_DOT_CLASSES = [
  "bg-main",
  "bg-secondary-background",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-stone-500",
  "scale-125",
];

function createPinStatusIconSvg(status: PinAvailabilityStatus): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.dataset.pinStatusIcon = status;
  svg.classList.add("shrink-0");

  if (status === "available") {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "M3.5 8.5L6.5 11.5L12.5 4.5");
    svg.appendChild(path);
  } else if (status === "reserved") {
    const body = document.createElementNS(SVG_NS, "rect");
    body.setAttribute("x", "3");
    body.setAttribute("y", "7");
    body.setAttribute("width", "10");
    body.setAttribute("height", "7");
    body.setAttribute("rx", "1.5");
    const shackle = document.createElementNS(SVG_NS, "path");
    shackle.setAttribute("d", "M5.5 7V5a2.5 2.5 0 0 1 5 0v2");
    svg.appendChild(body);
    svg.appendChild(shackle);
  } else {
    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("cx", "8");
    circle.setAttribute("cy", "8");
    circle.setAttribute("r", "5.5");
    const slash = document.createElementNS(SVG_NS, "path");
    slash.setAttribute("d", "M4.5 4.5L11.5 11.5");
    svg.appendChild(circle);
    svg.appendChild(slash);
  }

  return svg;
}

function applyPinButtonVisuals(
  btn: HTMLButtonElement,
  label: string,
  isSelected: boolean,
  status: PinAvailabilityStatus | undefined
): void {
  btn.setAttribute("aria-pressed", String(isSelected));
  btn.classList.remove(...MANAGED_BUTTON_CLASSES);

  const badge = btn.querySelector<HTMLElement>("[data-pin-status-badge-id]");

  if (status) {
    const meta = PIN_STATUS_VISUALS[status];
    btn.dataset.pinStatus = status;
    btn.setAttribute("aria-label", `میز ${label} — ${meta.label}`);
    btn.classList.add(...meta.pillClassName.split(" "), meta.borderStyleClass);
    if (isSelected) {
      btn.classList.add("scale-105", "ring-4", "ring-black");
    }

    if (badge) {
      badge.className = `inline-flex items-center gap-1 rounded-base border px-1.5 py-0.5 text-[11px] font-heading leading-none ${meta.badgeClassName} ${meta.borderStyleClass}`;
      badge.replaceChildren(createPinStatusIconSvg(status));
      const textSpan = document.createElement("span");
      textSpan.textContent = meta.label;
      badge.appendChild(textSpan);
    }
  } else {
    delete btn.dataset.pinStatus;
    btn.setAttribute("aria-label", `میز ${label}`);
    btn.classList.add("border-border", "border-solid");
    if (isSelected) {
      btn.classList.add("bg-main", "text-main-foreground", "scale-105", "ring-4", "ring-black");
    } else {
      btn.classList.add("bg-secondary-background", "text-foreground");
    }

    if (badge) {
      badge.className = "hidden";
      badge.replaceChildren();
    }
  }
}

function applyPinDotVisuals(
  dot: HTMLElement,
  isSelected: boolean,
  status: PinAvailabilityStatus | undefined
): void {
  dot.classList.remove(...MANAGED_DOT_CLASSES);
  if (status) {
    dot.classList.add(PIN_STATUS_VISUALS[status].dotClassName);
    if (isSelected) {
      dot.classList.add("scale-125");
    }
  } else if (isSelected) {
    dot.classList.add("bg-main", "scale-125");
  } else {
    dot.classList.add("bg-secondary-background");
  }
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

export default function PanoramaViewer({
  imageUrl,
  pins,
  selectedPinId,
  onSelectPin,
  pinStatuses,
  className,
  fallback,
}: PanoramaViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<PannellumViewerInstance | null>(null);
  const onSelectPinRef = useRef(onSelectPin);
  const selectedPinIdRef = useRef(selectedPinId);
  const pinStatusesRef = useRef(pinStatuses);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{ url: string; message: string } | null>(null);

  const webglSupported = useMemo(() => isWebGLAvailable(), []);
  const hotspots = useMemo(() => mapPinsToHotspots(pins), [pins]);
  const loadError = errorState?.url === imageUrl ? errorState.message : null;
  const loading = webglSupported && loadedUrl !== imageUrl && loadError === null;

  useEffect(() => {
    onSelectPinRef.current = onSelectPin;
  }, [onSelectPin]);

  useEffect(() => {
    selectedPinIdRef.current = selectedPinId;
  }, [selectedPinId]);

  useEffect(() => {
    pinStatusesRef.current = pinStatuses;
  }, [pinStatuses]);

  useEffect(() => {
    const buttons = containerRef.current?.querySelectorAll<HTMLButtonElement>("[data-pin-id]");
    buttons?.forEach((btn) => {
      const pinId = Number(btn.dataset.pinId);
      const label = btn.dataset.pinLabel ?? "";
      const isSelected = pinId === selectedPinId;
      const status = pinStatuses?.[pinId];
      applyPinButtonVisuals(btn, label, isSelected, status);
    });
    const dots = containerRef.current?.querySelectorAll<HTMLElement>("[data-pin-dot-id]");
    dots?.forEach((dot) => {
      const pinId = Number(dot.dataset.pinDotId);
      const isSelected = pinId === selectedPinId;
      const status = pinStatuses?.[pinId];
      applyPinDotVisuals(dot, isSelected, status);
    });
  }, [selectedPinId, pinStatuses, loadedUrl]);

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (!container || !webglSupported) return;

    async function initViewer() {
      try {
        await import("pannellum/build/pannellum.js");
        if (cancelled || !container || !window.pannellum) return;

        viewerRef.current?.destroy();
        viewerRef.current = null;

        const viewer = window.pannellum.viewer(container, {
          type: "equirectangular",
          panorama: imageUrl,
          autoLoad: true,
          showControls: true,
          compass: false,
          hfov: 95,
          minHfov: 50,
          maxHfov: 120,
          hotSpots: hotspots.map((hs, index) => ({
            id: hs.id,
            pitch: hs.pitch,
            yaw: hs.yaw,
            type: "info",
            createTooltipFunc: (hotSpotDiv: HTMLElement) => {
              hotSpotDiv.classList.add("mizban-pin-hotspot");
              hotSpotDiv.style.pointerEvents = "auto";
              hotSpotDiv.style.overflow = "visible";
              hotSpotDiv.style.width = "14px";
              hotSpotDiv.style.height = "14px";
              hotSpotDiv.innerHTML = "";

              const wrapper = document.createElement("div");
              wrapper.className = "relative flex h-3.5 w-3.5 items-center justify-center overflow-visible";

              const anchorDot = document.createElement("span");
              anchorDot.dataset.pinDotId = String(hs.pinId);
              anchorDot.className =
                "block h-3.5 w-3.5 rounded-full border-2 border-black bg-secondary-background shadow-[0_0_0_2px_rgba(255,255,255,0.85)] transition-transform duration-150";
              wrapper.appendChild(anchorDot);

              const stem = document.createElement("span");
              stem.className =
                "pointer-events-none absolute bottom-3 left-1/2 h-3 w-[2px] -translate-x-1/2 bg-black";
              wrapper.appendChild(stem);

              const pillWrap = document.createElement("div");
              pillWrap.className =
                "pointer-events-auto absolute bottom-6 left-1/2 -translate-x-1/2 flex flex-col items-center";

              const btn = document.createElement("button");
              btn.type = "button";
              btn.dir = "rtl";
              btn.dataset.pinId = String(hs.pinId);
              btn.dataset.pinLabel = hs.label;
              btn.className =
                "flex min-h-11 min-w-11 touch-manipulation items-center justify-center gap-1.5 whitespace-nowrap rounded-base border-2 border-border bg-secondary-background px-3 py-1.5 text-[13px] font-heading tabular-nums text-foreground shadow-[3px_3px_0px_0px_#000] transition-[transform,box-shadow,background-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:bg-main hover:text-main-foreground active:translate-y-0 active:shadow-none focus:outline-none";

              const indexChip = document.createElement("span");
              indexChip.className =
                "inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-black bg-background px-1 text-xs font-heading tabular-nums text-foreground";
              indexChip.textContent = String(index + 1);

              const labelSpan = document.createElement("span");
              labelSpan.textContent = hs.label;

              const statusBadge = document.createElement("span");
              statusBadge.dataset.pinStatusBadgeId = String(hs.pinId);
              statusBadge.className = "hidden";

              btn.appendChild(indexChip);
              btn.appendChild(labelSpan);
              btn.appendChild(statusBadge);

              const isSelected = hs.pinId === selectedPinIdRef.current;
              const status = pinStatusesRef.current?.[hs.pinId];
              applyPinButtonVisuals(btn, hs.label, isSelected, status);
              applyPinDotVisuals(anchorDot, isSelected, status);

              btn.addEventListener("click", (e) => {
                e.stopPropagation();
                onSelectPinRef.current(hs.pin);
              });

              pillWrap.appendChild(btn);
              wrapper.appendChild(pillWrap);
              hotSpotDiv.appendChild(wrapper);
            },
          })),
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
              message: "بارگذاری تصویر ۳۶۰ درجه با خطا مواجه شد.",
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
    };
  }, [imageUrl, hotspots, webglSupported]);

  if (!webglSupported) {
    if (fallback) {
      return <>{fallback}</>;
    }
    return (
      <Alert className="flex h-80 items-center justify-center bg-amber-100 p-6 text-center">
        <AlertDescription>
          مرورگر یا دستگاه شما از نمایشگر سه‌بعدی (WebGL) پشتیبانی نمی‌کند.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div
      dir="ltr"
      className={cn(
        "relative h-96 w-full overflow-hidden rounded-base border-2 border-border bg-black shadow-shadow sm:h-[480px]",
        className
      )}
      onPointerDown={(e) => {
        pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest(".mizban-pin-hotspot") || target?.closest(".pnlm-controls-container")) {
          return;
        }
        const start = pointerDownPosRef.current;
        if (!start) return;
        const dx = Math.abs(e.clientX - start.x);
        const dy = Math.abs(e.clientY - start.y);
        if (dx < 6 && dy < 6) {
          onSelectPin(null);
        }
      }}
    >
      <div ref={containerRef} className="h-full w-full" />

      {loading ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/75 text-sm font-heading text-white">
          در حال بارگذاری نمای ۳۶۰ درجه
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="absolute inset-0 flex items-center justify-center bg-black/90 p-6 text-center text-sm font-heading text-red-200"
        >
          {loadError}
        </div>
      ) : null}
    </div>
  );
}
