import React, { useCallback, useEffect, useRef, useState } from "react";
import { useCrm } from "./CrmContext";
import { MEDIA_TAG_CATEGORIES, suggestMediaTags } from "../../property_retrieval";
import {
  ArrowDown,
  ArrowUp,
  Buildings,
  CheckCircle,
  CloudArrowUp,
  FilePdf,
  Image as ImageIcon,
  LinkSimple,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Star,
  Trash,
  VideoCamera,
  WarningCircle,
  X,
} from "@phosphor-icons/react";

interface MediaItem {
  id: string;
  propertyId: string;
  mediaType: "image" | "video" | "document" | "floor_plan" | "brochure";
  storageKind: "r2" | "external";
  externalUrl: string | null;
  filename: string;
  caption: string;
  tags: string[];
  mimeType: string;
  fileSize: number;
  displayOrder: number;
  isCustomerVisible: boolean;
}

interface PropertyItem {
  id: string;
  name: string;
  aliases: string[];
  keywords: string[];
  description: string;
  location: string;
  address: string;
  propertyType: string;
  price: number | null;
  currency: string;
  bedrooms: number | null;
  bathrooms: number | null;
  areaSqft: number | null;
  amenities: string[];
  availabilityStatus: "available" | "reserved" | "sold" | "rented" | "off_market";
  publishStatus: "draft" | "published" | "archived";
  coverMediaId: string | null;
  media?: MediaItem[];
}

interface StorageUsage {
  usedBytes: number;
  reservedBytes: number;
  maxBytes: number;
  remainingBytes: number;
  r2Enabled: boolean;
}

const MAX_ORIGINAL_IMAGE_BYTES = 30 * 1024 * 1024; // 30 MiB
const TARGET_OPTIMIZED_IMAGE_BYTES = 800 * 1024; // 800 KB
const MAX_OPTIMIZED_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_SINGLE_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MiB
const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MiB (via R2 multipart)
const MAX_PDF_BYTES = 30 * 1024 * 1024; // 30 MiB

interface UploadQueueItem {
  id: string;
  propertyId: string;
  originalFile: File;
  originalSize: number;
  optimizedSize: number | null;
  status: "pending" | "optimizing" | "uploading" | "done" | "error" | "cancelled";
  progress: number;
  detail: string;
  tags: string[];
}

function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || /\.(webp|jpe?g|png|gif)$/i.test(file.name);
}

function isVideoFile(file: File): boolean {
  return file.type.startsWith("video/") || /\.(mp4|webm)$/i.test(file.name);
}

interface VideoExtractionResult {
  posterBlob: Blob | null;
  posterDataUrl: string | null;
  durationSec: number | null;
  videoWidth: number | null;
  videoHeight: number | null;
}

async function extractVideoMetadataAndPoster(file: File): Promise<VideoExtractionResult> {
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    const empty: VideoExtractionResult = {
      posterBlob: null,
      posterDataUrl: null,
      durationSec: null,
      videoWidth: null,
      videoHeight: null,
    };
    const cleanup = () => {
      URL.revokeObjectURL(objUrl);
      video.removeAttribute("src");
      video.load();
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(empty);
    }, 5000);
    let capturedDuration: number | null = null;
    let capturedW: number | null = null;
    let capturedH: number | null = null;
    video.onloadedmetadata = () => {
      capturedDuration = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration * 10) / 10 : null;
      capturedW = video.videoWidth || null;
      capturedH = video.videoHeight || null;
      const targetTime = Number.isFinite(video.duration) && video.duration > 0 ? Math.min(1, video.duration * 0.15) : 0.1;
      video.currentTime = targetTime;
    };
    video.onseeked = () => {
      window.clearTimeout(timer);
      try {
        const w = Math.min(720, video.videoWidth || 640);
        const h = Math.max(1, Math.round((w / (video.videoWidth || 16)) * (video.videoHeight || 9)));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          cleanup();
          resolve({ ...empty, durationSec: capturedDuration, videoWidth: capturedW, videoHeight: capturedH });
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              cleanup();
              resolve({ ...empty, durationSec: capturedDuration, videoWidth: capturedW, videoHeight: capturedH });
              return;
            }
            const reader = new FileReader();
            reader.onloadend = () => {
              cleanup();
              resolve({
                posterBlob: blob,
                posterDataUrl: typeof reader.result === "string" ? reader.result : null,
                durationSec: capturedDuration,
                videoWidth: capturedW,
                videoHeight: capturedH,
              });
            };
            reader.onerror = () => {
              cleanup();
              resolve({
                posterBlob: blob,
                posterDataUrl: null,
                durationSec: capturedDuration,
                videoWidth: capturedW,
                videoHeight: capturedH,
              });
            };
            reader.readAsDataURL(blob);
          },
          "image/webp",
          0.78,
        );
      } catch {
        cleanup();
        resolve({ ...empty, durationSec: capturedDuration, videoWidth: capturedW, videoHeight: capturedH });
      }
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(empty);
    };
    video.src = objUrl;
  });
}

