import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  DownloadSimple,
  FilePdf,
  FileText,
  ArrowSquareOut,
  X,
  CaretLeft,
  CaretRight,
  MagnifyingGlassPlus,
  MagnifyingGlassMinus,
  ArrowClockwise,
  WarningCircle,
} from "@phosphor-icons/react";

export interface AlbumMediaItem {
  mediaId: string;
  url: string;
  thumbnailUrl?: string;
  caption?: string;
  tags?: string[];
  mimeType?: string;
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

export function ChatMediaLoadingState({ aspect = "16 / 10", label }: { aspect?: string; label?: string }) {
  return (
    <div
      aria-busy="true"
      aria-label={label || "Loading media"}
      style={{
        width: "100%",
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

  const altText = item.caption || (propertyName ? `${propertyName} photograph` : "Property photograph");

  return (
    <div
      style={{
        width: "fit-content",
        maxWidth: "min(420px, 84vw)",
        borderRadius: "12px",
        overflow: "hidden",
        background: "#0f172a",
        border: "1px solid rgba(148, 163, 184, 0.2)",
        boxShadow: "0 2px 10px rgba(2, 6, 23, 0.24)",
      }}
    >
      <div style={{ position: "relative", background: "#020617" }}>
        {!loaded && !failed && <ChatMediaLoadingState aspect="4 / 3" label="Loading image..." />}
        {failed ? (
          <div
            style={{
              padding: "24px 16px",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "8px",
              color: "#cbd5e1",
              fontSize: "12px",
              textAlign: "center",
            }}
          >
            <WarningCircle size={22} className="text-amber-400" />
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
                padding: "4px 10px",
                borderRadius: "999px",
                border: "1px solid rgba(148,163,184,0.35)",
                background: "rgba(30,41,59,0.8)",
                color: "#f8fafc",
                fontSize: "11px",
                cursor: "pointer",
              }}
            >
              <ArrowClockwise size={13} /> Retry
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
              padding: 0,
              border: "none",
              background: "transparent",
              cursor: "zoom-in",
            }}
          >
            <img
              key={retryKey}
              src={item.thumbnailUrl || item.url}
              alt={altText}
              loading="lazy"
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              style={{
                width: "100%",
                height: "auto",
                maxHeight: "440px",
                objectFit: "contain",
                display: loaded ? "block" : "none",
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
              top: "8px",
              right: "8px",
              width: "30px",
              height: "30px",
              borderRadius: "999px",
              background: "rgba(2, 6, 23, 0.65)",
              color: "#f8fafc",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              textDecoration: "none",
              backdropFilter: "blur(4px)",
            }}
          >
            <DownloadSimple size={15} />
          </a>
        )}
      </div>

      {(item.caption || propertyName) && (
        <div
          style={{
            padding: "7px 10px",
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
            <span style={{ fontSize: "10px", color: "#94a3b8", flexShrink: 0 }}>{propertyName}</span>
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
    return <ChatImageBubble item={items[0]} propertyName={showPropertyLabel ? propertyName : undefined} onOpenViewer={onOpenViewer} />;
  }

  const visible = items.slice(0, 4);
  const extraCount = items.length - 4;
  const count = visible.length;

  const gridStyle: React.CSSProperties =
    count === 2
      ? { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "3px" }
      : count === 3
        ? { display: "grid", gridTemplateColumns: "1.35fr 1fr", gridTemplateRows: "136px 136px", gap: "3px" }
        : { display: "grid", gridTemplateColumns: "1fr 1fr", gridTemplateRows: "148px 148px", gap: "3px" };

  return (
    <div
      style={{
        width: "min(400px, 84vw)",
        borderRadius: "12px",
        overflow: "hidden",
        background: "#0f172a",
        border: "1px solid rgba(148, 163, 184, 0.2)",
        boxShadow: "0 2px 10px rgba(2, 6, 23, 0.24)",
      }}
    >
      <div style={gridStyle}>
        {visible.map((img, idx) => {
          const isThreeHero = count === 3 && idx === 0;
          const showOverlay = idx === 3 && extraCount > 0;
          const tileHeight = count === 2 ? "210px" : "100%";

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
                height: tileHeight,
                width: "100%",
              }}
            >
              <img
                src={img.thumbnailUrl || img.url}
                alt={img.caption || `${propertyName || "Property"} ${idx + 1}`}
                loading="lazy"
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
                    fontSize: "24px",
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
            padding: "6px 10px",
            fontSize: "11px",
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

  return (
    <div
      style={{
        maxWidth: "min(460px, 88vw)",
        borderRadius: "14px",
        overflow: "hidden",
        background: "#0f172a",
        border: "1px solid rgba(148, 163, 184, 0.24)",
        boxShadow: "0 4px 14px rgba(2, 6, 23, 0.3)",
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
            aspectRatio: "16 / 9",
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
              loading="lazy"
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
                width: "58px",
                height: "58px",
                borderRadius: "999px",
                background: "rgba(2, 6, 23, 0.72)",
                border: "2px solid rgba(255, 255, 255, 0.85)",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                backdropFilter: "blur(6px)",
              }}
            >
              <Play size={26} weight="fill" style={{ marginLeft: "3px" }} />
            </div>
          </div>
          <div
            style={{
              position: "absolute",
              bottom: "8px",
              left: "8px",
              padding: "3px 8px",
              borderRadius: "999px",
              background: "rgba(2, 6, 23, 0.76)",
              color: "#f8fafc",
              fontSize: "11px",
              fontWeight: 600,
            }}
          >
            {durationText || "Video"}
          </div>
        </button>
      ) : failed ? (
        <div style={{ padding: "18px 14px", textAlign: "center", color: "#cbd5e1", fontSize: "12px" }}>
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
          style={{ width: "100%", maxHeight: "340px", display: "block", background: "#000000" }}
        />
      )}

      {(caption || filename || propertyName) && (
        <div
          style={{
            padding: "7px 10px",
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
            <DownloadSimple size={15} />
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
      style={{
        maxWidth: "min(420px, 88vw)",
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
  const [index, setIndex] = useState(payload.initialIndex);
  const [zoom, setZoom] = useState(1);
  const touchStartX = useRef<number | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const items = payload.items;
  const current = items[index] || items[0];

  useEffect(() => {
    setIndex(payload.initialIndex);
    setZoom(1);
  }, [payload]);

  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight" && items.length > 1) {
        e.preventDefault();
        setZoom(1);
        setIndex((i) => (i + 1) % items.length);
      } else if (e.key === "ArrowLeft" && items.length > 1) {
        e.preventDefault();
        setZoom(1);
        setIndex((i) => (i - 1 + items.length) % items.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus?.();
    };
  }, [items.length, onClose]);

  if (!current) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.caption || payload.propertyName || "Media viewer"}
      onClick={onClose}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null || items.length <= 1) return;
        const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
        if (Math.abs(dx) > 40) {
          setZoom(1);
          setIndex((i) => (dx < 0 ? (i + 1) % items.length : (i - 1 + items.length) % items.length));
        }
        touchStartX.current = null;
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        background: "rgba(2, 6, 23, 0.94)",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "14px",
      }}
    >
      {/* Top toolbar */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ display: "flex", alignItems: "center", justifyContent: "space-between", color: "#f8fafc", zIndex: 2 }}
      >
        <div style={{ fontSize: "13px", fontWeight: 600 }}>
          {items.length > 1 ? `${index + 1} / ${items.length}` : payload.propertyName || "Preview"}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            aria-label="Zoom out"
            style={viewerBtnStyle}
          >
            <MagnifyingGlassMinus size={18} />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
            aria-label="Zoom in"
            style={viewerBtnStyle}
          >
            <MagnifyingGlassPlus size={18} />
          </button>
          <a
            href={current.url}
            download={current.caption || "property-media"}
            aria-label="Download image"
            style={viewerBtnStyle}
          >
            <DownloadSimple size={18} />
          </a>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close media viewer"
            style={viewerBtnStyle}
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Main image stage */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "relative",
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "auto",
          margin: "8px 0",
        }}
      >
        {items.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setIndex((i) => (i - 1 + items.length) % items.length);
            }}
            aria-label="Previous image"
            style={{ ...viewerBtnStyle, position: "fixed", left: "14px", top: "50%", transform: "translateY(-50%)", zIndex: 3 }}
          >
            <CaretLeft size={22} />
          </button>
        )}

        <img
          src={current.url}
          alt={current.caption || payload.propertyName || "Property image"}
          style={{
            maxWidth: zoom === 1 ? "92vw" : "none",
            maxHeight: zoom === 1 ? "78vh" : "none",
            transform: `scale(${zoom})`,
            transformOrigin: "center center",
            transition: "transform 150ms ease",
            objectFit: "contain",
            borderRadius: "8px",
          }}
        />

        {items.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setIndex((i) => (i + 1) % items.length);
            }}
            aria-label="Next image"
            style={{ ...viewerBtnStyle, position: "fixed", right: "14px", top: "50%", transform: "translateY(-50%)", zIndex: 3 }}
          >
            <CaretRight size={22} />
          </button>
        )}
      </div>

      {/* Bottom caption */}
      {(current.caption || payload.propertyName) && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{ textAlign: "center", color: "#e2e8f0", fontSize: "13px", paddingBottom: "4px" }}
        >
          {current.caption || payload.propertyName}
        </div>
      )}
    </div>
  );
}

const viewerBtnStyle: React.CSSProperties = {
  width: "36px",
  height: "36px",
  borderRadius: "999px",
  border: "1px solid rgba(148, 163, 184, 0.3)",
  background: "rgba(15, 23, 42, 0.8)",
  color: "#f8fafc",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  textDecoration: "none",
};
