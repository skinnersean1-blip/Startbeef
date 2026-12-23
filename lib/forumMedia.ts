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

export const FORUM_MAX_IMAGES = 4;

// A post's images: the JSON list when present, else the single image older posts stored.
export function forumImages(post: { imageUrls?: string | null; imageUrl?: string | null }): string[] {
  if (post.imageUrls) {
    try {
      const list = JSON.parse(post.imageUrls);
      if (Array.isArray(list)) return list.filter((u): u is string => typeof u === "string").slice(0, FORUM_MAX_IMAGES);
    } catch {
      /* fall through to the single image */
    }
  }
  return post.imageUrl ? [post.imageUrl] : [];
}

// Fields to save for a post's images; imageUrl keeps the first so anything reading it still works.
export function forumImageFields(urls: string[]) {
  return urls.length ? { imageUrl: urls[0], imageUrls: JSON.stringify(urls) } : { imageUrl: null, imageUrls: null };
}