function isPdfFile(file: File): boolean {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

/**
 * Adaptive client-side WebP optimization:
 * - Accepts originals up to 30 MiB
 * - Skips re-encoding already-optimized WebP files <= 800 KB
 * - Preserves aspect ratio without cropping and strips EXIF metadata
 * - Progressively reduces quality/dimensions (1600px -> 1280px -> 1024px) to hit <= 800 KB / <= 2 MiB
 */
async function optimizeImageForUpload(file: File): Promise<{ file: File; skippedRecompression: boolean }> {
  if (file.size > MAX_ORIGINAL_IMAGE_BYTES) {
    throw new Error(`Original image (${formatBytes(file.size)}) exceeds the 30 MiB client limit.`);
  }
  if (file.type === "image/gif") {
    if (file.size > MAX_OPTIMIZED_IMAGE_BYTES) {
      throw new Error(`GIF (${formatBytes(file.size)}) exceeds the 2 MiB limit.`);
    }
    return { file, skippedRecompression: true };
  }
  const isWebp = file.type === "image/webp" || /\.webp$/i.test(file.name);
  if (isWebp && file.size <= TARGET_OPTIMIZED_IMAGE_BYTES) {
    return { file, skippedRecompression: true };
  }

  let bitmap: ImageBitmap | null = null;
  let fallbackImg: HTMLImageElement | null = null;
  let srcW = 0;
  let srcH = 0;

  try {
    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(file);
      srcW = bitmap.width;
      srcH = bitmap.height;
    }
  } catch {
    bitmap = null;
  }

  if (!bitmap) {
    fallbackImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`Unable to decode "${file.name}". Please ensure it is a valid JPG, PNG, or WebP image.`));
      };
      img.src = url;
    });
    srcW = fallbackImg.width;
    srcH = fallbackImg.height;
  }

  try {
    const passes = [
      { maxDim: 1600, quality: 0.82 },
      { maxDim: 1600, quality: 0.72 },
      { maxDim: 1280, quality: 0.65 },
      { maxDim: 1024, quality: 0.55 },
    ];
    let bestBlob: Blob | null = null;

    for (const pass of passes) {
      let width = srcW;
      let height = srcH;
      if (width > pass.maxDim || height > pass.maxDim) {
        if (width >= height) {
          height = Math.round((height * pass.maxDim) / width);
          width = pass.maxDim;
        } else {
          width = Math.round((width * pass.maxDim) / height);
          height = pass.maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Browser canvas 2D context unavailable for image optimization.");
      if (bitmap) ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      else if (fallbackImg) ctx.drawImage(fallbackImg, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob | null>((res) =>
        canvas.toBlob((b) => res(b), "image/webp", pass.quality),
      );
      canvas.width = 0;
      canvas.height = 0;
      if (!blob) continue;
      if (!bestBlob || blob.size < bestBlob.size) bestBlob = blob;
      if (blob.size <= TARGET_OPTIMIZED_IMAGE_BYTES) break;
    }

    if (!bestBlob) {
      throw new Error(`Failed to encode "${file.name}" to WebP.`);
    }
    if (bestBlob.size > MAX_OPTIMIZED_IMAGE_BYTES) {
      throw new Error(
        `Optimized image (${formatBytes(bestBlob.size)}) still exceeds the 2 MiB stored limit. Try a smaller resolution.`,
      );
    }
    const baseName = file.name.replace(/\.[^.]+$/, "");
    return {
      file: new File([bestBlob], `${baseName}.webp`, { type: "image/webp" }),
      skippedRecompression: false,
    };
  } finally {
    bitmap?.close();
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CrmProperties() {
  const { user, csrfToken, activeBusinessId, apiFetch } = useCrm();
  const [properties, setProperties] = useState<PropertyItem[]>([]);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Create / Edit Property Modal
  const [showModal, setShowModal] = useState(false);
  const [editingProp, setEditingProp] = useState<PropertyItem | null>(null);
  const [formName, setFormName] = useState("");
  const [formAliases, setFormAliases] = useState("");
  const [formKeywords, setFormKeywords] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formLocation, setFormLocation] = useState("");
  const [formType, setFormType] = useState("residential");
  const [formPrice, setFormPrice] = useState("");
  const [formCurrency, setFormCurrency] = useState("USD");
  const [formBeds, setFormBeds] = useState("");
  const [formBaths, setFormBaths] = useState("");
  const [formArea, setFormArea] = useState("");

  // Selected Property for Media Drawer
  const [activeProp, setActiveProp] = useState<PropertyItem | null>(null);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const abortRefs = useRef<Map<string, () => void>>(new Map());
  const [batchTags, setBatchTags] = useState<string[]>([]);
  const [aiAutoTagEnabled, setAiAutoTagEnabled] = useState(false);
  const [aiTagStatus, setAiTagStatus] = useState<string | null>(null);
  const taggerWorkerRef = useRef<Worker | null>(null);
  const [selectedMediaIds, setSelectedMediaIds] = useState<string[]>([]);
  const [batchEditTag, setBatchEditTag] = useState<string>("swimming_pool");
  const [extUrl, setExtUrl] = useState("");
  const [extType, setExtType] = useState<"image" | "video" | "floor_plan" | "brochure" | "document">("image");
  const [extCaption, setExtCaption] = useState("");

  const bizQuery = activeBusinessId ? `businessId=${encodeURIComponent(activeBusinessId)}` : "";

  const loadProperties = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeBusinessId) params.set("businessId", activeBusinessId);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const [propRes, usageRes] = await Promise.all([
        apiFetch(`/api/crm/properties?${params.toString()}`),
        apiFetch(`/api/crm/media/usage${bizQuery ? `?${bizQuery}` : ""}`),
      ]);
      if (propRes.ok) {
        const data = (await propRes.json()) as { properties?: PropertyItem[] };
        const list = data.properties || [];
        setProperties(list);
        if (activeProp) {
          const refreshed = list.find((p) => p.id === activeProp.id);
          if (refreshed) setActiveProp(refreshed);
        }
      }
      if (usageRes.ok) {
        setUsage((await usageRes.json()) as StorageUsage);
      }
    } finally {
      setLoading(false);
    }
  }, [activeBusinessId, statusFilter, search, bizQuery, activeProp?.id]);

  useEffect(() => {
    void loadProperties();
  }, [activeBusinessId, statusFilter]);

  const openCreateModal = () => {
    setEditingProp(null);
    setFormName("");
    setFormAliases("");
    setFormKeywords("");
    setFormDesc("");
    setFormLocation("");
    setFormType("residential");
    setFormPrice("");
    setFormCurrency("USD");
    setFormBeds("");
    setFormBaths("");
    setFormArea("");
    setShowModal(true);
  };

  const openEditModal = (p: PropertyItem) => {
    setEditingProp(p);
    setFormName(p.name);
    setFormAliases(p.aliases.join(", "));
    setFormKeywords(p.keywords.join(", "));
    setFormDesc(p.description);
    setFormLocation(p.location);
    setFormType(p.propertyType);
    setFormPrice(p.price !== null ? String(p.price) : "");
    setFormCurrency(p.currency || "USD");
    setFormBeds(p.bedrooms !== null ? String(p.bedrooms) : "");
    setFormBaths(p.bathrooms !== null ? String(p.bathrooms) : "");
    setFormArea(p.areaSqft !== null ? String(p.areaSqft) : "");
    setShowModal(true);
  };

  const handleSaveProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanedCurrency = (formCurrency.trim() || "USD").toUpperCase();
    if (!/^[A-Z]{2,6}$/.test(cleanedCurrency)) {
      setFeedback({ type: "error", text: "Currency must be a 2-6 letter code (e.g. USD, AED, EUR)." });
      return;
    }
    const parsedPrice = formPrice.trim() ? Number(formPrice) : null;
    if (parsedPrice !== null && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) {
      setFeedback({ type: "error", text: "Price must be a valid non-negative number." });
      return;
    }
    const payload = {
      name: formName.trim(),
      aliases: formAliases.split(",").map((s) => s.trim()).filter(Boolean),
      keywords: formKeywords.split(",").map((s) => s.trim()).filter(Boolean),
      description: formDesc.trim(),
      location: formLocation.trim(),
      propertyType: formType,
      price: parsedPrice,
      currency: cleanedCurrency,
      bedrooms: formBeds.trim() ? Number(formBeds) : null,
      bathrooms: formBaths.trim() ? Number(formBaths) : null,
      areaSqft: formArea.trim() ? Number(formArea) : null,
    };

    const url = editingProp
      ? `/api/crm/properties/${editingProp.id}${bizQuery ? `?${bizQuery}` : ""}`
      : `/api/crm/properties${bizQuery ? `?${bizQuery}` : ""}`;
    const res = await apiFetch(url, {
      method: editingProp ? "PUT" : "POST",
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { property?: PropertyItem; error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: data.error || "Failed to save property" });
      return;
    }
    setShowModal(false);
    setFeedback({ type: "success", text: `Saved property "${data.property?.name || formName}".` });
    await loadProperties();
    if (data.property && !editingProp) {
      setActiveProp({ ...data.property, media: [] });
    }
  };

  const handleStatusChange = async (p: PropertyItem, publishStatus: "published" | "draft" | "archived") => {
    const res = await apiFetch(`/api/crm/properties/${p.id}${bizQuery ? `?${bizQuery}` : ""}`, {
      method: "PUT",
      body: JSON.stringify({ publishStatus }),
    });
    if (res.ok) {
      await loadProperties();
    }
  };

  const handleSetCover = async (p: PropertyItem, mediaId: string) => {
    const res = await apiFetch(`/api/crm/properties/${p.id}${bizQuery ? `?${bizQuery}` : ""}`, {
      method: "PUT",
      body: JSON.stringify({ coverMediaId: mediaId }),
    });
    if (res.ok) {
      setFeedback({ type: "success", text: "Updated cover photograph." });
      await loadProperties();
    }
  };

  const updateQueueItem = useCallback((id: string, patch: Partial<UploadQueueItem>) => {
    setUploadQueue((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const uploadSingleQueueItem = useCallback(
    async (item: UploadQueueItem): Promise<boolean> => {
      const controller = new AbortController();
      let cancelled = false;
      abortRefs.current.set(item.id, () => {
        cancelled = true;
        controller.abort();
      });

      const parseHttpError = (status: number, rawText: string) => {
        let serverError = "";
        try {
          const parsed = JSON.parse(rawText) as { error?: string };
          if (parsed?.error) serverError = parsed.error;
        } catch {
          // Non-JSON response
        }
        return (
          serverError ||
          (status === 413
            ? "File exceeds the 32 MiB HTTP upload limit."
            : status === 401
              ? "Your CRM session expired. Please sign in again."
              : status === 403
                ? "Permission or CSRF check failed. Refresh and try again."
                : `Server returned HTTP ${status}${rawText ? `: ${rawText.slice(0, 120)}` : ""}`)
        );
      };

      try {
        let fileToUpload = item.originalFile;
        if (isImageFile(item.originalFile)) {
          updateQueueItem(item.id, { status: "optimizing", progress: 0, detail: "Optimizing to WebP..." });
          const opt = await optimizeImageForUpload(item.originalFile);
          if (cancelled) return false;
          fileToUpload = opt.file;
          updateQueueItem(item.id, {
            optimizedSize: fileToUpload.size,
            detail: opt.skippedRecompression
              ? `Ready (${formatBytes(fileToUpload.size)} WebP)`
              : `${formatBytes(item.originalSize)} → ${formatBytes(fileToUpload.size)} WebP`,
          });
        } else if (isVideoFile(item.originalFile)) {
          if (item.originalFile.size > MAX_VIDEO_BYTES) {
            throw new Error(`Video (${formatBytes(item.originalFile.size)}) exceeds the 100 MiB limit.`);
          }
          updateQueueItem(item.id, { optimizedSize: item.originalFile.size });
        } else if (isPdfFile(item.originalFile)) {
          if (item.originalFile.size > MAX_PDF_BYTES) {
            throw new Error(`PDF (${formatBytes(item.originalFile.size)}) exceeds the 30 MiB limit.`);
          }
          updateQueueItem(item.id, { optimizedSize: item.originalFile.size });
        } else {
          throw new Error(`Unsupported file type "${item.originalFile.type || item.originalFile.name}". Allowed: JPG, PNG, WebP, GIF, MP4, WebM, PDF.`);
        }

        if (cancelled) return false;
        const suggested = suggestMediaTags(fileToUpload.name, "", undefined);
        const combinedTags = Array.from(new Set([...item.tags, ...suggested]));
        const videoMeta = isVideoFile(fileToUpload)
          ? await extractVideoMetadataAndPoster(fileToUpload).catch(() => null)
          : null;

        // Large videos (> 15 MiB) stream via R2 Multipart Upload in 6 MiB chunks
        if (isVideoFile(fileToUpload) && fileToUpload.size > MAX_SINGLE_VIDEO_BYTES) {
          const mime = fileToUpload.type || (fileToUpload.name.toLowerCase().endsWith(".webm") ? "video/webm" : "video/mp4");
          updateQueueItem(item.id, { status: "uploading", progress: 1, detail: "Initializing multipart upload..." });
          const initRes = await apiFetch(
            `/api/crm/properties/${item.propertyId}/media/multipart/init${bizQuery ? `?${bizQuery}` : ""}`,
            {
              method: "POST",
              signal: controller.signal,
              body: JSON.stringify({
                filename: fileToUpload.name,
                mimeType: mime,
                fileSize: fileToUpload.size,
                clientUploadId: item.id,
              }),
            },
          );
          if (!initRes.ok) {
            throw new Error(parseHttpError(initRes.status, await initRes.text().catch(() => "")));
          }
          const initData = (await initRes.json()) as {
            deduplicated?: boolean;
            uploadId?: string;
            mediaId?: string;
            objectKey?: string;
            partSizeBytes?: number;
          };
          if (initData.deduplicated) {
            updateQueueItem(item.id, { status: "done", progress: 100, detail: "Uploaded (deduplicated)" });
            return true;
          }

          const { uploadId, mediaId, objectKey, partSizeBytes = 6 * 1024 * 1024 } = initData;
          const totalParts = Math.ceil(fileToUpload.size / partSizeBytes);
          const uploadedParts: { partNumber: number; etag: string }[] = [];

          try {
            for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
              if (cancelled) throw new Error("Upload cancelled");
              const start = (partNumber - 1) * partSizeBytes;
              const end = Math.min(fileToUpload.size, start + partSizeBytes);
              const slice = fileToUpload.slice(start, end);
              updateQueueItem(item.id, {
                status: "uploading",
                progress: Math.round(((partNumber - 1) / totalParts) * 95),
                detail: `Uploading part ${partNumber}/${totalParts}...`,
              });

              const partHeaders: Record<string, string> = {};
              if (csrfToken) partHeaders["X-CRM-CSRF"] = csrfToken;
              if (user?.role === "platform_owner" && activeBusinessId) partHeaders["X-Business-Id"] = activeBusinessId;

              const partUrl = `/api/crm/properties/${item.propertyId}/media/multipart/${encodeURIComponent(uploadId!)}/part?partNumber=${partNumber}&objectKey=${encodeURIComponent(objectKey!)}&mimeType=${encodeURIComponent(mime)}${bizQuery ? `&${bizQuery}` : ""}`;
              const partRes = await fetch(partUrl, {
                method: "PUT",
                headers: partHeaders,
                credentials: "include",
                body: slice,
                signal: controller.signal,
              });
              if (!partRes.ok) {
                throw new Error(parseHttpError(partRes.status, await partRes.text().catch(() => "")));
              }
              uploadedParts.push((await partRes.json()) as { partNumber: number; etag: string });
            }

            const compRes = await apiFetch(
              `/api/crm/properties/${item.propertyId}/media/multipart/${encodeURIComponent(uploadId!)}/complete${bizQuery ? `?${bizQuery}` : ""}`,
              {
                method: "POST",
                signal: controller.signal,
                body: JSON.stringify({
                  mediaId,
                  objectKey,
                  filename: fileToUpload.name,
                  mimeType: mime,
                  fileSize: fileToUpload.size,
                  tags: combinedTags,
                  parts: uploadedParts,
                  posterDataUrl:
                    videoMeta?.posterDataUrl && videoMeta.posterDataUrl.length <= 700_000
                      ? videoMeta.posterDataUrl
                      : undefined,
                  durationSec: videoMeta?.durationSec ?? undefined,
                  videoWidth: videoMeta?.videoWidth ?? undefined,
                  videoHeight: videoMeta?.videoHeight ?? undefined,
                }),
              },
            );
            if (!compRes.ok) {
              throw new Error(parseHttpError(compRes.status, await compRes.text().catch(() => "")));
            }
            updateQueueItem(item.id, { status: "done", progress: 100, detail: `Uploaded (${formatBytes(fileToUpload.size)})` });
            return true;
          } catch (mpuErr) {
            await apiFetch(
              `/api/crm/properties/${item.propertyId}/media/multipart/${encodeURIComponent(uploadId!)}?objectKey=${encodeURIComponent(objectKey!)}&fileSize=${fileToUpload.size}${bizQuery ? `&${bizQuery}` : ""}`,
              { method: "DELETE" },
            ).catch(() => undefined);
            throw mpuErr;
          }
        }

        // Standard single-request streaming upload (images, PDFs <= 30 MiB, videos <= 15 MiB) via XHR for real % progress
        updateQueueItem(item.id, { status: "uploading", progress: 0 });
        const fd = new FormData();
        fd.append("file", fileToUpload);
        fd.append("clientUploadId", item.id);
        if (combinedTags.length > 0) fd.append("tags", combinedTags.join(","));
        if (videoMeta?.posterBlob) {
          fd.append("poster", videoMeta.posterBlob, "poster.webp");
        }

        await new Promise<void>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          abortRefs.current.set(item.id, () => {
            cancelled = true;
            xhr.abort();
          });
          xhr.open(
            "POST",
            `/api/crm/properties/${item.propertyId}/media/upload${bizQuery ? `?${bizQuery}` : ""}`,
            true,
          );
          xhr.withCredentials = true;
          if (csrfToken) xhr.setRequestHeader("X-CRM-CSRF", csrfToken);
          if (user?.role === "platform_owner" && activeBusinessId) {
            xhr.setRequestHeader("X-Business-Id", activeBusinessId);
          }
          xhr.setRequestHeader("X-Idempotency-Key", item.id);

          xhr.upload.onprogress = (evt) => {
            if (evt.lengthComputable) {
              const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
              updateQueueItem(item.id, { progress: pct });
            }
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve();
            } else {
              reject(new Error(parseHttpError(xhr.status, xhr.responseText || "")));
            }
          };
          xhr.onerror = () => reject(new Error("Network connection interrupted during upload."));
          xhr.onabort = () => reject(new Error("Upload cancelled"));
          xhr.send(fd);
        });

        updateQueueItem(item.id, {
          status: "done",
          progress: 100,
          detail:
            item.originalSize !== fileToUpload.size
              ? `${formatBytes(item.originalSize)} → ${formatBytes(fileToUpload.size)} WebP`
              : `Uploaded (${formatBytes(fileToUpload.size)})`,
        });
        return true;
      } catch (err) {
        if (cancelled || (err instanceof Error && err.message === "Upload cancelled")) {
          updateQueueItem(item.id, { status: "cancelled", detail: "Cancelled by user" });
        } else {
          updateQueueItem(item.id, {
            status: "error",
            detail: err instanceof Error ? err.message : "Upload failed",
          });
        }
        return false;
      } finally {
        abortRefs.current.delete(item.id);
      }
    },
    [activeBusinessId, apiFetch, bizQuery, csrfToken, updateQueueItem, user?.role],
  );

  const handleFilesUpload = async (files: FileList | File[]) => {
    if (!activeProp) return;
    const list = Array.from(files);
    if (list.length === 0) return;

    setFeedback(null);
    const items: UploadQueueItem[] = list.map((file) => ({
      id: `upl_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
      propertyId: activeProp.id,
      originalFile: file,
      originalSize: file.size,
      optimizedSize: null,
      status: "pending",
      progress: 0,
      detail: `Queued (${formatBytes(file.size)})`,
      tags: [...batchTags],
    }));
    setUploadQueue((prev) => [...items, ...prev].slice(0, 30));

    // Optional non-blocking on-device AI tag suggestion (lazy-loaded Web Worker)
    if (aiAutoTagEnabled && typeof Worker !== "undefined") {
      const imageItems = items.filter((it) => it.originalFile.type.startsWith("image/"));
      if (imageItems.length > 0) {
        try {
          if (!taggerWorkerRef.current) {
            taggerWorkerRef.current = new Worker(new URL("./mediaTaggerWorker.ts", import.meta.url), {
              type: "module",
            });
          }
          const w = taggerWorkerRef.current;
          let completed = 0;
          setAiTagStatus(`Analyzing ${imageItems.length} photo(s) on-device...`);
          for (const imgItem of imageItems) {
            const objectUrl = URL.createObjectURL(imgItem.originalFile);
            const onMsg = (
              ev: MessageEvent<{
                type?: "model-progress" | "result";
                id?: string;
                tags?: string[];
                uncertain?: boolean;
                latencyMs?: number;
                status?: string;
                progress?: number;
                error?: string;
              }>,
            ) => {
              if (ev.data.type === "model-progress") {
                const pct = typeof ev.data.progress === "number" ? ` ${ev.data.progress}%` : "";
                setAiTagStatus(`Loading on-device vision model (${ev.data.status || "downloading"}${pct})...`);
                return;
              }
              if (ev.data.id !== imgItem.id) return;
              w.removeEventListener("message", onMsg);
              URL.revokeObjectURL(objectUrl);
              completed += 1;
              if (ev.data.tags && ev.data.tags.length > 0) {
                setBatchTags((prev) => Array.from(new Set([...prev, ...ev.data.tags!])));
                updateQueueItem(imgItem.id, { tags: Array.from(new Set([...imgItem.tags, ...ev.data.tags])) });
                setAiTagStatus(
                  `AI (${completed}/${imageItems.length}, ${ev.data.latencyMs || 0}ms): suggested ${ev.data.tags.join(", ")} (editable)`,
                );
              } else {
                setAiTagStatus(
                  ev.data.error
                    ? `AI tagger skipped (${ev.data.error})`
                    : `AI (${completed}/${imageItems.length}): uncertain — please select manual tags`,
                );
              }
            };
            w.addEventListener("message", onMsg);
            w.postMessage({ id: imgItem.id, objectUrl });
          }
        } catch {
          setAiTagStatus("On-device AI tagger unavailable in this browser");
        }
      }
    }

    // Bounded concurrency = 2
    let idx = 0;
    let okCount = 0;
    const worker = async () => {
      while (idx < items.length) {
        const current = items[idx++];
        const ok = await uploadSingleQueueItem(current);
        if (ok) okCount++;
      }
    };
    await Promise.all([worker(), worker()]);

    if (okCount > 0) {
      setFeedback({ type: "success", text: `Uploaded ${okCount} of ${items.length} media file(s).` });
      await loadProperties();
    }
  };

  const handleRetryQueueItem = async (item: UploadQueueItem) => {
    setFeedback(null);
    const ok = await uploadSingleQueueItem(item);
    if (ok) {
      setFeedback({ type: "success", text: `Uploaded ${item.originalFile.name}.` });
      await loadProperties();
    }
  };

  const handleCancelQueueItem = (id: string) => {
    const aborter = abortRefs.current.get(id);
    if (aborter) {
      aborter();
    } else {
      updateQueueItem(id, { status: "cancelled", detail: "Cancelled" });
    }
  };

  const handleAddExternalMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProp || !extUrl.trim()) return;
    setFeedback(null);
    const res = await apiFetch(
      `/api/crm/properties/${activeProp.id}/media/external${bizQuery ? `?${bizQuery}` : ""}`,
      {
        method: "POST",
        body: JSON.stringify({
          url: extUrl.trim(),
          mediaType: extType,
          caption: extCaption.trim(),
          tags: batchTags,
        }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "error", text: data.error || "Failed to add external media URL" });
      return;
    }
    setExtUrl("");
    setExtCaption("");
    setFeedback({ type: "success", text: "Added external media URL." });
    await loadProperties();
  };

  const handleUpdateMedia = async (mediaId: string, updates: Partial<MediaItem>) => {
    const res = await apiFetch(`/api/crm/media/${mediaId}${bizQuery ? `?${bizQuery}` : ""}`, {
      method: "PATCH",
      body: JSON.stringify(updates),
    });
    if (res.ok) await loadProperties();
  };

  const handleDeleteMedia = async (mediaId: string) => {
    const res = await apiFetch(`/api/crm/media/${mediaId}${bizQuery ? `?${bizQuery}` : ""}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setFeedback({ type: "success", text: "Media removed." });
      await loadProperties();
    }
  };

  const handleMoveMedia = async (index: number, dir: -1 | 1) => {
    if (!activeProp?.media) return;
    const arr = [...activeProp.media];
    const target = index + dir;
    if (target < 0 || target >= arr.length) return;
    [arr[index], arr[target]] = [arr[target], arr[index]];
    await apiFetch(
      `/api/crm/properties/${activeProp.id}/media/reorder${bizQuery ? `?${bizQuery}` : ""}`,
      {
        method: "POST",
        body: JSON.stringify({ orderedIds: arr.map((m) => m.id) }),
      },
    );
    await loadProperties();
  };

  return (
    <div className="space-y-6">
      {/* Header & Storage Usage Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-900/70 border border-slate-800 rounded-2xl p-5">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Buildings size={20} className="text-indigo-400" />
            Property &amp; Media Library
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Upload photographs, videos, floor plans, and brochures for AI-grounded customer retrieval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {usage && (
            <div className="rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-xs">
              <div className="flex items-center justify-between gap-4 text-slate-300">
                <span>Storage Used:</span>
                <span className="font-mono text-indigo-300">
                  {formatBytes(usage.usedBytes)} / {formatBytes(usage.maxBytes)}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {usage.r2Enabled ? (
                  <span className="text-emerald-400">R2 Storage Active</span>
                ) : (
                  <span className="text-amber-400">
                    R2 Pending Dashboard Activation — External HTTPS URLs Active
                  </span>
                )}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white shadow-md shadow-indigo-500/20"
          >
            <Plus size={15} weight="bold" />
            New Property
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl p-3 text-xs border ${
            feedback.type === "success"
              ? "bg-emerald-950/50 border-emerald-800 text-emerald-300"
              : "bg-rose-950/50 border-rose-800 text-rose-300"
          }`}
        >
          {feedback.type === "success" ? <CheckCircle size={16} /> : <WarningCircle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <MagnifyingGlass size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void loadProperties()}
            placeholder="Search property name, alias, keyword, or location..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-200"
        >
          <option value="all">All Statuses</option>
          <option value="published">Published</option>
          <option value="draft">Draft</option>
          <option value="archived">Archived</option>
        </select>
        <button
          type="button"
          onClick={() => void loadProperties()}
          className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
        >
          Search
        </button>
      </div>

      {/* Properties Grid + Media Drawer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className={`${activeProp ? "lg:col-span-5" : "lg:col-span-12"} space-y-3`}>
          {loading ? (
            <div className="text-center py-12 text-xs text-slate-400">Loading properties...</div>
          ) : properties.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-center text-xs text-slate-400">
              No properties yet. Click <strong>New Property</strong> to add your first listing or media collection.
            </div>
          ) : (
            properties.map((p) => (
              <div
                key={p.id}
                onClick={() => setActiveProp(p)}
                className={`cursor-pointer rounded-2xl border p-4 transition-colors ${
                  activeProp?.id === p.id
                    ? "border-indigo-500 bg-indigo-950/20"
                    : "border-slate-800 bg-slate-900/70 hover:border-slate-700"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm text-white">{p.name}</div>
                    {p.aliases.length > 0 && (
                      <div className="text-[11px] text-indigo-300 mt-0.5">
                        Aliases: {p.aliases.join(", ")}
                      </div>
                    )}
                    <div className="text-xs text-slate-400 mt-1">
                      {p.location || "No location"} •{" "}
                      {p.price !== null ? `${p.currency} ${p.price.toLocaleString()}` : "Price on request"} •{" "}
                      <span className="text-sky-400">{p.media?.length || 0} media</span>
                    </div>
                    {p.price === null &&
                      /(?:USD|AED|EUR|GBP|PKR|INR|\$)\s*[\d,]+(?:\.\d+)?(?:\s*[mk])?/i.test(p.description || "") && (
                        <div className="text-[11px] text-amber-300 bg-amber-950/50 border border-amber-800/60 rounded-lg px-2 py-0.5 mt-1.5 inline-block">
                          ⚠ Description mentions a price, but structured Price is empty. Click Edit to set Price &amp; Currency.
                        </div>
                      )}
                  </div>
                  <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <span
                      className={`text-[10px] uppercase px-2 py-0.5 rounded-full font-semibold ${
                        p.publishStatus === "published"
                          ? "bg-emerald-950 text-emerald-300 border border-emerald-800"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {p.publishStatus}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditModal(p)}
                      title="Edit Property"
                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                    >
                      <PencilSimple size={14} />
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-3 pt-2 border-t border-slate-800/60 text-[11px]" onClick={(e) => e.stopPropagation()}>
                  {p.publishStatus !== "published" && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(p, "published")}
                      className="px-2 py-0.5 rounded bg-emerald-900/60 text-emerald-300 hover:bg-emerald-800/60"
                    >
                      Publish
                    </button>
                  )}
                  {p.publishStatus === "published" && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(p, "draft")}
                      className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 hover:bg-slate-700"
                    >
                      Unpublish
                    </button>
                  )}
                  {p.publishStatus !== "archived" && (
                    <button
                      type="button"
                      onClick={() => void handleStatusChange(p, "archived")}
                      className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 hover:bg-slate-700"
                    >
                      Archive
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Media Management Panel */}
        {activeProp && (
          <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-white">{activeProp.name} — Media Library</h3>
                <p className="text-xs text-slate-400">
                  Drag &amp; drop photos (auto-compressed to WebP), videos (≤15 MB), PDFs, or add approved HTTPS URLs.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveProp(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            {/* Batch Tags + Optional On-Device AI Auto-Tag */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Tags for Next Upload (optional — auto-suggested from filename)
                </div>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={aiAutoTagEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setAiAutoTagEnabled(next);
                      setAiTagStatus(next ? "On-device AI tagger ready (runs in browser)" : null);
                    }}
                    className="rounded border-slate-700 bg-slate-900 text-indigo-500"
                  />
                  <span>AI Auto-Tag Photos (On-Device)</span>
                </label>
              </div>
              {aiTagStatus && (
                <div className="text-[11px] text-indigo-300">{aiTagStatus}</div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {MEDIA_TAG_CATEGORIES.map((tag) => {
                  const selected = batchTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setBatchTags((prev) =>
                          selected ? prev.filter((t) => t !== tag) : [...prev, tag],
                        )
                      }
                      className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                        selected
                          ? "bg-indigo-600 border-indigo-500 text-white"
                          : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {tag.replace("_", " ")}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Drag & Drop Upload Zone */}
            <label
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.length) void handleFilesUpload(e.dataTransfer.files);
              }}
              className="block rounded-2xl border-2 border-dashed border-slate-700 hover:border-indigo-500 bg-slate-950/60 p-6 text-center cursor-pointer transition-colors"
            >
              <input
                type="file"
                multiple
                accept="image/webp,image/jpeg,image/png,image/gif,video/mp4,video/webm,application/pdf"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleFilesUpload(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
              <CloudArrowUp size={28} className="mx-auto text-indigo-400 mb-2" />
              <div className="text-xs font-semibold text-white">
                {uploadQueue.some((q) => q.status === "optimizing" || q.status === "uploading")
                  ? "Optimizing & uploading files..."
                  : "Drag & drop files here, or click to browse"}
              </div>
              <div className="text-[11px] text-slate-400 mt-1">
                Photos up to 30 MB (auto-optimized to ≤800 KB WebP, max 2 MB) • Videos up to 100 MB • PDFs up to 30 MB
              </div>
              {usage && (
                <div className="text-[11px] text-emerald-400 mt-1">
                  Remaining business storage: {formatBytes(usage.remainingBytes)} of {formatBytes(usage.maxBytes)}
                </div>
              )}
            </label>

            {/* Per-File Upload Queue */}
            {uploadQueue.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-semibold uppercase tracking-wider">Upload Queue ({uploadQueue.length})</span>
                  <button
                    type="button"
                    onClick={() => setUploadQueue((prev) => prev.filter((q) => q.status === "optimizing" || q.status === "uploading" || q.status === "pending"))}
                    className="text-slate-400 hover:text-white"
                  >
                    Clear finished
                  </button>
                </div>
                <div className="space-y-1.5 max-h-52 overflow-y-auto">
                  {uploadQueue.map((q) => (
                    <div key={q.id} className="rounded-lg border border-slate-800/80 bg-slate-900/70 px-3 py-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-white truncate">{q.originalFile.name}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-[11px] ${
                              q.status === "done"
                                ? "text-emerald-400"
                                : q.status === "error"
                                  ? "text-rose-400"
                                  : q.status === "cancelled"
                                    ? "text-slate-400"
                                    : "text-sky-400"
                            }`}
                          >
                            {q.status === "uploading" ? `${q.progress}%` : q.status}
                          </span>
                          {(q.status === "pending" || q.status === "optimizing" || q.status === "uploading") && (
                            <button
                              type="button"
                              onClick={() => handleCancelQueueItem(q.id)}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300"
                            >
                              Cancel
                            </button>
                          )}
                          {(q.status === "error" || q.status === "cancelled") && (
                            <button
                              type="button"
                              onClick={() => void handleRetryQueueItem(q)}
                              className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-[10px] text-white"
                            >
                              Retry
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{q.detail}</div>
                      {(q.status === "uploading" || q.status === "optimizing") && (
                        <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-indigo-500 transition-all"
                            style={{ width: `${q.status === "optimizing" ? 15 : q.progress}%` }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* External Approved Media URL Form */}
            <form onSubmit={handleAddExternalMedia} className="rounded-xl bg-slate-950/70 border border-slate-800 p-3.5 space-y-2.5">
              <div className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <LinkSimple size={14} className="text-sky-400" />
                Add Approved External Media URL (HTTPS)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="url"
                  value={extUrl}
                  onChange={(e) => setExtUrl(e.target.value)}
                  placeholder="https://cdn.example.com/property/exterior.webp"
                  className="sm:col-span-6 rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs text-white"
                  required
                />
                <select
                  value={extType}
                  onChange={(e) => setExtType(e.target.value as typeof extType)}
                  className="sm:col-span-3 rounded-lg bg-slate-900 border border-slate-800 px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="image">Image</option>
                  <option value="video">Video</option>
                  <option value="floor_plan">Floor Plan</option>
                  <option value="brochure">Brochure</option>
                  <option value="document">Document</option>
                </select>
                <button
                  type="submit"
                  className="sm:col-span-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white py-1.5"
                >
                  Add URL
                </button>
              </div>
              <input
                type="text"
                value={extCaption}
                onChange={(e) => setExtCaption(e.target.value)}
                placeholder="Optional caption (e.g. Front exterior view)"
                className="w-full rounded-lg bg-slate-900 border border-slate-800 px-3 py-1.5 text-xs text-white"
              />
            </form>

            {/* Media Items List + Batch Tag Editor */}
            {(activeProp.media || []).length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={
                      (activeProp.media || []).length > 0 &&
                      selectedMediaIds.length === (activeProp.media || []).length
                    }
                    onChange={(e) =>
                      setSelectedMediaIds(
                        e.target.checked ? (activeProp.media || []).map((x) => x.id) : [],
                      )
                    }
                  />
                  <span className="text-slate-300">
                    {selectedMediaIds.length > 0
                      ? `${selectedMediaIds.length} selected`
                      : "Select media for batch tagging"}
                  </span>
                </div>
                {selectedMediaIds.length > 0 && (
                  <div className="flex items-center gap-2">
                    <select
                      value={batchEditTag}
                      onChange={(e) => setBatchEditTag(e.target.value)}
                      className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1 text-xs text-white"
                    >
                      {MEDIA_TAG_CATEGORIES.map((t) => (
                        <option key={t} value={t}>
                          {t.replace(/_/g, " ")}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={async () => {
                        const targets = (activeProp.media || []).filter((x) =>
                          selectedMediaIds.includes(x.id),
                        );
                        await Promise.all(
                          targets.map((x) =>
                            handleUpdateMedia(x.id, {
                              tags: Array.from(new Set([...x.tags, batchEditTag])),
                            }),
                          ),
                        );
                        setSelectedMediaIds([]);
                        setFeedback({ type: "success", text: `Applied "${batchEditTag.replace(/_/g, " ")}" tag to ${targets.length} item(s).` });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
                    >
                      Apply Tag
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2.5">
              {(activeProp.media || []).map((m, idx) => {
                const previewSrc =
                  m.storageKind === "external" && m.externalUrl
                    ? m.externalUrl
                    : `/api/crm/media/${m.id}/file${bizQuery ? `?${bizQuery}` : ""}`;
                const isCover = activeProp.coverMediaId === m.id;
                const isSelected = selectedMediaIds.includes(m.id);
                return (
                  <div
                    key={m.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) =>
                          setSelectedMediaIds((prev) =>
                            e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id),
                          )
                        }
                        className="shrink-0"
                      />
                      {m.mediaType === "image" || m.mediaType === "floor_plan" ? (
                        <img
                          src={previewSrc}
                          alt={m.caption || m.filename}
                          className="w-14 h-14 rounded-lg object-cover bg-slate-900 border border-slate-800 shrink-0"
                        />
                      ) : m.mediaType === "video" ? (
                        <div className="w-14 h-14 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-sky-400 shrink-0">
                          <VideoCamera size={22} />
                        </div>
                      ) : (
                        <div className="w-14 h-14 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-amber-400 shrink-0">
                          <FilePdf size={22} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate flex items-center gap-1.5">
                          <ImageIcon size={12} className="text-slate-400 shrink-0" />
                          {m.filename}
                          {isCover && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                              Cover
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          defaultValue={m.caption}
                          onBlur={(e) => {
                            if (e.target.value !== m.caption) {
                              void handleUpdateMedia(m.id, { caption: e.target.value });
                            }
                          }}
                          placeholder="Add caption..."
                          className="mt-1 w-full bg-transparent border-b border-slate-800 focus:border-indigo-500 text-[11px] text-slate-300 focus:outline-none"
                        />
                        <div className="text-[10px] text-slate-500 mt-1 flex flex-wrap items-center gap-1">
                          <span>{m.mediaType} • {m.isCustomerVisible ? "Customer Visible" : "Private"} •</span>
                          {m.tags.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              title="Click to remove tag"
                              onClick={() =>
                                void handleUpdateMedia(m.id, {
                                  tags: m.tags.filter((t) => t !== tag),
                                })
                              }
                              className="px-1.5 py-0.5 rounded bg-indigo-950/80 border border-indigo-800/60 text-indigo-300 hover:bg-rose-950/60 hover:text-rose-300"
                            >
                              {tag.replace(/_/g, " ")} ×
                            </button>
                          ))}
                          <select
                            value=""
                            onChange={(e) => {
                              const nextTag = e.target.value;
                              if (nextTag && !m.tags.includes(nextTag)) {
                                void handleUpdateMedia(m.id, { tags: [...m.tags, nextTag] });
                              }
                            }}
                            className="rounded bg-slate-900 border border-slate-800 px-1 py-0.5 text-[10px] text-slate-300"
                          >
                            <option value="">+ Add tag</option>
                            {MEDIA_TAG_CATEGORIES.filter((t) => !m.tags.includes(t)).map((t) => (
                              <option key={t} value={t}>
                                {t.replace(/_/g, " ")}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {m.mediaType === "image" && !isCover && (
                        <button
                          type="button"
                          onClick={() => void handleSetCover(activeProp, m.id)}
                          title="Set as Cover Photo"
                          className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300"
                        >
                          <Star size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void handleUpdateMedia(m.id, { isCustomerVisible: !m.isCustomerVisible })
                        }
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300"
                      >
                        {m.isCustomerVisible ? "Make Private" : "Make Public"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMoveMedia(idx, -1)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMoveMedia(idx, 1)}
                        className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMedia(m.id)}
                        className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900/60 text-rose-300"
                      >
                        <Trash size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Create/Edit Property Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveProperty}
            className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                {editingProp ? "Edit Property" : "Create Property"}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400 hover:text-white">
                <X size={18} />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Property Name *</label>
              <input
                type="text"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Mukesh Ambani Luxury Residence"
                required
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Alternative Names / Aliases (comma-separated)
                </label>
                <input
                  type="text"
                  value={formAliases}
                  onChange={(e) => setFormAliases(e.target.value)}
                  placeholder="Ambani house, Ambani mansion, Antilia"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Search Keywords (comma-separated)
                </label>
                <input
                  type="text"
                  value={formKeywords}
                  onChange={(e) => setFormKeywords(e.target.value)}
                  placeholder="luxury mansion, Mumbai, residence"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Description</label>
              <textarea
                rows={3}
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                placeholder="Key highlights, architecture, and amenities..."
                className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Location</label>
                <input
                  type="text"
                  value={formLocation}
                  onChange={(e) => setFormLocation(e.target.value)}
                  placeholder="Dubai / Mumbai"
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Type</label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-white"
                >
                  <option value="residential">Residential</option>
                  <option value="villa">Villa</option>
                  <option value="apartment">Apartment</option>
                  <option value="penthouse">Penthouse</option>
                  <option value="mansion">Mansion</option>
                  <option value="commercial">Commercial</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Currency &amp; Price</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={formCurrency}
                    onChange={(e) => setFormCurrency(e.target.value.toUpperCase().slice(0, 6))}
                    placeholder="USD"
                    aria-label="Currency"
                    maxLength={6}
                    className="w-20 rounded-xl bg-slate-950 border border-slate-800 px-2 py-1.5 text-xs text-white uppercase"
                  />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    placeholder="e.g. 4500000"
                    aria-label="Price"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Bedrooms</label>
                <input
                  type="number"
                  value={formBeds}
                  onChange={(e) => setFormBeds(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Bathrooms</label>
                <input
                  type="number"
                  value={formBaths}
                  onChange={(e) => setFormBaths(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Area (sq ft)</label>
                <input
                  type="number"
                  value={formArea}
                  onChange={(e) => setFormArea(e.target.value)}
                  className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white"
              >
                {editingProp ? "Save Changes" : "Create Property"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
