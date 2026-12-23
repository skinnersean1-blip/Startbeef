export const dynamic = "force-dynamic";

import Link from "next/link";
import { Suspense } from "react";
import { prisma } from "@/lib/prisma";
import { AuthHeader } from "@/components/AuthHeader";
import { HeroCTA } from "@/components/HeroCTA";
import { BrowseBar } from "@/components/BrowseBar";
import { ForumPanel } from "@/components/ForumPanel";
import { MobileSwipePanels } from "@/components/MobileSwipePanels";
import { SearchBar } from "@/components/SearchBar";
import { NotificationPromptModal } from "@/components/NotificationPromptModal";

async function getStats() {
  try {
    const [openCount, livePotResult, spectatorResult, completedCount, startedCount] =
      await Promise.all([
        prisma.beef.count({ where: { status: "OPEN" } }),
        prisma.beef.aggregate({ where: { status: "LIVE" }, _sum: { totalPot: true } }),
        prisma.beef.aggregate({ _sum: { viewCount: true } }),
        prisma.beef.count({ where: { status: "COMPLETED" } }),
        prisma.beef.count({ where: { status: { in: ["LIVE", "JUDGING", "COMPLETED"] } } }),
      ]);

    const judgedRate =
      startedCount > 0 ? Math.round((completedCount / startedCount) * 100) : 100;

    return {
      livePot: livePotResult._sum.totalPot ?? 0,
      openCount,
      completedCount,
      spectators: spectatorResult._sum.viewCount ?? 0,
      judgedRate,
    };
  } catch {
    return { livePot: 0, openCount: 0, completedCount: 0, spectators: 0, judgedRate: 100 };
  }
}

async function getLeaderboard() {
  try {
    const topUsers = await prisma.user.findMany({
      where: { wins: { gt: 0 } },
      orderBy: { wins: "desc" },
      take: 5,
      select: {
        id: true,
        handle: true,
        username: true,
        wins: true,
        losses: true,
      },
    });
    return topUsers;
  } catch {
    return [];
  }
}

async function getFeed(category: string, sort: string) {
  const statusFilter =
    sort === "ending"
      ? { status: "LIVE" }
      : sort === "new"
      ? { status: "OPEN" }
      : { status: { in: ["OPEN", "LIVE"] } };

  // Handle multiple categories (comma-separated)
  const categories = category === "ALL" ? [] : category.split(",").filter(Boolean);

  // Build category filter - beef must match ANY of the selected categories
  const categoryFilter = categories.length > 0
    ? {
        OR: categories.map(cat => ({
          categories: { contains: cat }
        }))
      }
    : {};

  const orderBy =
    sort === "hot"     ? { totalPot: "desc" as const } :
    sort === "ending"  ? { endsAt: "asc" as const } :
    sort === "new"     ? { createdAt: "desc" as const } :
                         { updatedAt: "desc" as const };

  try {
    return await prisma.beef.findMany({
      where: { ...statusFilter, ...categoryFilter },
      orderBy,
      take: 20,
      include: {
        challenger: { select: { id: true, handle: true, username: true, isAnonymous: true, anonHandle: true, wins: true, losses: true } },
        responder:  { select: { id: true, handle: true, username: true, isAnonymous: true, anonHandle: true } },
        _count:     { select: { messages: true } },
      },
    });
  } catch {
    return [];
  }
}

async function getCompletedBeefs(category: string) {
  // Handle multiple categories (comma-separated)
  const categories = category === "ALL" ? [] : category.split(",").filter(Boolean);

  // Build category filter - beef must match ANY of the selected categories
  const categoryFilter = categories.length > 0
    ? {
        OR: categories.map(cat => ({
          categories: { contains: cat }
        }))
      }
    : {};

  try {
    return await prisma.beef.findMany({
      where: { status: "COMPLETED", ...categoryFilter },
      orderBy: { updatedAt: "desc" as const },
      take: 10,
      include: {
        challenger: { select: { id: true, handle: true, username: true, isAnonymous: true, anonHandle: true, wins: true, losses: true } },
        responder:  { select: { id: true, handle: true, username: true, isAnonymous: true, anonHandle: true } },
        _count:     { select: { messages: true } },
      },
    });
  } catch {
    return [];
  }
}

function timeLeft(endsAt: Date) {
  const ms = endsAt.getTime() - Date.now();
  if (ms <= 0) return "AWAITING JUDGMENT";
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}

