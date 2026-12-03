/**
 * Unified R2 Media Storage Adapter & Security Validator
 *
 * Works with Cloudflare R2Bucket bindings in production/staging, InMemoryR2Bucket
 * in local tests, and fails closed when R2 is not yet enabled on the account.
 */

import { MEDIA_QUOTA_CAPS } from "./resource_governor";

export interface R2Range {
  offset?: number;
  length?: number;
  suffix?: number;
}

export interface R2ObjectBodyLike {
  key: string;
  size: number;
  etag?: string;
  httpMetadata?: { contentType?: string; cacheControl?: string };
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2UploadedPart {
  partNumber: number;
  etag: string;
}

export interface R2MultipartUploadLike {
  uploadId: string;
  key: string;
  uploadPart(
    partNumber: number,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string,
  ): Promise<R2UploadedPart>;
  complete(uploadedParts: R2UploadedPart[]): Promise<{ key: string; size: number }>;
  abort(): Promise<void>;
}

export interface R2BucketLike {
  put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    },
  ): Promise<{ key: string; size: number } | null>;
  get(
    key: string,
    options?: { range?: R2Range },
  ): Promise<R2ObjectBodyLike | null>;
  head(key: string): Promise<{ key: string; size: number } | null>;
  delete(key: string | string[]): Promise<void>;
  createMultipartUpload?(
    key: string,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    },
  ): Promise<R2MultipartUploadLike>;
  resumeMultipartUpload?(key: string, uploadId: string): R2MultipartUploadLike;
}

/**
 * Local/test R2-compatible storage adapter supporting HTTP Range slicing.
 */
export class InMemoryR2Bucket implements R2BucketLike {
  private store = new Map<
    string,
    { bytes: Uint8Array; contentType?: string; cacheControl?: string }
  >();

