"use client";

import { useEffect, useRef, useState } from "react";
import { upload } from "@vercel/blob/client";
import { FORUM_IMAGE_MAX_BYTES, FORUM_IMAGE_TYPES } from "@/lib/forumMedia";

const MAX_DIMENSION = 1600;

// Shrinks large photos before upload so they load fast and use less storage. GIFs are left alone,
// since redrawing them on a canvas would drop the animation.
async function shrinkPhoto(file: File): Promise<Blob> {
  if (file.type === "image/gif") return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 1.5 * 1024 * 1024) return file;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return blob && blob.size < file.size ? blob : file;
}

// "+ PHOTO / GIF" button with preview. Uploads as soon as a file is chosen and reports the URL.
export function ForumImagePicker({
  value,
  onChange,
  onUploadingChange,
}: {
  value: string | null;
  onChange: (url: string | null) => void;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    fetch("/api/forum/upload")
      .then((res) => res.json())
      .then((data) => setEnabled(Boolean(data.enabled)))
      .catch(() => setEnabled(false));
  }, []);

  const setBusy = (busy: boolean) => {
    setUploading(busy);
    onUploadingChange?.(busy);
  };

  const handleFile = async (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    setError("");
    if (!FORUM_IMAGE_TYPES.includes(file.type)) {
      setError("Use a JPG, PNG, WebP or GIF.");
      return;
    }
    setBusy(true);
    try {
      const body = await shrinkPhoto(file);
      if (body.size > FORUM_IMAGE_MAX_BYTES) {
        setError("That file is over 8 MB. Try a smaller one.");
        return;
      }
      const ext = body.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
      const blob = await upload(`forum/image.${ext}`, body, {
        access: "public",
        handleUploadUrl: "/api/forum/upload",
        contentType: body.type || file.type,
      });
      onChange(blob.url);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setError(/sign in/i.test(message) ? "Sign in again to upload photos." : "Upload failed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!enabled && !value) return null;

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={FORUM_IMAGE_TYPES.join(",")}
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {value ? (
        <div className="relative inline-block mt-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Attached image" className="max-h-48 max-w-full border border-beef-border" />
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label="Remove image"
            className="absolute top-1 right-1 bg-beef-bg/90 border border-beef-border text-beef-text px-2 text-sm leading-6 hover:text-beef-gold"
          >
            ×
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={uploading}
          className="text-xs font-bold tracking-widest text-beef-text-muted hover:text-beef-gold border border-beef-border px-3 py-1 transition-colors disabled:opacity-50"
        >
          {uploading ? "UPLOADING..." : "+ PHOTO / GIF"}
        </button>
      )}
      {error && <p className="text-xs text-red-400 mt-1">{error}</p>}
    </div>
  );
}

// Shared display for an attached image in posts and replies.
export function ForumImage({ url, compact = false }: { url: string; compact?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      loading="lazy"
      className={`block max-w-full border border-beef-border/60 ${compact ? "max-h-56 object-cover" : "max-h-[32rem]"}`}
    />
  );
}
