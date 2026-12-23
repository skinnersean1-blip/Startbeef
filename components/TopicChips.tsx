import Link from "next/link";

// Links to the topic pages a post was tagged with.
export function TopicChips({ topics, className = "" }: { topics: { slug: string; name: string }[]; className?: string }) {
  if (!topics.length) return null;
  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      {topics.map((t) => (
        <Link
          key={t.slug}
          href={`/topic/${t.slug}`}
          className="text-xs font-bold px-3 py-1 rounded-full border border-beef-border/60 text-beef-text-muted hover:border-beef-orange/50 hover:text-beef-text transition-colors"
        >
          🔥 {t.name}
        </Link>
      ))}
    </div>
  );
}
