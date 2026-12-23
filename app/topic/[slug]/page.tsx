import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { AuthHeader } from "@/components/AuthHeader";
import { BackButton } from "@/components/BackButton";
import { getTopicStats, type TopicStats } from "@/lib/topics";

export const dynamic = "force-dynamic";

function pct(n: number, of: number) {
  return of ? Math.round((n / of) * 100) : 0;
}

function since(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="card-beef py-4">
      <p className="section-label mb-1 text-[10px]">{label}</p>
      <p className="text-2xl font-bold tracking-tight">{value}</p>
      {sub && <p className="text-xs text-beef-text-muted mt-1">{sub}</p>}
    </div>
  );
}

function SentimentBar({ s }: { s: TopicStats }) {
  const total = s.sentiment.positive + s.sentiment.negative + s.sentiment.neutral + s.sentiment.mixed;
  if (!total) return null;
  const parts = [
    { key: "positive", label: "For / positive", n: s.sentiment.positive, cls: "bg-green-500" },
    { key: "mixed", label: "Mixed", n: s.sentiment.mixed, cls: "bg-beef-gold" },
    { key: "neutral", label: "Neutral", n: s.sentiment.neutral, cls: "bg-beef-text-muted/50" },
    { key: "negative", label: "Against / negative", n: s.sentiment.negative, cls: "bg-red-500" },
  ];
  return (
    <div className="card-beef py-4">
      <p className="section-label mb-3 text-[10px]">HOW PEOPLE FEEL ({total} OPINIONS)</p>
      <div className="flex h-3 w-full overflow-hidden rounded-full">
        {parts.map((p) => p.n > 0 && <div key={p.key} className={p.cls} style={{ width: `${pct(p.n, total)}%` }} />)}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-beef-text-muted">
        {parts.map((p) => (
          <span key={p.key} className="flex items-center gap-1.5">
            <span className={`inline-block w-2 h-2 rounded-full ${p.cls}`} />
            {p.label} {pct(p.n, total)}%
          </span>
        ))}
      </div>
    </div>
  );
}

export default async function TopicPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [s] = await getTopicStats({ slug }).catch(() => []);
  if (!s) notFound();

  const mentions = await prisma.topicMention.findMany({
    where: { topicId: s.id },
    select: { sourceType: true, rootId: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  const latest = new Map<string, Date>();
  for (const m of mentions) if (!latest.has(m.rootId)) latest.set(m.rootId, m.createdAt);
  const beefIds = [...new Set(mentions.filter((m) => ["BEEF", "MESSAGE", "BET"].includes(m.sourceType)).map((m) => m.rootId))];
  const threadIds = [...new Set(mentions.filter((m) => m.sourceType === "THREAD" || m.sourceType === "COMMENT").map((m) => m.rootId))];

  const [beefs, threads] = await Promise.all([
    prisma.beef.findMany({
      where: { id: { in: beefIds.slice(0, 30) } },
      select: { id: true, claim: true, status: true, totalPot: true, sideVolume: true },
    }),
    prisma.forumThread.findMany({
      where: { id: { in: threadIds.slice(0, 30) } },
      select: { id: true, title: true, _count: { select: { comments: true } } },
    }),
  ]);
  const byLatest = <T extends { id: string }>(rows: T[]) =>
    rows.sort((a, b) => (latest.get(b.id)?.getTime() ?? 0) - (latest.get(a.id)?.getTime() ?? 0));

  return (
    <div className="min-h-screen">
      <header className="container-beef py-6">
        <div className="flex items-center justify-between">
          <Link href="/">
            <div className="cursor-pointer">
              <p className="section-label mb-2">OPINION MARKET</p>
              <h1 className="text-4xl font-bold tracking-tighter">BEEF</h1>
            </div>
          </Link>
          <AuthHeader />
        </div>
      </header>

      <main className="container-beef pb-16 max-w-4xl">
        <BackButton />
        <p className="section-label mt-4 mb-1">🔥 TOPIC</p>
        <h2 className="text-3xl font-bold tracking-tight">
          {s.name}
          {s.rising && <span className="ml-3 align-middle text-sm text-beef-orange">↑ RISING</span>}
        </h2>
        <p className="text-sm text-beef-text-muted mt-2">
          Talked about since {since(s.firstSeen)} · {s.daysRunning} {s.daysRunning === 1 ? "day" : "days"} running, active on{" "}
          {s.activeDays} of them
        </p>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-6">
          <Stat label="PEOPLE" value={s.people} sub={`${s.people24h} in the last 24h`} />
          <Stat label="MENTIONS" value={s.mentions} sub={`${s.mentions24h} in the last 24h`} />
          <Stat
            label="BACKED BY FACTS"
            value={`${pct(s.withReasons, s.analyzed)}%`}
            sub={`${pct(s.sourced, s.analyzed)}% cite a source`}
          />
          <Stat label="ON THE LINE" value={`$${s.staked.toLocaleString()}`} sub={`${s.debates} ${s.debates === 1 ? "Beef" : "Beefs"}`} />
        </div>

        <div className="mt-3">
          <SentimentBar s={s} />
        </div>

        <div className="grid md:grid-cols-2 gap-6 mt-8">
          <section>
            <p className="section-label mb-3">BEEFS ({beefIds.length})</p>
            {beefs.length === 0 && <p className="text-sm text-beef-text-muted">No Beefs on this yet.</p>}
            <div className="space-y-2">
              {byLatest(beefs).map((b) => (
                <Link key={b.id} href={`/beef/${b.id}`} className="block card-beef py-3 hover:border-beef-gold/50 transition-colors">
                  <p className="text-sm font-bold">{b.claim}</p>
                  <p className="text-xs text-beef-text-muted mt-1">
                    {b.status} · ${(b.totalPot + b.sideVolume).toLocaleString()} on the line
                  </p>
                </Link>
              ))}
            </div>
          </section>
          <section>
            <p className="section-label mb-3">ON THE MESSAGE BOARD ({threadIds.length})</p>
            {threads.length === 0 && <p className="text-sm text-beef-text-muted">No posts on this yet.</p>}
            <div className="space-y-2">
              {byLatest(threads).map((t) => (
                <Link key={t.id} href={`/forum/${t.id}`} className="block card-beef py-3 hover:border-beef-gold/50 transition-colors">
                  <p className="text-sm font-bold">{t.title}</p>
                  <p className="text-xs text-beef-text-muted mt-1">
                    {t._count.comments} {t._count.comments === 1 ? "reply" : "replies"}
                  </p>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
