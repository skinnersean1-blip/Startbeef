// Photos and GIFs on the message board are stored in Vercel Blob. Videos aren't supported: they'd use up
// the storage and bandwidth allowance quickly.

export const FORUM_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const FORUM_IMAGE_MAX_BYTES = 8 * 1024 * 1024; // GIFs aren't shrunk, so they need the headroom

// Only accept URLs our own Blob store hands out, so posts can't embed arbitrary third-party images.
export function isForumImageUrl(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".public.blob.vercel-storage.com") && u.pathname.startsWith("/forum/");
  } catch {
    return false;
  }
}
