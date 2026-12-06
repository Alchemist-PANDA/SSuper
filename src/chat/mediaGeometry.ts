export type MediaGeometryType = "image" | "album" | "video" | "document";

export interface MediaGeometryInput {
  intrinsicWidth?: number | null;
  intrinsicHeight?: number | null;
  availableWidth: number;
  viewportWidth: number;
  mediaType: MediaGeometryType;
  maxHeight?: number;
  grouped?: boolean;
}

export interface MediaGeometryResult {
  width: number;
  height: number;
  aspectRatio: number;
  maxWidth: number;
}

/**
 * Computes deterministic, aspect-ratio-preserving chat media bubble dimensions.
 * - Desktop (>= 768px): target max width 480px, max height 480px (420px grouped, 360px video)
 * - Mobile (< 768px): 86% of conversation/viewport width without overflow
 * - Never upscales beyond intrinsic dimensions when known
 */
export function computeMediaGeometry(input: MediaGeometryInput): MediaGeometryResult {
  const safeViewport = Math.max(240, Math.round(input.viewportWidth || 1024));
  const safeAvailable = Math.max(200, Math.round(input.availableWidth || safeViewport));
  const isMobile = safeViewport < 768;

  const defaultMaxW = isMobile
    ? Math.min(safeAvailable, Math.round(safeViewport * 0.86))
    : Math.min(safeAvailable, 480);

  const defaultMaxH =
    input.maxHeight ??
    (input.mediaType === "video"
      ? isMobile
        ? 300
        : 360
      : input.grouped
        ? isMobile
          ? 360
          : 440
        : isMobile
          ? Math.round(safeViewport * 1.1)
          : 480);

  const hasIntrinsic =
    typeof input.intrinsicWidth === "number" &&
    typeof input.intrinsicHeight === "number" &&
    input.intrinsicWidth > 0 &&
    input.intrinsicHeight > 0;

  const baseW = hasIntrinsic ? input.intrinsicWidth! : input.mediaType === "video" ? 1600 : 1200;
  const baseH = hasIntrinsic ? input.intrinsicHeight! : input.mediaType === "video" ? 900 : 900;

  // Never upscale beyond intrinsic dimensions when known
  const capW = hasIntrinsic ? Math.min(defaultMaxW, baseW) : defaultMaxW;
  const capH = hasIntrinsic ? Math.min(defaultMaxH, baseH) : defaultMaxH;

  const scale = Math.min(capW / baseW, capH / baseH);
  const width = Math.max(160, Math.round(baseW * scale));
  const height = Math.max(110, Math.round(baseH * scale));
  const aspectRatio = Number((width / height).toFixed(4));

  return {
    width,
    height,
    aspectRatio,
    maxWidth: defaultMaxW,
  };
}
