import React, { useEffect, useRef, useState } from "react";
import Lightbox from "yet-another-react-lightbox";
import Captions from "yet-another-react-lightbox/plugins/captions";
import Counter from "yet-another-react-lightbox/plugins/counter";
import Download from "yet-another-react-lightbox/plugins/download";
import Fullscreen from "yet-another-react-lightbox/plugins/fullscreen";
import Video from "yet-another-react-lightbox/plugins/video";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";
import "yet-another-react-lightbox/plugins/captions.css";
import "yet-another-react-lightbox/plugins/counter.css";
import {
  Play,
  DownloadSimple,
  FilePdf,
  FileText,
  ArrowSquareOut,
  ArrowClockwise,
  WarningCircle,
} from "@phosphor-icons/react";
import { computeMediaGeometry, type MediaGeometryType } from "./mediaGeometry";

export interface AlbumMediaItem {
  mediaId: string;
  url: string;
  thumbnailUrl?: string;
  caption?: string;
  tags?: string[];
  mimeType?: string;
  width?: number;
  height?: number;
  durationSec?: number | null;
}

export interface ViewerPayload {
  items: AlbumMediaItem[];
  initialIndex: number;
  propertyName?: string;
}

function formatBytes(bytes?: number): string | null {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(sec?: number | null): string | null {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return null;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function useMediaContainerGeometry(opts: {
  intrinsicWidth?: number | null;
  intrinsicHeight?: number | null;
  mediaType: MediaGeometryType;
  grouped?: boolean;
  maxHeight?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState<number>(() =>
    typeof window !== "undefined" ? Math.max(240, window.innerWidth - 40) : 480,
  );
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1024,
  );

  useEffect(() => {
    const update = () => {
      const vp = typeof window !== "undefined" ? window.innerWidth : 1024;
      setViewportWidth(vp);
      const parentWidth = containerRef.current?.parentElement?.clientWidth;
      if (parentWidth && parentWidth > 0) {
        setAvailableWidth(parentWidth);
      } else {
        setAvailableWidth(Math.max(240, vp - 40));
      }
    };
    update();

    const parent = containerRef.current?.parentElement;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && parent) {
      ro = new ResizeObserver(() => update());
      ro.observe(parent);
    }
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const geometry = computeMediaGeometry({
    intrinsicWidth: opts.intrinsicWidth,
    intrinsicHeight: opts.intrinsicHeight,
    availableWidth,
    viewportWidth,
    mediaType: opts.mediaType,
    grouped: opts.grouped,
    maxHeight: opts.maxHeight,
  });

  return { containerRef, geometry, viewportWidth };
}

export function ChatMediaLoadingState({ aspect = "4 / 3", label }: { aspect?: string; label?: string }) {
  return (
    <div
      aria-busy="true"
      aria-label={label || "Loading media"}
      style={{
        width: "100%",
        height: "100%",
        aspectRatio: aspect,
        background: "linear-gradient(110deg, #0f172a 8%, #1e293b 18%, #0f172a 33%)",
        backgroundSize: "200% 100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#94a3b8",
        fontSize: "12px",
      }}
    >
      {label || "Loading..."}
    </div>
  );
}

export function ChatImageBubble({
  item,
  propertyName,
  onOpenViewer,
}: {
  item: AlbumMediaItem;
  propertyName?: string;
  onOpenViewer: (payload: ViewerPayload) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(
    item.width && item.height ? { w: item.width, h: item.height } : null,
  );
  const imgRef = useRef<HTMLImageElement | null>(null);

  const src = item.thumbnailUrl || item.url;
  const altText = item.caption || (propertyName ? `${propertyName} photograph` : "Property photograph");

  const { containerRef, geometry } = useMediaContainerGeometry({
    intrinsicWidth: naturalSize?.w ?? item.width,
    intrinsicHeight: naturalSize?.h ?? item.height,
    mediaType: "image",
  });

  // Reset state cleanly when source changes and handle already-cached images
  useEffect(() => {
    setFailed(false);
    const el = imgRef.current;
    if (el && el.complete) {
      if (el.naturalWidth > 0) {
        setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
        setLoaded(true);
        return;
      }
    }
    setLoaded(false);

    const timer = window.setTimeout(() => {
      const current = imgRef.current;
      if (current && current.complete && current.naturalWidth > 0) {
        setNaturalSize({ w: current.naturalWidth, h: current.naturalHeight });
        setLoaded(true);
      } else if (!current || !current.complete || current.naturalWidth === 0) {
        setFailed(true);
      }
    }, 8000);

    return () => window.clearTimeout(timer);
  }, [src, retryKey]);

  return (
    <div
      ref={containerRef}
      className="wa-media-bubble wa-image-bubble"
      style={{
        width: `${geometry.width}px`,
        maxWidth: "100%",
        borderRadius: "14px",
        overflow: "hidden",
        background: "#0f172a",
        border: "1px solid rgba(148, 163, 184, 0.24)",
        boxShadow: "0 4px 16px rgba(2, 6, 23, 0.28)",
      }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          height: `${geometry.height}px`,
          background: "#020617",
          overflow: "hidden",
        }}
      >
        {!loaded && !failed && (
          <div style={{ position: "absolute", inset: 0, zIndex: 1 }}>
            <ChatMediaLoadingState aspect={`${geometry.width} / ${geometry.height}`} label="Loading image..." />
          </div>
        )}
        {failed ? (
          <div
            style={{
              height: "100%",
              padding: "24px 16px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              color: "#cbd5e1",
              fontSize: "12px",
              textAlign: "center",
            }}
          >
            <WarningCircle size={24} className="text-amber-400" />
            <span>Image unavailable</span>
            <button
              type="button"
              onClick={() => {
                setFailed(false);
                setLoaded(false);
                setRetryKey((k) => k + 1);
              }}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "4px",
                padding: "5px 12px",
                borderRadius: "999px",
                border: "1px solid rgba(148,163,184,0.35)",
                background: "rgba(30,41,59,0.85)",
                color: "#f8fafc",
                fontSize: "12px",
                cursor: "pointer",
              }}
            >
              <ArrowClockwise size={14} /> Retry
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onOpenViewer({ items: [item], initialIndex: 0, propertyName })}
            aria-label={`View full screen: ${altText}`}
            style={{
              display: "block",
              width: "100%",
              height: "100%",
              padding: 0,
              border: "none",
              background: "transparent",
              cursor: "zoom-in",
            }}
          >
            <img
              ref={imgRef}
              key={retryKey}
              src={src}
              alt={altText}
              loading="eager"
              decoding="async"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
                }
                setLoaded(true);
              }}
              onError={() => setFailed(true)}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
                opacity: loaded ? 1 : 0,
                transition: "opacity 160ms ease-out",
                background: "#020617",
              }}
            />
          </button>
        )}
        {loaded && !failed && (
          <a
            href={item.url}
            download={item.caption || "property-photo"}
            onClick={(e) => e.stopPropagation()}
            aria-label="Download image"
            title="Download image"
            style={{
              position: "absolute",
              top: "10px",
              right: "10px",
              width: "32px",
              height: "32px",
              borderRadius: "999px",
              background: "rgba(2, 6, 23, 0.68)",
              color: "#f8fafc",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              textDecoration: "none",
              backdropFilter: "blur(4px)",
            }}
          >
            <DownloadSimple size={16} />
          </a>
        )}
      </div>

      {(item.caption || propertyName) && (
        <div
          style={{
            padding: "8px 12px",
            fontSize: "12px",
            color: "#e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {item.caption || propertyName}
          </span>
          {item.caption && propertyName && item.caption !== propertyName && (
            <span style={{ fontSize: "11px", color: "#94a3b8", flexShrink: 0 }}>{propertyName}</span>
          )}
        </div>
      )}
    </div>
  );
}