function timeAgo(date: Date) {
  const s = Math.floor((Date.now() - date.getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ cat?: string; sort?: string }>;
}) {
  const { cat, sort } = await searchParams;
  const category = cat || "ALL";
  const sortKey  = sort || "hot";

  const [stats, feed, completedBeefs, leaderboard] = await Promise.all([
    getStats(),
    getFeed(category, sortKey),
    getCompletedBeefs(category),
    getLeaderboard(),
  ]);

  return (
    <div className="min-h-screen" style={{ background: "radial-gradient(ellipse 160% 120% at 85% 95%, rgba(212,165,116,0.38) 0%, rgba(196,140,60,0.18) 35%, rgba(196,140,60,0.06) 65%, transparent 100%)" }}>
      <NotificationPromptModal />
      {/* Header */}
      <header className="container-beef py-6 sm:py-8">
        {/* Mobile: stacked layout */}
        <div className="flex items-center justify-between gap-4 mb-4 sm:mb-0">
          <div className="flex-shrink-0">
            <p className="section-label mb-1 text-[10px] sm:text-xs">TALK SHIT, MAKE MONEY</p>
            <h1 className="text-5xl sm:text-7xl lg:text-8xl font-bold tracking-tighter leading-none text-beef-text">
              BEEF
            </h1>
          </div>
          <div className="flex items-center gap-3 flex-shrink-0">
            <SearchBar />
            <Link href="/about" className="hidden sm:block text-beef-text-muted text-xs tracking-widest hover:text-beef-gold transition-colors">HOW IT WORKS</Link>
            <AuthHeader />
          </div>
        </div>

        {/* Hero copy + CTA */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mt-2 sm:mt-4">
          <div className="max-w-xl">
            <h2 className="text-lg sm:text-2xl font-bold leading-tight mb-1">
              OPINION MARKET
            </h2>
            <p className="text-beef-text-muted text-xs sm:text-sm leading-relaxed">
              Speak your mind. Fight your corner. Get paid — or watch it all go down.
            </p>
          </div>
          <div className="flex-shrink-0">
            <HeroCTA />
          </div>
        </div>
      </header>

      {/* Browse / Sort bar */}
      <Suspense>
        <BrowseBar />
      </Suspense>

      {/* Stats strip */}
      <section className="container-beef py-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="card-beef py-5">
            <p className="section-label mb-2">LIVE POT</p>
            <p className="text-3xl font-bold text-beef-gold">
              ${stats.livePot.toLocaleString()}
            </p>
          </div>
          <Link href="/challenges">
            <div className="card-beef py-5 hover:border-beef-gold/50 transition-colors cursor-pointer">
              <p className="section-label mb-2">OPEN CHALLENGES</p>
              <p className="text-3xl font-bold">{stats.openCount}</p>
            </div>
          </Link>
          <div className="card-beef py-5">
            <p className="section-label mb-3">LEADER BOARD</p>
            {leaderboard.length > 0 ? (
              <div className="space-y-2">
                {leaderboard.map((user, index) => (
                  <div key={user.id} className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-beef-gold font-bold w-5">#{index + 1}</span>
                      <span className="text-beef-text">@{user.handle || user.username}</span>
                    </div>
                    <span className="text-beef-text-muted">{user.wins}W-{user.losses}L</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-beef-text-muted">No wins yet</p>
            )}
          </div>
          <a href="#settled">
            <div className="card-beef py-5 hover:border-beef-gold/50 transition-colors cursor-pointer">
              <p className="section-label mb-2">SETTLED CHALLENGES</p>
              <p className="text-3xl font-bold">{stats.completedCount}</p>
            </div>
          </a>
        </div>
      </section>

      {/* Beefs left, forum right on desktop; swipe between them on phones */}
      <section id="feed" className="container-beef py-6 pb-24">
        <MobileSwipePanels
          leftClassName="flex-1 min-w-0"
          rightClassName="lg:w-[46%] lg:sticky lg:top-6 shrink-0"
          right={<ForumPanel />}
          left={
          /* Left: Beef tiles */
          <div>
            {feed.length === 0 ? (
              <div className="card-beef text-center py-20">
                <p className="text-3xl font-bold mb-4">NO BEEFS YET.</p>
                <p className="text-beef-text-muted mb-8">Someone has to go first.</p>
                <Link href="/beef/new">
                  <button className="btn-primary">START A BEEF</button>
                </Link>
              </div>
            ) : (() => {
              const live = feed.filter((b) => b.status === "LIVE");
              const open = feed.filter((b) => b.status !== "LIVE");

              const BeefTile = ({ beef }: { beef: typeof feed[0] }) => {
                const categories: string[] = JSON.parse(beef.categories || "[]");
                const isLive = beef.status === "LIVE";
                const challengerName = (beef as any).challengerIsAnon || beef.challenger.isAnonymous
                  ? (beef.challenger.anonHandle ?? "GHOST")
                  : `@${beef.challenger.handle || beef.challenger.username}`;
                const responderName = beef.responder
                  ? ((beef as any).responderIsAnon || beef.responder.isAnonymous
                      ? (beef.responder.anonHandle ?? "GHOST")
                      : `@${beef.responder.handle || beef.responder.username}`)
                  : null;

                return (
                  <Link href={`/beef/${beef.id}`}>
                    <div className={`flex flex-col h-full rounded-xl border p-5 cursor-pointer transition-all duration-150 hover:border-beef-gold/60 hover:-translate-y-0.5 ${
                      isLive
                        ? "bg-beef-bg-card border-beef-orange/40 shadow-[0_0_20px_rgba(201,122,56,0.08)]"
                        : "bg-beef-bg-card border-beef-border"
                    }`}>
                      <div className="flex items-center gap-2 mb-3 flex-wrap min-h-[20px]">
                        {isLive && (
                          <span className="text-xs font-bold text-beef-orange tracking-widest">● LIVE</span>
                        )}
                        {categories.slice(0, 2).map((cat) => (
                          <span key={cat} className="text-xs text-beef-gold bg-beef-gold/10 px-2 py-0.5 font-bold tracking-widest">
                            [{cat}]
                          </span>
                        ))}
                      </div>
                      <p className="text-base font-bold leading-snug mb-4 flex-1">
                        &ldquo;{beef.claim.length > 120 ? beef.claim.slice(0, 120) + "…" : beef.claim}&rdquo;
                      </p>
                      <div className="border-t border-beef-border/50 pt-3 mt-auto">
                        <div className="flex items-end justify-between mb-2">
                          <div>
                            <p className="text-xs text-beef-text-muted tracking-widest mb-0.5">POT</p>
                            <p className="text-2xl font-bold text-beef-gold">${beef.totalPot}</p>
                          </div>
                          <div className="text-right">
                            {isLive && beef.endsAt && (
                              <p className="text-xs text-beef-orange font-bold">{timeLeft(beef.endsAt)}</p>
                            )}
                            {beef.status === "COMPLETED" && beef.winnerId && (
                              <p className="text-xs font-bold text-beef-gold">
                                🏆 {beef.winnerId === beef.challengerId ? challengerName : responderName}
                              </p>
                            )}
                            {beef.status === "JUDGING" && (
                              <p className="text-xs text-beef-orange font-bold">JUDGING...</p>
                            )}
                            {beef.status === "OPEN" && (
                              <p className="text-xs text-beef-text-muted">{timeAgo(beef.createdAt)}</p>
                            )}
                            {beef._count.messages > 0 && (
                              <p className="text-xs text-beef-text-muted mt-0.5">
                                {beef._count.messages} msg{beef._count.messages !== 1 ? "s" : ""}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-beef-text-muted truncate">
                          <span className="text-beef-gold font-bold truncate">{challengerName}</span>
                          {responderName && (
                            <>
                              <span className="font-bold shrink-0">vs</span>
                              <span className="truncate">{responderName}</span>
                            </>
                          )}
                          {!beef.responder && (
                            <span className="shrink-0 px-2 py-0.5 border border-dashed border-beef-border">
                              OPEN SEAT
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              };

              return (
                <div className="space-y-8">
                  {live.length > 0 && (
                    <div>
                      <div className="flex items-center gap-4 mb-4">
                        <p className="section-label text-beef-orange">● LIVE BEEFS</p>
                        <div className="flex-1 border-t border-beef-orange/20" />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {live.map((beef) => <BeefTile key={beef.id} beef={beef} />)}
                      </div>
                    </div>
                  )}
                  {open.length > 0 && (
                    <div>
                      <div className="flex items-center gap-4 mb-4">
                        <p className="section-label">OPEN CHALLENGES</p>
                        <div className="flex-1 border-t border-beef-border/40" />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {open.map((beef) => <BeefTile key={beef.id} beef={beef} />)}
                      </div>
                    </div>
                  )}

                  {/* Decorative Divider */}
                  {completedBeefs.length > 0 && (live.length > 0 || open.length > 0) && (
                    <div className="relative py-12">
                      <div className="absolute inset-0 flex items-center">
                        <div className="w-full border-t border-beef-border/30"></div>
                      </div>
                      <div className="relative flex justify-center">
                        <span className="bg-beef-bg px-6 text-beef-text-muted text-xs tracking-[0.3em] font-bold">
                          ✦ SETTLED ✦
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Completed Beefs */}
                  {completedBeefs.length > 0 && (
                    <div id="settled" className="grid grid-cols-1 sm:grid-cols-2 gap-4 opacity-75">
                      {completedBeefs.map((beef) => <BeefTile key={beef.id} beef={beef} />)}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
          }
        />
      </section>

      <footer className="container-beef py-10 border-t border-beef-border">
        <div className="flex justify-between items-center">
          <p className="text-beef-text-muted text-xs tracking-widest">
            © 2026 BEEF. TALK SHIT, MAKE MONEY.
          </p>
          <div className="flex gap-6 text-xs">
            <Link href="/about" className="text-beef-text-muted hover:text-beef-gold transition-colors tracking-widest">ABOUT</Link>
            <Link href="/rules" className="text-beef-text-muted hover:text-beef-gold transition-colors tracking-widest">RULES</Link>
            <Link href="/verdict" className="text-beef-text-muted hover:text-beef-gold transition-colors tracking-widest">THE VERDICT</Link>
            <Link href="/terms" className="text-beef-text-muted hover:text-beef-gold transition-colors tracking-widest">TERMS</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
