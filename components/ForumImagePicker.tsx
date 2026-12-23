"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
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

function imageFromList(items: DataTransferItemList | null | undefined, files: FileList | null | undefined) {
  for (const item of Array.from(items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) return item.getAsFile();
  }
  return Array.from(files ?? []).find((f) => f.type.startsWith("image/")) ?? null;
}

// Wraps a post or reply form so an image can be pasted (Cmd/Ctrl+V) or dragged anywhere onto it, or
// picked with the photo button. Uploads right away and reports the URL; one image per post.
export function ForumImagePicker({
  value,
  onChange,
  onUploadingChange,
  children,
}: {
  value: string | null;
  onChange: (url: string | null) => void;
  onUploadingChange?: (uploading: boolean) => void;
  children?: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [uploading, setUploading] = useState(false);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    fetch("/api/forum/upload")
      .then((res) => res.json())
      .then((data) => setEnabled(Boolean(data.enabled)))
      .catch(() => setEnabled(false));
  }, []);

  useEffect(() => () => { if (localPreview) URL.revokeObjectURL(localPreview); }, [localPreview]);

  const setBusy = (busy: boolean) => {
    setUploading(busy);
    onUploadingChange?.(busy);
  };

  const handleFile = async (file: File | null | undefined) => {
    if (inputRef.current) inputRef.current.value = "";
    if (!file || uploading) return;
    setError("");
    if (!FORUM_IMAGE_TYPES.includes(file.type)) {
      setError("Use a JPG, PNG, WebP or GIF.");
      return;
    }
    setLocalPreview(URL.createObjectURL(file));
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
      setLocalPreview(null);
      setBusy(false);
    }
  };

  const active = enabled || Boolean(value);
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

  const dropHandlers = active
    ? {
        onPaste: (e: ClipboardEvent) => {
          const file = imageFromList(e.clipboardData?.items, e.clipboardData?.files);
          if (!file) return; // plain text pastes as normal
          e.preventDefault();
          handleFile(file);
        },
        onDragEnter: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          dragDepth.current += 1;
          setDragging(true);
        },
        onDragOver: (e: DragEvent) => {
          if (hasFiles(e)) e.preventDefault(); // allow the drop instead of the browser opening the file
        },
        onDragLeave: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) setDragging(false);
        },
        onDrop: (e: DragEvent) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          handleFile(imageFromList(e.dataTransfer?.items, e.dataTransfer?.files));
        },
      }
    : {};

  const shown = localPreview ?? value;

  return (
    <div className="relative" {...dropHandlers}>
      {children}

      {active && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept={FORUM_IMAGE_TYPES.join(",")}
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />

          {shown && (
            <div className="relative inline-block mt-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={shown}
                alt="Attached image"
                className={`max-h-48 max-w-full border border-beef-border transition-opacity ${uploading ? "opacity-50" : ""}`}
              />
              {uploading ? (
                <span className="absolute inset-0 flex items-center justify-center text-xs font-bold tracking-widest text-beef-gold">
                  UPLOADING...
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onChange(null)}
                  aria-label="Remove image"
                  className="absolute top-1 right-1 bg-beef-bg/90 border border-beef-border text-beef-text px-2 text-sm leading-6 hover:text-beef-gold"
                >
                  ×
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-3 mt-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading}
              aria-label={value ? "Replace photo or GIF" : "Add photo or GIF"}
              title="Add a photo or GIF"
              className="flex items-center gap-1.5 text-xs text-beef-text-muted hover:text-beef-gold transition-colors disabled:opacity-50"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0 0 22.5 18.75V5.25A2.25 2.25 0 0 0 20.25 3H3.75A2.25 2.25 0 0 0 1.5 5.25v13.5A2.25 2.25 0 0 0 3.75 21Zm10.5-11.25h.008v.008h-.008V9.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
              </svg>
              <span>{value ? "Replace" : "Photo / GIF"}</span>
            </button>
            {!value && !uploading && (
              <span className="hidden md:inline text-xs text-beef-text-muted/70">or paste / drag an image in</span>
            )}
          </div>
          {error && <p className="text-xs text-red-400 mt-1">{error}</p>}

          {dragging && (
            <div className="pointer-events-none absolute -inset-2 z-10 flex items-center justify-center border-2 border-dashed border-beef-gold bg-beef-bg/85">
              <span className="text-sm font-bold tracking-widest text-beef-gold">DROP PHOTO / GIF</span>
            </div>
          )}
        </>
      )}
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