export function ChatImageAlbum({
  items,
  propertyName,
  showPropertyLabel = false,
  onOpenViewer,
}: {
  items: AlbumMediaItem[];
  propertyName?: string;
  showPropertyLabel?: boolean;
  onOpenViewer: (payload: ViewerPayload) => void;
}) {
  if (items.length === 0) return null;
  if (items.length === 1) {
    return (
      <ChatImageBubble
        item={items[0]}
        propertyName={showPropertyLabel ? propertyName : undefined}
        onOpenViewer={onOpenViewer}
      />
    );
  }

  const { containerRef, geometry, viewportWidth } = useMediaContainerGeometry({
    intrinsicWidth: 1600,
    intrinsicHeight: 1200,
    mediaType: "album",
    grouped: true,
  });

  const visible = items.slice(0, 4);
  const extraCount = items.length - 4;
  const count = visible.length;
  const isMobile = viewportWidth < 768;

  const twoColHeight = isMobile ? Math.round(geometry.width * 0.62) : Math.round(geometry.width * 0.56);
  const threeRowHeight = isMobile ? Math.round(geometry.width * 0.42) : Math.round(geometry.width * 0.39);
  const fourRowHeight = isMobile ? Math.round(geometry.width * 0.44) : Math.round(geometry.width * 0.42);

  const gridStyle: React.CSSProperties =
    count === 2
      ? { display: "grid", gridTemplateColumns: "1fr 1fr", gridTemplateRows: `${twoColHeight}px`, gap: "3px" }
      : count === 3
        ? {
            display: "grid",
            gridTemplateColumns: "1.35fr 1fr",
            gridTemplateRows: `${threeRowHeight}px ${threeRowHeight}px`,
            gap: "3px",
          }
        : {
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gridTemplateRows: `${fourRowHeight}px ${fourRowHeight}px`,
            gap: "3px",
          };

  return (
    <div
      ref={containerRef}
      className="wa-media-bubble wa-album-bubble"
      style={{
        width: `${geometry.width}px`,
        maxWidth: "100%",
        borderRadius: "14px",
        overflow: "hidden",
        background: "#0f172a",
        border: "1px solid rgba(148, 163, 184, 0.24)",
        boxShadow: "0 4px 16px rgba(2, 6, 23, 0.28)",
      }}
    >
      <div style={gridStyle}>
        {visible.map((img, idx) => {
          const isThreeHero = count === 3 && idx === 0;
          const showOverlay = idx === 3 && extraCount > 0;

          return (
            <button
              key={img.mediaId || idx}
              type="button"
              onClick={() => onOpenViewer({ items, initialIndex: idx, propertyName })}
              aria-label={
                showOverlay
                  ? `View all ${items.length} photos of ${propertyName || "property"}`
                  : `View photo ${idx + 1} of ${items.length}: ${img.caption || propertyName || ""}`
              }
              style={{
                position: "relative",
                padding: 0,
                border: "none",
                background: "#020617",
                cursor: "pointer",
                overflow: "hidden",
                gridRow: isThreeHero ? "span 2" : undefined,
                height: "100%",
                width: "100%",
              }}
            >
              <img
                src={img.thumbnailUrl || img.url}
                alt={img.caption || `${propertyName || "Property"} ${idx + 1}`}
                loading="eager"
                decoding="async"
                style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
              />
              {showOverlay && (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: "rgba(2, 6, 23, 0.62)",
                    backdropFilter: "blur(2px)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#ffffff",
                    fontSize: "26px",
                    fontWeight: 700,
                    letterSpacing: "-0.02em",
                  }}
                >
                  +{extraCount}
                </div>
              )}
            </button>
          );
        })}
      </div>
      {showPropertyLabel && propertyName && (
        <div
          style={{
            padding: "8px 12px",
            fontSize: "12px",
            color: "#cbd5e1",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ fontWeight: 600 }}>{propertyName}</span>
          <span style={{ color: "#94a3b8" }}>{items.length} photos</span>
        </div>
      )}
    </div>
  );
}

