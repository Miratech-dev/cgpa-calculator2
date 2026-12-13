import { MAX_PHOTO_SIZE_BYTES, validatePhotoFileMeta } from "./validation";

export interface DetectedImageType {
  ext: "jpg" | "png" | "gif" | "webp";
  mime: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
}

export function detectImageType(buffer: Buffer): DetectedImageType | null {
  if (buffer.length < 12) return null;

  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: "png", mime: "image/png" };
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }

  const gifHeader = buffer.subarray(0, 6).toString("ascii");
  if (gifHeader === "GIF87a" || gifHeader === "GIF89a") {
    return { ext: "gif", mime: "image/gif" };
  }

  const riff = buffer.subarray(0, 4).toString("ascii");
  const webp = buffer.subarray(8, 12).toString("ascii");
  if (riff === "RIFF" && webp === "WEBP") {
    return { ext: "webp", mime: "image/webp" };
  }

  return null;
}

export function sanitizeFilenameBase(originalName: string): string {
  const baseName = originalName.split(/[\\/]/).pop() ?? "";
  const withoutExt = baseName.replace(/\.[^.]+$/, "");
  const cleaned = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 40);

  return cleaned || "photo";
}

export class UploadValidationError extends Error { }

export async function saveProfilePhoto(file: File): Promise<string> {
  const metaError = validatePhotoFileMeta({
    name: file.name,
    type: file.type,
    size: file.size,
  });

  if (metaError) {
    throw new UploadValidationError(metaError);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.length <= 0 || buffer.length > MAX_PHOTO_SIZE_BYTES) {
    throw new UploadValidationError("Photo must be under 2MB.");
  }

  const detected = detectImageType(buffer);
  if (!detected) {
    throw new UploadValidationError(
      "File content is not a valid JPG, PNG, WebP, or GIF image.",
    );
  }

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    throw new UploadValidationError(
      "Photo storage is not configured (BLOB_READ_WRITE_TOKEN missing).",
    );
  }

  const sanitizedBase = sanitizeFilenameBase(file.name);
  const pathname = `avatars/${Date.now()}-${sanitizedBase}.${detected.ext}`;

  const uploadResponse = await fetch(
    `https://blob.vercel-storage.com/${pathname}`,
    {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "x-api-version": "7",
        "x-content-type": detected.mime,
        "x-add-random-suffix": "1",
      },
      body: new Uint8Array(buffer),
    },
  );

  if (!uploadResponse.ok) {
    const errText = await uploadResponse.text().catch(() => "");
    console.error("Blob upload failed:", uploadResponse.status, errText);
    throw new UploadValidationError("Unable to upload profile photo.");
  }

  const blob = (await uploadResponse.json()) as { url: string };
  return blob.url;
}

export async function deleteUploadedPhoto(
  photoUrl: string | null | undefined,
): Promise<void> {
  if (!photoUrl || !photoUrl.startsWith("https://")) return;

  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return;

  try {
    await fetch("https://blob.vercel-storage.com/delete", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "x-api-version": "7",
        "content-type": "application/json",
      },
      body: JSON.stringify({ urls: [photoUrl] }),
    });
  } catch {
    // Ignore cleanup errors for transient or already-deleted blobs
  }
}

export async function fetchRemotePhotoBuffer(
  photoUrl: string | null | undefined,
): Promise<{ buffer: Uint8Array; contentType: string } | null> {
  if (!photoUrl) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(photoUrl);
  } catch {
    return null;
  }

  if (parsedUrl.protocol !== "https:") {
    return null;
  }

  try {
    const response = await fetch(parsedUrl.toString(), {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length <= 0 || buffer.length > MAX_PHOTO_SIZE_BYTES) {
      return null;
    }

    const detected = detectImageType(buffer);
    if (!detected) {
      return null;
    }

    return {
      buffer: new Uint8Array(buffer),
      contentType: detected.mime,
    };
  } catch {
    return null;
  }
}