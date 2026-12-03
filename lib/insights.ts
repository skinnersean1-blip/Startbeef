import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { realUserWhere } from "@/lib/accounting";
import { reportingPeriods } from "@/lib/businessTime";

// Debates between real people only. Pre-launch debates between real users are kept: the money was
// play money, but the opinions and engagement were genuine.
export const realDebateWhere: Prisma.BeefWhereInput = {
  challenger: realUserWhere,
  OR: [{ responderId: null }, { responder: realUserWhere }],
};

export type InsightsPeriod = "day" | "week" | "ytd" | "all";

export function periodRange(period: InsightsPeriod): { from: Date | null; to: Date } {
  const p = reportingPeriods();
  if (period === "day") return p.yesterday;
  if (period === "week") return p.lastWeek;
  if (period === "ytd") return p.ytd;
  return { from: null, to: new Date() };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// Judgment time = when the winner's payout was written; Beef has no judgedAt column.
async function judgedBeefIds(from: Date | null, to: Date) {
  const rows = await prisma.transaction.findMany({
    where: { type: "PAYOUT", relatedBeefId: { not: null }, createdAt: { ...(from ? { gte: from } : {}), lt: to } },
    select: { relatedBeefId: true },
  });
  return [...new Set(rows.map((r) => r.relatedBeefId!))];
}

export async function getDebateActivity() {
  const p = reportingPeriods();
  const judgedIn = async (from: Date, to: Date) => {
    const ids = await judgedBeefIds(from, to);
    return ids.length ? prisma.beef.count({ where: { AND: [realDebateWhere, { id: { in: ids } }] } }) : 0;
  };
  const [pending, inProgress, prevDay, prevWeek, ytd] = await Promise.all([
    prisma.beef.count({
      where: { AND: [realDebateWhere, { OR: [{ status: "JUDGING" }, { status: "LIVE", endsAt: { lt: new Date() } }] }] },
    }),
    prisma.beef.count({ where: { AND: [realDebateWhere, { status: "LIVE", endsAt: { gte: new Date() } }] } }),
    judgedIn(p.yesterday.from, p.yesterday.to),
    judgedIn(p.lastWeek.from, p.lastWeek.to),
    judgedIn(p.ytd.from, p.ytd.to),
  ]);
  return { pending, inProgress, prevDay, prevWeek, ytd };
}

// Common English filler plus site words that appear in nearly every claim.
const STOPWORDS = new Set(
  ("a about above after again against all am an and any are aren't as at be because been before being below between both but by " +
   "can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had hadn't has hasn't " +
   "have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is isn't " +
   "it it's its itself let's me more most mustn't my myself no nor not of off on once only or other ought our ours ourselves out over own " +
   "same shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there there's " +
   "these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll we're we've were " +
   "weren't what what's when when's where where's which while who who's whom why why's will with won't would wouldn't you you'd you'll " +
   "you're you've your yours yourself yourselves just like really think going gonna get got one also even ever every much many way still " +
   "better best worse worst good bad great right wrong yes yeah fight prove beef debate change mind anyone everyone people thing things " +
   "never always year years time make made say said will now new old back know win wins won lose loses lost beat beats " +
   "within without next last first again soon least less two three four five six seven eight nine ten hundred thousand million " +
   "billion percent").split(/\s+/)
);

function termsOf(claim: string): string[] {
  const words = claim
    .toLowerCase()
    .replace(/[“”"]/g, " ")
    .replace(/[^a-z0-9'\s-]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ""))
    .filter(Boolean);
  const keep = (w: string) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w);
  const out = new Set<string>();
  words.forEach((w, i) => {
    if (keep(w)) out.add(w);
    const next = words[i + 1];
    if (next && keep(w) && keep(next)) out.add(`${w} ${next}`);
  });
  return [...out];
}

export async function getInsights(period: InsightsPeriod) {
  const { from, to } = periodRange(period);
  const createdAt = { ...(from ? { gte: from } : {}), lt: to };

  const debates = await prisma.beef.findMany({
    where: { AND: [realDebateWhere, { createdAt }] },
    select: {
      id: true, claim: true, categories: true, ante: true, totalPot: true, sideVolume: true, status: true,
      challengerId: true, responderId: true, winnerId: true, createdAt: true, durationHours: true,
      _count: { select: { messages: true } },
      sidecards: { select: { userId: true, predictedWinnerId: true, stake: true } },
    },
  });

  const rows = debates.map((d) => {
    let categories: string[] = [];
    try { categories = JSON.parse(d.categories || "[]"); } catch { /* malformed legacy value */ }
    const started = d.status !== "OPEN" && d.status !== "CANCELLED" && !!d.responderId;
    const sideTotal = d.sidecards.reduce((s, c) => s + c.stake, 0);
    const onChallenger = d.sidecards.filter((c) => c.predictedWinnerId === d.challengerId).reduce((s, c) => s + c.stake, 0);
    const onResponder = sideTotal - onChallenger;
    const hasBothSides = onChallenger > 0 && onResponder > 0;
    const split = sideTotal > 0 ? 1 - Math.abs(onChallenger - onResponder) / sideTotal : null;
    const judged = d.status === "COMPLETED" && !!d.winnerId;
    const crowdFavorite = onChallenger === onResponder ? null : onChallenger > onResponder ? d.challengerId : d.responderId;
    return {
      id: d.id,
      claim: d.claim,
      categories: categories.length ? categories : ["UNCATEGORIZED"],
      status: d.status,
      staked: round2((started ? d.ante * 2 : 0) + sideTotal),
      pot: started ? d.ante * 2 : 0,
      messages: d._count.messages,
      sideBets: d.sidecards.length,
      entries: d._count.messages + d.sidecards.length,
      participants: new Set([d.challengerId, d.responderId, ...d.sidecards.map((c) => c.userId)].filter(Boolean) as string[]),
      split,
      hasBothSides,
      judged,
      claimUpheld: judged ? d.winnerId === d.challengerId : null,
      upset: judged && crowdFavorite !== null && crowdFavorite !== d.winnerId,
      crowdShareOnLoser: judged && sideTotal > 0
        ? (d.winnerId === d.challengerId ? onResponder : onChallenger) / sideTotal
        : null,
      sideTotal: round2(sideTotal),
    };
  });

  // Category rollup (a debate in two categories counts toward both).
  const cat = new Map<string, {
    debates: number; started: number; staked: number; potSum: number; messages: number; entries: number;
    participants: Set<string>; splitSum: number; splitN: number; judged: number; upheld: number; upsets: number;
  }>();
  for (const r of rows) {
    for (const c of r.categories) {
      const m = cat.get(c) ?? { debates: 0, started: 0, staked: 0, potSum: 0, messages: 0, entries: 0, participants: new Set(), splitSum: 0, splitN: 0, judged: 0, upheld: 0, upsets: 0 };
      m.debates++;
      if (r.pot > 0) { m.started++; m.potSum += r.pot; }
      m.staked += r.staked;
      m.messages += r.messages;
      m.entries += r.entries;
      r.participants.forEach((p) => m.participants.add(p));
      if (r.split !== null) { m.splitSum += r.split; m.splitN++; }
      if (r.judged) { m.judged++; if (r.claimUpheld) m.upheld++; if (r.upset) m.upsets++; }
      cat.set(c, m);
    }
  }
  const categories = [...cat.entries()]
    .map(([name, m]) => ({
      name,
      debates: m.debates,
      staked: round2(m.staked),
      avgPot: m.started ? round2(m.potSum / m.started) : 0,
      entries: m.entries,
      avgEntries: m.debates ? Math.round((m.entries / m.debates) * 10) / 10 : 0,
      participants: m.participants.size,
      crowdSplit: m.splitN ? Math.round((m.splitSum / m.splitN) * 100) : null,
      judged: m.judged,
      claimsUpheld: m.judged ? Math.round((m.upheld / m.judged) * 100) : null,
      upsets: m.upsets,
    }))
    .sort((a, b) => b.debates - a.debates || b.staked - a.staked);

  // Trending terms: counted once per debate, ranked by debates then money.
  const termMap = new Map<string, { debates: number; staked: number; entries: number; categories: Map<string, number> }>();
  for (const r of rows) {
    for (const t of termsOf(r.claim)) {
      const m = termMap.get(t) ?? { debates: 0, staked: 0, entries: 0, categories: new Map() };
      m.debates++;
      m.staked += r.staked;
      m.entries += r.entries;
      r.categories.forEach((c) => m.categories.set(c, (m.categories.get(c) ?? 0) + 1));
      termMap.set(t, m);
    }
  }
  const terms = [...termMap.entries()]
    .filter(([t, m]) => !t.includes(" ") || m.debates >= 2)
    .map(([term, m]) => ({
      term,
      debates: m.debates,
      staked: round2(m.staked),
      entries: m.entries,
      topCategory: [...m.categories.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    }))
    .sort((a, b) => b.debates - a.debates || b.staked - a.staked || b.entries - a.entries)
    .slice(0, 25);

  const brief = (r: (typeof rows)[number]) => ({
    id: r.id, claim: r.claim, categories: r.categories, status: r.status,
    staked: r.staked, entries: r.entries, messages: r.messages, sideBets: r.sideBets,
    crowdSplit: r.split === null ? null : Math.round(r.split * 100),
    crowdShareOnLoser: r.crowdShareOnLoser === null ? null : Math.round(r.crowdShareOnLoser * 100),
  });
  const top = <T,>(list: T[], n = 5) => list.slice(0, n);

  const allParticipants = new Set<string>();
  rows.forEach((r) => r.participants.forEach((p) => allParticipants.add(p)));
  const byDebates = categories[0] ?? null;
  const byStakes = [...categories].sort((a, b) => b.staked - a.staked)[0] ?? null;

  return {
    period,
    range: { from: from?.toISOString() ?? null, to: to.toISOString() },
    headline: {
      debates: rows.length,
      staked: round2(rows.reduce((s, r) => s + r.staked, 0)),
      participants: allParticipants.size,
      entries: rows.reduce((s, r) => s + r.entries, 0),
      topCategoryByDebates: byDebates ? { name: byDebates.name, debates: byDebates.debates } : null,
      topCategoryByStakes: byStakes && byStakes.staked > 0 ? { name: byStakes.name, staked: byStakes.staked } : null,
    },
    categories,
    terms,
    lists: {
      mostEntries: top([...rows].filter((r) => r.entries > 0).sort((a, b) => b.entries - a.entries).map(brief)),
      highestStakes: top([...rows].filter((r) => r.staked > 0).sort((a, b) => b.staked - a.staked).map(brief)),
      mostContested: top([...rows].filter((r) => r.hasBothSides).sort((a, b) => (b.split ?? 0) - (a.split ?? 0) || b.sideTotal - a.sideTotal).map(brief)),
      upsets: top([...rows].filter((r) => r.upset).sort((a, b) => (b.crowdShareOnLoser ?? 0) - (a.crowdShareOnLoser ?? 0)).map(brief)),
    },
  };
}