export function ChatVideoBubble({
  url,
  posterUrl,
  caption,
  filename,
  propertyName,
  durationSec,
}: {
  url: string;
  posterUrl?: string;
  caption?: string;
  filename?: string;
  propertyName?: string;
  durationSec?: number | null;
}) {
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [knownDuration, setKnownDuration] = useState<number | null>(durationSec ?? null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hasRealPoster = Boolean(posterUrl && posterUrl !== url);
  const durationText = formatDuration(knownDuration);

  const { containerRef, geometry } = useMediaContainerGeometry({
    intrinsicWidth: 1600,
    intrinsicHeight: 900,
    mediaType: "video",
  });

  return (
    <div
      ref={containerRef}
      className="wa-media-bubble wa-video-bubble"
      style={{
        width: `${geometry.width}px`,
        maxWidth: "100%",
        borderRadius: "14px",
        overflow: "hidden",
        background: "#0f172a",
        border: "1px solid rgba(148, 163, 184, 0.24)",
        boxShadow: "0 4px 16px rgba(2, 6, 23, 0.3)",
      }}
    >
      {!playing ? (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label={`Play video: ${caption || filename || propertyName || "Property video"}`}
          style={{
            position: "relative",
            display: "block",
            width: "100%",
            height: `${geometry.height}px`,
            padding: 0,
            border: "none",
            background: "linear-gradient(135deg, #020617 0%, #1e293b 100%)",
            cursor: "pointer",
            overflow: "hidden",
          }}
        >
          {hasRealPoster && (
            <img
              src={posterUrl}
              alt={caption || filename || "Video preview"}
              loading="eager"
              decoding="async"
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          )}
          <div
            style={{
              position: "absolute",
              inset: 0,
              background: hasRealPoster ? "rgba(2, 6, 23, 0.28)" : "transparent",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: "62px",
                height: "62px",
                borderRadius: "999px",
                background: "rgba(2, 6, 23, 0.72)",
                border: "2px solid rgba(255, 255, 255, 0.88)",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                backdropFilter: "blur(6px)",
              }}
            >
              <Play size={28} weight="fill" style={{ marginLeft: "3px" }} />
            </div>
          </div>
          <div
            style={{
              position: "absolute",
              bottom: "10px",
              left: "10px",
              padding: "3px 10px",
              borderRadius: "999px",
              background: "rgba(2, 6, 23, 0.78)",
              color: "#f8fafc",
              fontSize: "11px",
              fontWeight: 600,
            }}
          >
            {durationText || "Video"}
          </div>
        </button>
      ) : failed ? (
        <div style={{ padding: "20px 14px", textAlign: "center", color: "#cbd5e1", fontSize: "12px" }}>
          <WarningCircle size={22} className="text-amber-400" style={{ margin: "0 auto 6px" }} />
          <div>This video could not be played in your browser.</div>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            download={filename}
            style={{ color: "#38bdf8", fontSize: "12px", display: "inline-block", marginTop: "6px" }}
          >
            Download video instead
          </a>
        </div>
      ) : (
        <video
          ref={videoRef}
          src={url}
          poster={hasRealPoster ? posterUrl : undefined}
          controls
          autoPlay
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            const dur = e.currentTarget.duration;
            if (Number.isFinite(dur) && dur > 0) setKnownDuration(dur);
          }}
          onError={() => setFailed(true)}
          style={{ width: "100%", maxHeight: "360px", display: "block", background: "#000000" }}
        />
      )}

      {(caption || filename || propertyName) && (
        <div
          style={{
            padding: "8px 12px",
            fontSize: "12px",
            color: "#e2e8f0",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {caption || filename || `${propertyName} Video`}
          </span>
          <a
            href={url}
            download={filename || "property-video"}
            aria-label="Download video"
            title="Download video"
            style={{ color: "#94a3b8", display: "inline-flex", alignItems: "center", flexShrink: 0 }}
          >
            <DownloadSimple size={16} />
          </a>
        </div>
      )}
    </div>
  );
}

export function ChatDocumentBubble({
  url,
  filename,
  caption,
  mediaType,
  mimeType,
  fileSize,
  propertyName,
}: {
  url: string;
  filename?: string;
  caption?: string;
  mediaType: "floor_plan" | "brochure" | "document";
  mimeType?: string;
  fileSize?: number;
  propertyName?: string;
}) {
  const displayName = filename || caption || `${propertyName || "Property"} Document`;
  const typeLabel =
    mediaType === "floor_plan"
      ? "FLOOR PLAN"
      : mediaType === "brochure"
        ? "BROCHURE"
        : mimeType?.includes("pdf")
          ? "PDF"
          : "DOCUMENT";
  const sizeLabel = formatBytes(fileSize);

  return (
    <div
      className="wa-media-bubble wa-document-bubble"
      style={{
        width: "min(440px, 100%)",
        borderRadius: "14px",
        padding: "10px 12px",
        background: "#0f172a",
        border: "1px solid rgba(148, 163, 184, 0.28)",
        display: "flex",
        alignItems: "center",
        gap: "10px",
        color: "#f8fafc",
      }}
    >
      <div
        style={{
          width: "40px",
          height: "40px",
          borderRadius: "10px",
          background: "rgba(239, 68, 68, 0.16)",
          border: "1px solid rgba(239, 68, 68, 0.35)",
          color: "#fca5a5",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {mimeType?.includes("pdf") || displayName.toLowerCase().endsWith(".pdf") ? (
          <FilePdf size={22} weight="fill" />
        ) : (
          <FileText size={22} weight="fill" />
        )}
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: "13px",
            fontWeight: 600,
            color: "#f8fafc",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {displayName}
        </div>
        <div style={{ fontSize: "11px", color: "#94a3b8", marginTop: "2px" }}>
          {[typeLabel, sizeLabel, propertyName].filter(Boolean).join(" • ")}
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${displayName}`}
          title="Open"
          style={{
            width: "32px",
            height: "32px",
            borderRadius: "8px",
            background: "rgba(56, 189, 248, 0.15)",
            border: "1px solid rgba(56, 189, 248, 0.35)",
            color: "#7dd3fc",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textDecoration: "none",
          }}
        >
          <ArrowSquareOut size={16} />
        </a>
        <a
          href={url}
          download={displayName}
          aria-label={`Download ${displayName}`}
          title="Download"
          style={{
            width: "32px",
            height: "32px",
            borderRadius: "8px",
            background: "rgba(16, 185, 129, 0.15)",
            border: "1px solid rgba(16, 185, 129, 0.35)",
            color: "#6ee7b7",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textDecoration: "none",
          }}
        >
          <DownloadSimple size={16} />
        </a>
      </div>
    </div>
  );
}

export function ChatMediaViewer({
  payload,
  onClose,
}: {
  payload: ViewerPayload;
  onClose: () => void;
}) {
  const slides = payload.items.map((item) => {
    const isVideo = Boolean(item.mimeType?.startsWith("video/"));
    if (isVideo) {
      return {
        type: "video" as const,
        poster: item.thumbnailUrl,
        sources: [{ src: item.url, type: item.mimeType || "video/mp4" }],
        description: item.caption || payload.propertyName || undefined,
        download: item.url,
      };
    }
    return {
      src: item.url,
      alt: item.caption || payload.propertyName || "Property photograph",
      description: item.caption || payload.propertyName || undefined,
      download: item.url,
    };
  });

  if (slides.length === 0) return null;

  return (
    <Lightbox
      open={true}
      close={onClose}
      index={payload.initialIndex}
      slides={slides}
      plugins={[Zoom, Fullscreen, Video, Download, Counter, Captions]}
      zoom={{ maxZoomPixelRatio: 3, scrollToZoom: true }}
      carousel={{ finite: slides.length <= 1 }}
    />
  );
}
