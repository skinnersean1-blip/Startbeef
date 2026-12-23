"use client";

import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { upload } from "@vercel/blob/client";
import { FORUM_IMAGE_MAX_BYTES, FORUM_IMAGE_TYPES, FORUM_MAX_IMAGES } from "@/lib/forumMedia";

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

function imagesFromList(items: DataTransferItemList | null | undefined, files: FileList | null | undefined): File[] {
  const fromItems = Array.from(items ?? [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter((f): f is File => Boolean(f));
  if (fromItems.length) return fromItems;
  return Array.from(files ?? []).filter((f) => f.type.startsWith("image/"));
}

type Pending = { id: number; preview: string };

// Wraps a post or reply form so images can be pasted (Cmd/Ctrl+V) or dragged anywhere onto it, or picked
// with the photo button. Each upload starts right away; up to FORUM_MAX_IMAGES per post.
export function ForumImagePicker({
  value,
  onChange,
  onUploadingChange,
  children,
}: {
  value: string[];
  onChange: (urls: string[]) => void;
  onUploadingChange?: (uploading: boolean) => void;
  children?: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const nextId = useRef(0);
  // Uploads finish in any order, so read the latest list from here rather than a stale render's prop.
  const latest = useRef(value);
  latest.current = value;
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    fetch("/api/forum/upload")
      .then((res) => res.json())
      .then((data) => setEnabled(Boolean(data.enabled)))
      .catch(() => setEnabled(false));
  }, []);

  useEffect(() => {
    onUploadingChange?.(pending.length > 0);
  }, [pending.length, onUploadingChange]);

  const uploadOne = async (file: File) => {
    const item = { id: nextId.current++, preview: URL.createObjectURL(file) };
    setPending((p) => [...p, item]);
    try {
      const body = await shrinkPhoto(file);
      if (body.size > FORUM_IMAGE_MAX_BYTES) {
        setError("A file was over 8 MB and was skipped.");
        return;
      }
      const ext = body.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
      const blob = await upload(`forum/image.${ext}`, body, {
        access: "public",
        handleUploadUrl: "/api/forum/upload",
        contentType: body.type || file.type,
      });
      const next = [...latest.current, blob.url].slice(0, FORUM_MAX_IMAGES);
      latest.current = next;
      onChange(next);
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      setError(/sign in/i.test(message) ? "Sign in again to upload photos." : "An upload failed. Try again.");
    } finally {
      URL.revokeObjectURL(item.preview);
      setPending((p) => p.filter((x) => x.id !== item.id));
    }
  };

  const handleFiles = (files: File[]) => {
    if (inputRef.current) inputRef.current.value = "";
    if (!files.length) return;
    setError("");
    const usable = files.filter((f) => FORUM_IMAGE_TYPES.includes(f.type));
    if (usable.length < files.length) setError("Only JPG, PNG, WebP and GIF files can be added.");
    const room = FORUM_MAX_IMAGES - latest.current.length - pending.length;
    if (usable.length > room) setError(`Up to ${FORUM_MAX_IMAGES} images per post.`);
    usable.slice(0, Math.max(0, room)).forEach(uploadOne);
  };

  const active = enabled || value.length > 0;
  const full = value.length + pending.length >= FORUM_MAX_IMAGES;
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

  const dropHandlers = active
    ? {
        onPaste: (e: ClipboardEvent) => {
          const files = imagesFromList(e.clipboardData?.items, e.clipboardData?.files);
          if (!files.length) return; // plain text pastes as normal
          e.preventDefault();
          handleFiles(files);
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
          handleFiles(imagesFromList(e.dataTransfer?.items, e.dataTransfer?.files));
        },
      }
    : {};

  return (
    <div className="relative" {...dropHandlers}>
      {children}

      {active && (
        <>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={FORUM_IMAGE_TYPES.join(",")}
            className="hidden"
            onChange={(e) => handleFiles(Array.from(e.target.files ?? []))}
          />

          {(value.length > 0 || pending.length > 0) && (
            <div className="flex flex-wrap gap-2 mt-2">
              {value.map((url, i) => (
                <div key={url} className="relative w-24 h-24">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`Attached image ${i + 1}`} className="w-full h-full object-cover border border-beef-border" />
                  <button
                    type="button"
                    onClick={() => { setError(""); onChange(value.filter((u) => u !== url)); }}
                    aria-label={`Remove image ${i + 1}`}
                    className="absolute top-1 right-1 bg-beef-bg/90 border border-beef-border text-beef-text px-1.5 text-xs leading-5 hover:text-beef-gold"
                  >
                    ×
                  </button>
                </div>
              ))}
              {pending.map((p) => (
                <div key={p.id} className="relative w-24 h-24">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.preview} alt="Uploading" className="w-full h-full object-cover border border-beef-border opacity-50" />
                  <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold tracking-widest text-beef-gold">
                    UPLOADING
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-3 mt-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={full}
              aria-label="Add photos or GIFs"
              title={full ? `Up to ${FORUM_MAX_IMAGES} images per post` : "Add photos or GIFs"}
              className="flex items-center gap-1.5 text-xs text-beef-text-muted hover:text-beef-gold transition-colors disabled:opacity-40 disabled:hover:text-beef-text-muted"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="m2.25 15.75 5.159-5.159a2.25 2.25 0 0 1 3.182 0l5.159 5.159m-1.5-1.5 1.409-1.409a2.25 2.25 0 0 1 3.182 0l2.909 2.909M3.75 21h16.5A2.25 2.25 0 0 0 22.5 18.75V5.25A2.25 2.25 0 0 0 20.25 3H3.75A2.25 2.25 0 0 0 1.5 5.25v13.5A2.25 2.25 0 0 0 3.75 21Zm10.5-11.25h.008v.008h-.008V9.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" />
              </svg>
              <span>Photo / GIF</span>
            </button>
            <span className="text-xs text-beef-text-muted/70">
              {value.length + pending.length > 0 ? (
                `${value.length + pending.length}/${FORUM_MAX_IMAGES}`
              ) : (
                <span className="hidden md:inline">or paste / drag images in (up to {FORUM_MAX_IMAGES})</span>
              )}
            </span>
          </div>
          {error && <p className="text-xs text-red-400 mt-1">{error}</p>}

          {dragging && (
            <div className="pointer-events-none absolute -inset-2 z-10 flex items-center justify-center border-2 border-dashed border-beef-gold bg-beef-bg/85">
              <span className="text-sm font-bold tracking-widest text-beef-gold">{full ? `MAX ${FORUM_MAX_IMAGES} IMAGES` : "DROP PHOTOS / GIFS"}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Shows a post's images: one at natural shape, several as a grid of square tiles. With `linked`, each
// opens full size in a new tab (not used inside the board list, where the whole card is already a link).
export function ForumImages({ urls, compact = false, linked = false }: { urls: string[]; compact?: boolean; linked?: boolean }) {
  if (!urls.length) return null;
  const wrap = (url: string, img: ReactNode) =>
    linked ? (
      <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block">
        {img}
      </a>
    ) : (
      <div key={url}>{img}</div>
    );

  if (urls.length === 1) {
    return wrap(
      urls[0],
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={urls[0]}
        alt=""
        loading="lazy"
        className={`block max-w-full border border-beef-border/60 ${compact ? "max-h-56 object-cover" : "max-h-[32rem]"}`}
      />
    );
  }

  return (
    <div className={`grid grid-cols-2 gap-1.5 ${compact ? "max-w-md" : "max-w-xl"}`}>
      {urls.map((url) =>
        wrap(
          url,
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" loading="lazy" className="block w-full aspect-square object-cover border border-beef-border/60" />
        )
      )}
    </div>
  );
}