  async put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | ReadableStream<Uint8Array> | string,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
    },
  ) {
    let bytes: Uint8Array;
    if (typeof value === "string") {
      bytes = new TextEncoder().encode(value);
    } else if (value instanceof ArrayBuffer) {
      bytes = new Uint8Array(value);
    } else if (ArrayBuffer.isView(value)) {
      bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    } else {
      const buf = await new Response(value).arrayBuffer();
      bytes = new Uint8Array(buf);
    }
    this.store.set(key, {
      bytes,
      contentType: options?.httpMetadata?.contentType,
      cacheControl: options?.httpMetadata?.cacheControl,
    });
    return { key, size: bytes.byteLength };
  }

  async head(key: string) {
    const item = this.store.get(key);
    if (!item) return null;
    return { key, size: item.bytes.byteLength };
  }

  async get(key: string, options?: { range?: R2Range }): Promise<R2ObjectBodyLike | null> {
    const item = this.store.get(key);
    if (!item) return null;
    const total = item.bytes.byteLength;
    let start = 0;
    let end = total;

    if (options?.range) {
      if (options.range.suffix !== undefined) {
        start = Math.max(0, total - options.range.suffix);
      } else {
        start = Math.max(0, options.range.offset ?? 0);
        if (options.range.length !== undefined) {
          end = Math.min(total, start + options.range.length);
        }
      }
    }

    const sliced = item.bytes.slice(start, end);
    return {
      key,
      size: total,
      httpMetadata: { contentType: item.contentType, cacheControl: item.cacheControl },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(sliced);
          controller.close();
        },
      }),
      async arrayBuffer() {
        return sliced.buffer.slice(sliced.byteOffset, sliced.byteOffset + sliced.byteLength);
      },
    };
  }

  private multipartUploads = new Map<
    string,
    { key: string; contentType?: string; parts: Map<number, Uint8Array> }
  >();

  async delete(key: string | string[]) {
    const keys = Array.isArray(key) ? key : [key];
    for (const k of keys) this.store.delete(k);
  }

  async createMultipartUpload(
    key: string,
    options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
  ): Promise<R2MultipartUploadLike> {
    const uploadId = `mpu_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    this.multipartUploads.set(uploadId, {
      key,
      contentType: options?.httpMetadata?.contentType,
      parts: new Map(),
    });
    return this.resumeMultipartUpload(key, uploadId);
  }

  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUploadLike {
    const store = this.store;
    const multipartUploads = this.multipartUploads;
    return {
      uploadId,
      key,
      async uploadPart(partNumber, value) {
        const rec = multipartUploads.get(uploadId);
        if (!rec) throw new Error("Multipart upload not found");
        let bytes: Uint8Array;
        if (typeof value === "string") bytes = new TextEncoder().encode(value);
        else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
        else if (ArrayBuffer.isView(value)) bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        else bytes = new Uint8Array(await new Response(value).arrayBuffer());
        rec.parts.set(partNumber, bytes);
        return { partNumber, etag: `etag_${partNumber}_${bytes.byteLength}` };
      },
      async complete(uploadedParts) {
        const rec = multipartUploads.get(uploadId);
        if (!rec) throw new Error("Multipart upload not found");
        const ordered = [...uploadedParts].sort((a, b) => a.partNumber - b.partNumber);
        const chunks = ordered.map((p) => rec.parts.get(p.partNumber) || new Uint8Array(0));
        const total = chunks.reduce((s, c) => s + c.byteLength, 0);
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        store.set(key, { bytes: merged, contentType: rec.contentType });
        multipartUploads.delete(uploadId);
        return { key, size: total };
      },
      async abort() {
        multipartUploads.delete(uploadId);
      },
    };
  }
}

export type AllowedMediaKind = "image" | "video" | "document" | "floor_plan" | "brochure";

const ALLOWED_MIME_EXTENSIONS: Record<string, { ext: string; kind: "image" | "video" | "document" }> = {
  "image/webp": { ext: "webp", kind: "image" },
  "image/jpeg": { ext: "jpg", kind: "image" },
  "image/png": { ext: "png", kind: "image" },
  "image/gif": { ext: "gif", kind: "image" },
  "video/mp4": { ext: "mp4", kind: "video" },
  "video/webm": { ext: "webm", kind: "video" },
  "application/pdf": { ext: "pdf", kind: "document" },
};

export function sanitizeFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || "media";
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "");
  return (cleaned || "media").slice(0, 120);
}

export function verifyMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.byteLength < 8) return false;
  if (mimeType === "image/webp") {
    // RIFF....WEBP
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (mimeType === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === "image/gif") {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  if (mimeType === "video/mp4") {
    // ISO Base Media File Format: "ftyp" at offset 4
    return bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  }
  if (mimeType === "video/webm") {
    // EBML header: 1A 45 DF A3
    return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  if (mimeType === "application/pdf") {
    // %PDF-
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  }
  return false;
}

export function validateMediaUpload(input: {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  requestedMediaType?: string;
}): {
  valid: boolean;
  error?: string;
  sanitizedFilename: string;
  ext: string;
  normalizedKind: AllowedMediaKind;
} {
  const sanitized = sanitizeFilename(input.filename);
  const mime = input.mimeType.toLowerCase().split(";")[0].trim();
  const spec = ALLOWED_MIME_EXTENSIONS[mime];
  if (!spec) {
    return {
      valid: false,
      error: `Unsupported or unsafe file type "${mime}". Allowed: WebP, JPEG, PNG, GIF, MP4, WebM, PDF.`,
      sanitizedFilename: sanitized,
      ext: "",
      normalizedKind: "image",
    };
  }

  const maxBytes =
    spec.kind === "image"
      ? MEDIA_QUOTA_CAPS.maxImageBytes
      : spec.kind === "video"
        ? MEDIA_QUOTA_CAPS.maxSingleVideoUploadBytes
        : MEDIA_QUOTA_CAPS.maxDocumentBytes;

  if (input.bytes.byteLength === 0 || input.bytes.byteLength > maxBytes) {
    return {
      valid: false,
      error: `File size (${Math.ceil(input.bytes.byteLength / 1024)} KB) exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit for ${spec.kind} files.`,
      sanitizedFilename: sanitized,
      ext: spec.ext,
      normalizedKind: spec.kind,
    };
  }

  if (!verifyMagicBytes(input.bytes, mime)) {
    return {
      valid: false,
      error: `File signature does not match declared MIME type "${mime}".`,
      sanitizedFilename: sanitized,
      ext: spec.ext,
      normalizedKind: spec.kind,
    };
  }

  let normalizedKind: AllowedMediaKind = spec.kind;
  if (
    input.requestedMediaType === "floor_plan" ||
    input.requestedMediaType === "brochure"
  ) {
    normalizedKind = input.requestedMediaType;
  }

  return {
    valid: true,
    sanitizedFilename: sanitized,
    ext: spec.ext,
    normalizedKind,
  };
}

/**
 * Validates external media URLs to prevent XSS, SSRF, and internal network probing.
 */
export function validateExternalMediaUrl(rawUrl: string): {
  valid: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, error: "External media URL must be 1–2048 characters." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: "Invalid external media URL." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Only HTTPS external media URLs are permitted." };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: "Credentials in external media URLs are not permitted." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { valid: false, error: "Internal or private network URLs are not permitted." };
  }

  return { valid: true, normalized: parsed.toString() };
}

export function buildPropertyMediaKey(
  businessId: string,
  propertyId: string,
  mediaId: string,
  ext: string,
): string {
  return `tenants/${businessId}/properties/${propertyId}/${mediaId}.${ext}`;
}

export function parseHttpRangeHeader(
  rangeHeader: string | null,
  totalSize: number,
): { start: number; end: number } | null {
  if (!rangeHeader || !rangeHeader.startsWith("bytes=") || totalSize <= 0) return null;
  const spec = rangeHeader.slice(6).split(",")[0].trim();
  const [rawStart, rawEnd] = spec.split("-");
  if (rawStart === "" && rawEnd) {
    const suffix = Number(rawEnd);
    if (!Number.isInteger(suffix) || suffix <= 0) return null;
    return { start: Math.max(0, totalSize - suffix), end: totalSize - 1 };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Math.min(totalSize - 1, Number(rawEnd)) : totalSize - 1;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start > end || start >= totalSize) {
    return null;
  }
  return { start, end };
}

export async function serveR2MediaWithRange(
  bucket: R2BucketLike,
  objectKey: string,
  request: Request,
  meta: {
    mimeType: string;
    filename: string;
    isCustomerVisible: boolean;
    corsHeaders?: Record<string, string>;
  },
): Promise<Response> {
  const headObj = await bucket.head(objectKey);
  if (!headObj) {
    return new Response("Media object not found", {
      status: 404,
      headers: meta.corsHeaders,
    });
  }

  const totalSize = headObj.size;
  const range = parseHttpRangeHeader(request.headers.get("Range"), totalSize);
  const baseHeaders: Record<string, string> = {
    ...(meta.corsHeaders || {}),
    "Content-Type": meta.mimeType,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `inline; filename="${sanitizeFilename(meta.filename)}"`,
    "Cache-Control": meta.isCustomerVisible ? "public, max-age=3600" : "private, no-store",
  };

  if (range) {
    const length = range.end - range.start + 1;
    const obj = await bucket.get(objectKey, {
      range: { offset: range.start, length },
    });
    if (!obj) {
      return new Response("Media object not found", { status: 404, headers: meta.corsHeaders });
    }
    return new Response(obj.body, {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes ${range.start}-${range.end}/${totalSize}`,
        "Content-Length": String(length),
      },
    });
  }

  const obj = await bucket.get(objectKey);
  if (!obj) {
    return new Response("Media object not found", { status: 404, headers: meta.corsHeaders });
  }

  return new Response(obj.body, {
    status: 200,
    headers: {
      ...baseHeaders,
      "Content-Length": String(totalSize),
    },
  });
}
