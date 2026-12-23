"use client";

import { useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { TopicsTab } from "@/components/admin/TopicsTab";

// ── Types ─────────────────────────────────────────────────────────────────────

type Tab = "overview" | "users" | "beefs" | "withdrawals" | "fees" | "insights" | "topics" | "interests" | "flagged";

type FeeMonth = {
  month: string;
  earned: number;
  feeCount: number;
  transferred: number;
  owed: number;
  lastTransferredAt: string | null;
  isCurrentMonth: boolean;
};

type PlayedPeriod = { total: number; antes: number; sideBets: number; beefsStarted: number; label: string };

type Stats = {
  accountingStart: string;
  debateActivity: { pending: number; inProgress: number; prevDay: number; prevWeek: number; ytd: number };
  moneyInPlay: {
    current: { total: number; livePots: number; liveSideBets: number; liveBeefs: number; openAntes: number; openBeefs: number };
    yesterday: PlayedPeriod;
    lastWeek: PlayedPeriod;
    ytd: PlayedPeriod;
  };
  engagement: {
    totalUsers: number;
    testUsers: number;
    totalBeefs: number;
    openBeefs: number;
    liveBeefs: number;
    completedBeefs: number;
    newUsersThisWeek: number;
    judgedRate: number;
  };
  real: {
    userFunds: number;
    inPlay: number;
    feesEarned: number;
    feesUntransferred: number;
    shouldBeInStripe: number;
    deposits: number;
    withdrawals: number;
    potVolume: number;
    beefsStarted: number;
  };
  test: {
    testAccountBalances: number;
    deposits: number;
    withdrawals: number;
    payouts: number;
    fees: number;
    potVolume: number;
  };
};

type User = {
  id: string;
  email: string | null;
  handle: string | null;
  username: string;
  anonHandle: string | null;
  isAnonymous: boolean;
  bankBalance: number;
  wins: number;
  losses: number;
  totalEarnings: number;
  isVerified: boolean;
  createdAt: string;
  _count: { challengesCreated: number; challengesAccepted: number };
};

type Beef = {
  id: string;
  claim: string;
  status: string;
  totalPot: number;
  categories: string;
  createdAt: string;
  challengerIsAnon: boolean;
  responderIsAnon: boolean;
  aiConfidence?: number | null;
  challenger: { handle: string | null; username: string; anonHandle: string | null; isAnonymous: boolean };
  responder:  { handle: string | null; username: string; anonHandle: string | null; isAnonymous: boolean } | null;
};

type Withdrawal = {
  id: string;
  amount: number;
  status: string;
  createdAt: string;
  user: { email: string | null; handle: string | null; username: string; anonHandle: string | null; isAnonymous: boolean; bankBalance: number } | null;
};

type InsightDebate = {
  id: string; claim: string; categories: string[]; status: string; staked: number; entries: number;
  messages: number; sideBets: number; crowdSplit: number | null; crowdShareOnLoser: number | null;
};

type InsightsData = {
  period: "day" | "week" | "ytd" | "all";
  headline: {
    debates: number; staked: number; participants: number; entries: number;
    topCategoryByDebates: { name: string; debates: number } | null;
    topCategoryByStakes: { name: string; staked: number } | null;
  };
  categories: {
    name: string; debates: number; staked: number; avgPot: number; entries: number; avgEntries: number;
    participants: number; crowdSplit: number | null; judged: number; claimsUpheld: number | null; upsets: number;
  }[];
  terms: { term: string; debates: number; staked: number; entries: number; topCategory: string | null }[];
  lists: { mostEntries: InsightDebate[]; highestStakes: InsightDebate[]; mostContested: InsightDebate[]; upsets: InsightDebate[] };
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function displayName(
  user: { handle: string | null; username: string; anonHandle: string | null; isAnonymous: boolean },
  isAnonBeef = false
) {
  return user.isAnonymous || isAnonBeef ? (user.anonHandle ?? "GHOST") : `@${user.handle || user.username}`;
}

function fmt(n: number) { return `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }

function timeAgo(date: string) {
  const s = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const STATUS_COLOR: Record<string, string> = {
  OPEN:      "text-amber-600 bg-amber-50",
  LIVE:      "text-orange-500 bg-orange-50",
  JUDGING:   "text-blue-500 bg-blue-50",
  COMPLETED: "text-gray-400 bg-gray-100",
};

// ── Tab components ────────────────────────────────────────────────────────────

function OverviewTab({ stats }: { stats: Stats | null }) {
  const [books, setBooks] = useState<"real" | "test">("real");
  const [backfillLoading, setBackfillLoading] = useState(false);
  const [backfillResult, setBackfillResult] = useState<string | null>(null);

  async function triggerBackfill() {
    if (!confirm("This will grandfather the original 7 users with free membership and 3 invite codes each. Continue?")) {
      return;
    }

    setBackfillLoading(true);
    setBackfillResult(null);

    try {
      const res = await fetch("/api/admin/backfill-founding-members", {
        method: "POST",
        credentials: "include",
      });

      const data = await res.json();

      if (res.ok) {
        setBackfillResult(`✅ Success! Processed ${data.processed} users and sent ${data.emailsSent.length} emails.`);
      } else {
        setBackfillResult(`❌ Error: ${data.error}`);
      }
    } catch (error) {
      setBackfillResult(`❌ Failed: ${error instanceof Error ? error.message : "Unknown error"}`);
    } finally {
      setBackfillLoading(false);
    }
  }

  if (!stats) return <Spinner />;
  const e = stats.engagement;
  const since = new Date(stats.accountingStart).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  const engagementTiles = [
    { label: "REGISTERED USERS", value: e.totalUsers.toLocaleString(), sub: `${e.totalUsers - e.testUsers} production · ${e.testUsers} test · ${e.newUsersThisWeek} new (7d)` },
    { label: "TOTAL DEBATES",    value: e.totalBeefs.toLocaleString(), sub: `${e.liveBeefs} in progress · ${e.openBeefs} open · ${e.completedBeefs} judged · all accounts` },
  ];

  const mip = stats.moneyInPlay;
  const da = stats.debateActivity;
  const debateTiles = [
    { label: "JUDGMENTS PENDING",  value: da.pending.toLocaleString(),  sub: `Clock expired, awaiting verdict · ${da.inProgress} still in progress` },
    { label: "JUDGED PRIOR DAY",   value: da.prevDay.toLocaleString(),  sub: mip.yesterday.label },
    { label: "JUDGED PRIOR WEEK",  value: da.prevWeek.toLocaleString(), sub: mip.lastWeek.label },
    { label: "JUDGED YTD",         value: da.ytd.toLocaleString(),      sub: "Since Jan 1 · includes pre-launch debates between real users" },
  ];
  const volumeSub = (p: PlayedPeriod) =>
    `${p.label} · ${plural(p.beefsStarted, "debate")} · ${fmt(p.antes)} entry stakes · ${fmt(p.sideBets)} prediction market`;
  const moneyTiles = [
    {
      label: "OPEN STAKES",
      value: fmt(mip.current.total),
      sub: `${fmt(mip.current.livePots + mip.current.liveSideBets)} committed across ${plural(mip.current.liveBeefs, "active debate")} (incl. ${fmt(mip.current.liveSideBets)} prediction market) · ${fmt(mip.current.openAntes)} pending across ${plural(mip.current.openBeefs, "open challenge")}`,
    },
    { label: "PRIOR DAY VOLUME",  value: fmt(mip.yesterday.total), sub: volumeSub(mip.yesterday) },
    { label: "PRIOR WEEK VOLUME", value: fmt(mip.lastWeek.total),  sub: volumeSub(mip.lastWeek) },
    { label: "YTD VOLUME",        value: fmt(mip.ytd.total),       sub: volumeSub(mip.ytd) },
  ];

  const realTiles = [
    { label: "EXPECTED PROCESSOR BALANCE", value: fmt(stats.real.shouldBeInStripe), sub: "Customer balances + committed stakes + unremitted fees. Reconcile against the Stripe balance." },
    { label: "CUSTOMER BALANCES",          value: fmt(stats.real.userFunds),        sub: "Liability owed to production accounts" },
    { label: "MEMBERSHIP FEE REVENUE",     value: fmt(stats.real.feesEarned),       sub: `${fmt(stats.real.feesUntransferred)} pending transfer to Operations` },
    { label: "DEPOSITS / WITHDRAWALS",     value: `${fmt(stats.real.deposits)} / ${fmt(stats.real.withdrawals)}`, sub: `Since ${since}` },
  ];

  const testTiles = [
    { label: "STAKE VOLUME",          value: fmt(stats.test.potVolume),           sub: "Test-mode debates (stakes were not collected)" },
    { label: "PAYOUTS",               value: fmt(stats.test.payouts),             sub: "Credited to winners from uncollected stakes" },
    { label: "DEPOSITS / WITHDRAWALS", value: `${fmt(stats.test.deposits)} / ${fmt(stats.test.withdrawals)}`, sub: "Primarily Stripe test-mode transactions; $25 of live deposits carried into production" },
    { label: "FEE REVENUE",           value: fmt(stats.test.fees),                sub: "From test-mode prediction-market positions. Not remitted." },
    { label: "TEST ACCOUNT BALANCES", value: fmt(stats.test.testAccountBalances), sub: "Non-monetary balances on test accounts" },
  ];

  const tile = (t: { label: string; value: string; sub: string }, muted = false) => (
    <div key={t.label} className={`border rounded-xl p-6 shadow-sm ${muted ? "bg-gray-50 border-gray-200" : "bg-white border-gray-200"}`}>
      <p className="text-xs font-bold tracking-widest text-gray-400 mb-2">{t.label}</p>
      <p className={`text-3xl font-bold ${muted ? "text-gray-500" : "text-orange-500"}`}>{t.value}</p>
      <p className="text-xs text-gray-400 mt-1">{t.sub}</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-bold tracking-widest text-gray-500 mb-3">PLATFORM ACTIVITY</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{engagementTiles.map((t) => tile(t))}</div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <p className="text-xs font-bold tracking-widest text-gray-500">DEBATE ACTIVITY</p>
          <p className="text-xs text-gray-400">Debates between production accounts · Pacific Time (PT)</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">{debateTiles.map((t) => tile(t))}</div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <p className="text-xs font-bold tracking-widest text-gray-500">STAKE VOLUME</p>
          <p className="text-xs text-gray-400">Production accounts · Pacific Time (PT) · Auto-refresh 30s</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">{moneyTiles.map((t) => tile(t))}</div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
          <p className="text-xs font-bold tracking-widest text-gray-500">FINANCIAL SUMMARY</p>
          <div className="inline-flex rounded-full border border-gray-200 p-0.5 bg-white">
            {(["real", "test"] as const).map((b) => (
              <button
                key={b}
                onClick={() => setBooks(b)}
                className={`text-xs font-bold tracking-widest px-3 py-1 rounded-full transition-colors ${
                  books === b ? (b === "real" ? "bg-orange-500 text-white" : "bg-gray-600 text-white") : "text-gray-500 hover:text-gray-800"
                }`}
              >
                {b === "real" ? "PRODUCTION" : "TEST"}
              </button>
            ))}
          </div>
        </div>
        <p className="text-xs text-gray-400 mb-3">
          {books === "real"
            ? `Production activity since ${since}. Test accounts excluded.`
            : `Pre-launch test activity before ${since}. Reference only; not real funds.`}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {books === "real" ? realTiles.map((t) => tile(t)) : testTiles.map((t) => tile(t, true))}
        </div>
      </div>

      <EmailDeliveryPanel />

      {/* Admin Actions */}
      <div className="bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-200 rounded-xl p-6">
        <p className="text-xs font-bold tracking-widest text-orange-600 mb-3">ADMIN ACTIONS</p>
        <div className="space-y-3">
          <div>
            <button
              onClick={triggerBackfill}
              disabled={backfillLoading}
              className="bg-orange-500 hover:bg-orange-600 disabled:bg-gray-400 text-white font-bold py-2 px-4 rounded-lg text-sm transition-colors"
            >
              {backfillLoading ? "Processing..." : "🎁 Grandfather Original Users"}
            </button>
            <p className="text-xs text-gray-600 mt-2">
              Grant free membership + 3 invite codes to original 7 users
            </p>
            {backfillResult && (
              <p className={`text-sm mt-2 font-medium ${backfillResult.startsWith("✅") ? "text-green-600" : "text-red-600"}`}>
                {backfillResult}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function UsersTab() {
  const [users, setUsers]   = useState<User[]>([]);
  const [search, setSearch] = useState("");
  const [page, setPage]     = useState(1);
  const [total, setTotal]   = useState(0);
  const [pages, setPages]   = useState(1);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [creditingId, setCreditingId] = useState<string | null>(null);
  const [creditAmount, setCreditAmount] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/admin/users?q=${encodeURIComponent(search)}&page=${page}`);
    const data = await res.json();
    setUsers(data.users ?? []);
    setTotal(data.total ?? 0);
    setPages(data.pages ?? 1);
    setLoading(false);
  }, [search, page]);

  useEffect(() => { load(); }, [load]);

  async function toggleVerify(id: string, current: boolean) {
    setUpdating(id);
    await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: current ? "unverify" : "verify" }),
    });
    setUpdating(null);
    load();
  }

  async function creditBalance(id: string) {
    const amt = parseFloat(creditAmount);
    if (!amt || amt <= 0) return;
    setUpdating(id);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "credit", amount: amt, note: "admin-credit" }),
    });
    setUpdating(null);
    if (res.ok) { setMsg(`Credited $${amt.toFixed(2)}`); setCreditingId(null); setCreditAmount(""); load(); }
    else { const d = await res.json(); setMsg(d.error || "Failed"); }
  }

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <input
          type="text"
          placeholder="Search email, handle, username..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="flex-1 px-4 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-orange-400 text-gray-900 transition-colors"
        />
        <span className="text-xs text-gray-400 whitespace-nowrap">{total} users</span>
      </div>

      {msg && <div className="mb-3 text-xs text-orange-500">{msg}</div>}

      {loading ? <Spinner /> : (
        <div className="space-y-2">
          {users.map((u) => (
            <div key={u.id} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-bold text-sm text-gray-900">
                      {u.isAnonymous ? (u.anonHandle ?? "GHOST") : `@${u.handle || u.username}`}
                    </p>
                    {u.isAnonymous && <span className="text-xs text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">GHOST</span>}
                    {u.isVerified  && <span className="text-xs text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">VERIFIED</span>}
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">{u.email}</p>
                  <div className="flex items-center gap-3 mt-1 text-xs text-gray-400">
                    <span>Bank: <span className="text-orange-500 font-bold">{fmt(u.bankBalance)}</span></span>
                    <span>{u.wins}W / {u.losses}L</span>
                    <span>{u._count.challengesCreated + u._count.challengesAccepted} beefs</span>
                    <span>{timeAgo(u.createdAt)}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1 items-end shrink-0">
                  <button
                    onClick={() => toggleVerify(u.id, u.isVerified)}
                    disabled={updating === u.id}
                    className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg hover:border-orange-400 hover:text-orange-500 transition-colors disabled:opacity-40 whitespace-nowrap"
                  >
                    {updating === u.id ? "..." : u.isVerified ? "Unverify" : "Verify"}
                  </button>
                  {creditingId === u.id ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min="1"
                        max="10000"
                        step="1"
                        placeholder="$"
                        value={creditAmount}
                        onChange={(e) => setCreditAmount(e.target.value)}
                        className="w-16 px-2 py-1 text-xs border border-gray-200 rounded focus:outline-none focus:border-orange-400"
                      />
                      <button
                        onClick={() => creditBalance(u.id)}
                        disabled={updating === u.id}
                        className="text-xs px-2 py-1 bg-orange-500 text-white rounded hover:bg-orange-600 transition-colors disabled:opacity-40"
                      >OK</button>
                      <button
                        onClick={() => { setCreditingId(null); setCreditAmount(""); }}
                        className="text-xs px-2 py-1 border border-gray-200 rounded hover:border-gray-400 transition-colors"
                      >✕</button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setCreditingId(u.id)}
                      className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg hover:border-green-500 hover:text-green-600 transition-colors whitespace-nowrap"
                    >
                      + Credit
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-4">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40 hover:border-gray-400 transition-colors">← Prev</button>
          <span className="text-xs text-gray-400">Page {page} of {pages}</span>
          <button onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page === pages} className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40 hover:border-gray-400 transition-colors">Next →</button>
        </div>
      )}
    </div>
  );
}

function BeefsTab() {
  const [beefs, setBeefs]       = useState<Beef[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage]         = useState(1);
  const [total, setTotal]       = useState(0);
  const [pages, setPages]       = useState(1);
  const [loading, setLoading]   = useState(true);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [recategorizing, setRecategorizing] = useState<string | null>(null);
  const [editingCategoriesId, setEditingCategoriesId] = useState<string | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [judging, setJudging] = useState(false);
  const [judgingId, setJudgingId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const AVAILABLE_CATEGORIES = ["POLITICS", "CULTURE", "SPORTS", "TECH", "CALLOUTS", "CUSTOM"];

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/admin/beefs?status=${statusFilter}&page=${page}`);
    const data = await res.json();
    setBeefs(data.beefs ?? []);
    setTotal(data.total ?? 0);
    setPages(data.pages ?? 1);
    setLoading(false);
  }, [statusFilter, page]);

  useEffect(() => { load(); }, [load]);

  async function cancel(id: string) {
    if (!confirm("Cancel this beef and refund all antes?")) return;
    setCancelling(id);
    const res = await fetch("/api/admin/beefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "cancel" }),
    });
    setCancelling(null);
    if (res.ok) { setMsg({ type: "ok", text: "Beef cancelled and antes refunded." }); load(); }
    else { const d = await res.json(); setMsg({ type: "err", text: d.error || "Failed" }); }
  }

  async function recategorize(id: string) {
    if (!confirm("Re-run AI categorization on this beef?")) return;
    setRecategorizing(id);
    setMsg(null);
    const res = await fetch("/api/admin/beefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "recategorize" }),
    });
    setRecategorizing(null);
    if (res.ok) {
      const data = await res.json();
      setMsg({ type: "ok", text: `Recategorized to: ${data.categories.join(", ")}` });
      load();
    } else {
      const d = await res.json();
      setMsg({ type: "err", text: d.error || "Failed to recategorize" });
    }
  }

  function startEditCategories(beefId: string, currentCategories: string[]) {
    setEditingCategoriesId(beefId);
    setSelectedCategories(currentCategories);
    setMsg(null);
  }

  function toggleCategory(category: string) {
    setSelectedCategories((prev) =>
      prev.includes(category)
        ? prev.filter((c) => c !== category)
        : [...prev, category]
    );
  }

  async function saveCategories(id: string) {
    if (selectedCategories.length === 0) {
      setMsg({ type: "err", text: "Select at least one category" });
      return;
    }

    setMsg(null);
    const res = await fetch("/api/admin/beefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action: "updateCategories", categories: selectedCategories }),
    });

    if (res.ok) {
      setMsg({ type: "ok", text: `Updated to: ${selectedCategories.join(", ")}` });
      setEditingCategoriesId(null);
      setSelectedCategories([]);
      load();
    } else {
      const d = await res.json();
      setMsg({ type: "err", text: d.error || "Failed to update categories" });
    }
  }

  async function judgeSingle(id: string) {
    if (!confirm("Judge this beef now?")) return;
    setJudgingId(id);
    setMsg(null);
    const res = await fetch("/api/admin/trigger-judgment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ beefId: id }),
    });
    setJudgingId(null);
    if (res.ok) {
      const data = await res.json();
      setMsg({ type: "ok", text: data.message || "Beef judged successfully" });
      load();
    } else {
      const d = await res.json();
      setMsg({ type: "err", text: d.error || "Failed to judge beef" });
    }
  }

  async function judgeExpired() {
    if (!confirm("Judge all expired LIVE beefs now?")) return;
    setJudging(true);
    setMsg(null);
    const res = await fetch("/api/admin/trigger-judgment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    setJudging(false);
    if (res.ok) {
      const data = await res.json();
      let message = `Judged ${data.judged} beef${data.judged !== 1 ? "s" : ""}.`;

      // Show error details if any failed
      if (data.failed > 0 && data.results) {
        const errors = data.results.filter((r: any) => r.status === "error");
        const errorDetails = errors.map((e: any) => e.error).join("; ");
        message += ` ${data.failed} failed: ${errorDetails}`;
      }

      setMsg({ type: data.failed > 0 ? "err" : "ok", text: message });
      load();
    } else {
      const d = await res.json();
      setMsg({ type: "err", text: d.error || "Failed to trigger judgment" });
    }
  }
  const statuses = ["ALL", "OPEN", "LIVE", "JUDGING", "COMPLETED"];

  return (
    <div>
      <div className="flex items-center gap-2 mb-4 flex-wrap">
        {statuses.map((s) => (
          <button
            key={s}
            onClick={() => { setStatusFilter(s); setPage(1); }}
            className={`text-xs px-3 py-1.5 border rounded-full transition-colors ${statusFilter === s ? "border-orange-500 text-orange-500" : "border-gray-200 text-gray-400 hover:border-gray-400"}`}
          >
            {s}
          </button>
        ))}
        <span className="text-xs text-gray-400 ml-auto">{total} beefs</span>
        <button
          onClick={judgeExpired}
          disabled={judging}
          className="text-xs px-4 py-1.5 bg-orange-500 text-white rounded-full hover:bg-orange-600 transition-colors disabled:opacity-40"
        >
          {judging ? "Judging..." : "Judge Expired Beefs"}
        </button>
      </div>

      {msg && (
        <div className={`mb-3 px-3 py-2 rounded text-xs ${msg.type === "ok" ? "text-green-600 bg-green-50" : "text-red-500 bg-red-50"}`}>
          {msg.text}
        </div>
      )}

      {loading ? <Spinner /> : (
        <div className="space-y-2">
          {beefs.map((b) => {
            const cats: string[] = (() => { try { return JSON.parse(b.categories || "[]"); } catch { return []; } })();
            return (
              <div key={b.id} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${STATUS_COLOR[b.status] ?? "text-gray-400"}`}>
                        {b.status}
                      </span>
                      {cats.map((c) => (
                        <span key={c} className="text-xs text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">[{c}]</span>
                      ))}
                    </div>
                    <p className="text-sm font-bold leading-snug mb-1 truncate text-gray-900">
                      &ldquo;{b.claim.length > 100 ? b.claim.slice(0, 100) + "…" : b.claim}&rdquo;
                    </p>
                    <div className="flex items-center gap-2 text-xs text-gray-400 flex-wrap">
                      <span className="text-orange-500 font-bold">{displayName(b.challenger, b.challengerIsAnon)}</span>
                      {b.responder && <><span>vs</span><span>{displayName(b.responder, b.responderIsAnon)}</span></>}
                      <span>·</span>
                      <span className="text-orange-500 font-bold">{fmt(b.totalPot)}</span>
                      <span>·</span>
                      <span>{timeAgo(b.createdAt)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
                    <Link href={`/beef/${b.id}`} target="_blank" className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg hover:border-gray-400 transition-colors">
                      View
                    </Link>
                    {editingCategoriesId !== b.id && (
                      <button
                        onClick={() => startEditCategories(b.id, cats)}
                        className="text-xs px-3 py-1.5 border border-blue-200 text-blue-500 rounded-lg hover:border-blue-400 transition-colors"
                      >
                        Edit Categories
                      </button>
                    )}
                    {b.status === "LIVE" && (
                      <button
                        onClick={() => judgeSingle(b.id)}
                        disabled={judgingId === b.id}
                        className="text-xs px-3 py-1.5 border border-green-200 text-green-600 rounded-lg hover:border-green-400 transition-colors disabled:opacity-40"
                      >
                        {judgingId === b.id ? "..." : "Judge Beef"}
                      </button>
                    )}
                    {b.status !== "COMPLETED" && (
                      <button
                        onClick={() => cancel(b.id)}
                        disabled={cancelling === b.id}
                        className="text-xs px-3 py-1.5 border border-red-200 text-red-500 rounded-lg hover:border-red-400 transition-colors disabled:opacity-40"
                      >
                        {cancelling === b.id ? "..." : "Cancel"}
                      </button>
                    )}
                  </div>
                </div>

                {/* Category editor */}
                {editingCategoriesId === b.id && (
                  <div className="mt-4 pt-4 border-t border-gray-200">
                    <p className="text-xs font-bold text-gray-600 mb-2">Select Categories:</p>
                    <div className="flex flex-wrap gap-2 mb-3">
                      {AVAILABLE_CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          onClick={() => toggleCategory(cat)}
                          className={`text-xs px-3 py-1.5 rounded-lg transition-colors ${
                            selectedCategories.includes(cat)
                              ? "bg-orange-500 text-white"
                              : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => saveCategories(b.id)}
                        className="text-xs px-4 py-2 bg-orange-500 text-white rounded-lg hover:bg-orange-600 transition-colors"
                      >
                        Save
                      </button>
                      <button
                        onClick={() => {
                          setEditingCategoriesId(null);
                          setSelectedCategories([]);
                        }}
                        className="text-xs px-4 py-2 border border-gray-200 rounded-lg hover:border-gray-400 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => recategorize(b.id)}
                        disabled={recategorizing === b.id}
                        className="text-xs px-4 py-2 border border-blue-200 text-blue-500 rounded-lg hover:border-blue-400 transition-colors disabled:opacity-40 ml-auto"
                      >
                        {recategorizing === b.id ? "..." : "AI Recategorize"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-4">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40 hover:border-gray-400 transition-colors">← Prev</button>
          <span className="text-xs text-gray-400">Page {page} of {pages}</span>
          <button onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page === pages} className="text-xs px-3 py-1.5 border border-gray-200 rounded-lg disabled:opacity-40 hover:border-gray-400 transition-colors">Next →</button>
        </div>
      )}
    </div>
  );
}

function WithdrawalsTab() {
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [loading, setLoading]         = useState(true);
  const [updating, setUpdating]       = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await fetch("/api/admin/withdrawals");
    const data = await res.json();
    setWithdrawals(data.withdrawals ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  async function handle(id: string, status: "COMPLETED" | "FAILED") {
    setUpdating(id);
    setMsg(null);
    const res = await fetch("/api/admin/withdrawals", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    setUpdating(null);
    if (res.ok) {
      setMsg({ type: "ok", text: status === "COMPLETED" ? "Marked as paid out." : "Marked failed — balance refunded." });
      load();
    } else {
      const d = await res.json();
      setMsg({ type: "err", text: d.error || "Something went wrong" });
    }
  }

  const pending   = withdrawals.filter((w) => w.status === "PENDING");
  const processed = withdrawals.filter((w) => w.status !== "PENDING");

  if (loading) return <Spinner />;

  return (
    <div>
      {msg && (
        <div className={`mb-4 px-3 py-2 rounded text-xs ${msg.type === "ok" ? "text-green-600 bg-green-50" : "text-red-500 bg-red-50"}`}>
          {msg.text}
        </div>
      )}

      <div className="mb-8">
        <div className="flex items-center gap-3 mb-3">
          <p className="text-xs font-bold tracking-widest text-gray-500">PENDING</p>
          {pending.length > 0 && (
            <span className="text-xs font-bold bg-orange-50 text-orange-500 px-2 py-0.5 rounded-full">
              {pending.length} outstanding
            </span>
          )}
        </div>
        {pending.length === 0 ? (
          <div className="bg-white border border-gray-200 rounded-xl text-center py-8 shadow-sm"><p className="text-gray-400 text-sm">No pending withdrawals.</p></div>
        ) : (
          <div className="space-y-3">
            {pending.map((w) => (
              <div key={w.id} className="bg-white border border-orange-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-bold text-xl text-orange-500">{fmt(w.amount)}</p>
                    <p className="text-sm text-gray-500 mt-1">
                      {w.user?.isAnonymous ? w.user.anonHandle : `@${w.user?.handle || w.user?.username}`}
                      {" · "}<span className="text-gray-700">{w.user?.email}</span>
                    </p>
                    <p className="text-xs text-gray-400 mt-1">Balance after: {fmt(w.user?.bankBalance ?? 0)}</p>
                    <p className="text-xs text-gray-400 mt-1">{timeAgo(w.createdAt)}</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <button onClick={() => handle(w.id, "COMPLETED")} disabled={updating === w.id} className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold px-4 py-2 rounded-lg transition-colors disabled:opacity-50">
                      {updating === w.id ? "..." : "Mark Paid"}
                    </button>
                    <button onClick={() => handle(w.id, "FAILED")} disabled={updating === w.id} className="px-4 py-2 text-sm border border-red-200 text-red-500 rounded-lg hover:border-red-400 transition-colors disabled:opacity-50">
                      Refund
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {processed.length > 0 && (
        <div>
          <p className="text-xs font-bold tracking-widest text-gray-500 mb-3">PROCESSED</p>
          <div className="space-y-2">
            {processed.map((w) => (
              <div key={w.id} className="bg-white border border-gray-200 rounded-xl flex items-center justify-between opacity-60 p-4">
                <div>
                  <p className="text-sm font-bold text-gray-700">{fmt(w.amount)} · {w.user?.email}</p>
                  <p className="text-xs text-gray-400">{new Date(w.createdAt).toLocaleDateString()}</p>
                </div>
                <span className={`text-xs font-bold px-2 py-1 rounded-full ${w.status === "COMPLETED" ? "bg-green-50 text-green-600" : "bg-red-50 text-red-500"}`}>
                  {w.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
}

function FeesTab() {
  const [months, setMonths] = useState<FeeMonth[]>([]);
  const [totals, setTotals] = useState({ earned: 0, transferred: 0, owedFromClosedMonths: 0 });
  const [loading, setLoading] = useState(true);
  const [marking, setMarking] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = async () => {
    setLoading(true);
    const res = await fetch("/api/admin/fees");
    const data = await res.json();
    setMonths(data.months ?? []);
    if (data.totals) setTotals(data.totals);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  async function markTransferred(m: FeeMonth) {
    if (!confirm(`Confirm you've sent ${fmt(m.owed)} from the User Funds bank account to the Operations bank account for ${monthLabel(m.month)}.`)) return;
    setMarking(m.month);
    setMsg(null);
    const res = await fetch("/api/admin/fees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ month: m.month }),
    });
    setMarking(null);
    const d = await res.json();
    if (res.ok) {
      setMsg({ type: "ok", text: `${monthLabel(m.month)}: ${fmt(d.amount)} recorded as transferred.` });
      load();
    } else {
      setMsg({ type: "err", text: d.error || "Something went wrong" });
    }
  }

  if (loading) return <Spinner />;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <p className="text-xs font-bold tracking-widest text-gray-500 mb-2">TO TRANSFER NOW</p>
        <p className={`text-3xl font-bold ${totals.owedFromClosedMonths > 0 ? "text-orange-500" : "text-gray-700"}`}>
          {fmt(totals.owedFromClosedMonths)}
        </p>
        <p className="text-sm text-gray-500 mt-2">
          Membership fees from finished months still sitting in the User Funds account.
          Send this amount to the Operations account, then mark each month below.
        </p>
        <p className="text-xs text-gray-400 mt-3">
          All time: {fmt(totals.earned)} earned · {fmt(totals.transferred)} transferred
        </p>
      </div>

      {msg && (
        <div className={`px-3 py-2 rounded text-xs ${msg.type === "ok" ? "text-green-600 bg-green-50" : "text-red-500 bg-red-50"}`}>
          {msg.text}
        </div>
      )}

      {months.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl text-center py-8 shadow-sm">
          <p className="text-gray-400 text-sm">No membership fees recorded yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {months.map((m) => (
            <div key={m.month} className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm flex items-center justify-between gap-4 flex-wrap">
              <div>
                <p className="font-bold text-gray-800">
                  {monthLabel(m.month)}
                  {m.isCurrentMonth && <span className="ml-2 text-xs font-bold bg-blue-50 text-blue-500 px-2 py-0.5 rounded-full">IN PROGRESS</span>}
                </p>
                <p className="text-sm text-gray-500 mt-1">
                  {fmt(m.earned)} earned from {m.feeCount} fee{m.feeCount === 1 ? "" : "s"}
                  {m.transferred > 0 && <> · {fmt(m.transferred)} transferred</>}
                </p>
                {m.lastTransferredAt && (
                  <p className="text-xs text-gray-400 mt-1">Marked {new Date(m.lastTransferredAt).toLocaleDateString()}</p>
                )}
              </div>
              {m.isCurrentMonth ? (
                <p className="text-xs text-gray-400">Transfer after the month ends</p>
              ) : m.owed > 0 ? (
                <button
                  onClick={() => markTransferred(m)}
                  disabled={marking === m.month}
                  className="bg-orange-500 hover:bg-orange-600 text-white text-sm font-bold px-4 py-2 rounded-lg transition-colors disabled:opacity-50"
                >
                  {marking === m.month ? "..." : `Mark ${fmt(m.owed)} transferred`}
                </button>
              ) : (
                <span className="text-xs font-bold px-2 py-1 rounded-full bg-green-50 text-green-600">TRANSFERRED</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function downloadCsv(filename: string, header: string[], rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    const s = v === null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const INSIGHT_PERIODS: { id: InsightsData["period"]; label: string }[] = [
  { id: "day", label: "PRIOR DAY" },
  { id: "week", label: "PRIOR WEEK" },
  { id: "ytd", label: "YTD" },
  { id: "all", label: "ALL TIME" },
];

function InsightsTab() {
  const [period, setPeriod] = useState<InsightsData["period"]>("all");
  const [data, setData] = useState<InsightsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/admin/insights?period=${period}`)
      .then((r) => r.json())
      .then((d) => { setData(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, [period]);

  const pct = (n: number | null) => (n === null ? "—" : `${n}%`);
  const th = "text-left text-[10px] font-bold tracking-widest text-gray-400 px-3 py-2 whitespace-nowrap";
  const td = "px-3 py-2 text-sm text-gray-700 whitespace-nowrap";
  const card = "bg-white border border-gray-200 rounded-xl shadow-sm";
  const sectionHead = (title: string, note: string, onExport?: () => void) => (
    <div className="flex items-end justify-between gap-3 mb-3 flex-wrap">
      <div>
        <p className="text-xs font-bold tracking-widest text-gray-500">{title}</p>
        <p className="text-xs text-gray-400 mt-0.5">{note}</p>
      </div>
      {onExport && (
        <button onClick={onExport} className="text-xs font-bold tracking-widest text-gray-500 border border-gray-200 rounded-full px-3 py-1 hover:text-orange-500 hover:border-orange-300">
          EXPORT CSV
        </button>
      )}
    </div>
  );

  const list = (title: string, note: string, items: InsightDebate[], metric: (d: InsightDebate) => string) => (
    <div className={`${card} p-5`}>
      <p className="text-xs font-bold tracking-widest text-gray-500">{title}</p>
      <p className="text-xs text-gray-400 mt-0.5 mb-3">{note}</p>
      {items.length === 0 ? (
        <p className="text-sm text-gray-400">No qualifying debates in this period.</p>
      ) : (
        <ol className="space-y-3">
          {items.map((d, i) => (
            <li key={d.id} className="flex gap-3">
              <span className="text-xs font-bold text-gray-300 w-4 pt-0.5">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <Link href={`/beef/${d.id}`} target="_blank" className="text-sm text-gray-800 hover:text-orange-500 line-clamp-2">&ldquo;{d.claim}&rdquo;</Link>
                <p className="text-xs text-gray-400 mt-0.5">{d.categories.join(" · ")} · {metric(d)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );

  return (
    <div className="space-y-8">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-gray-400">
          Aggregate debate data from production accounts. Test accounts excluded; pre-launch debates between real users included.
        </p>
        <div className="inline-flex rounded-full border border-gray-200 p-0.5 bg-white">
          {INSIGHT_PERIODS.map((p) => (
            <button
              key={p.id}
              onClick={() => setPeriod(p.id)}
              className={`text-xs font-bold tracking-widest px-3 py-1 rounded-full transition-colors ${period === p.id ? "bg-orange-500 text-white" : "text-gray-500 hover:text-gray-800"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {loading || !data ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { label: "DEBATES POSTED", value: data.headline.debates.toLocaleString(), sub: "Created in period" },
              { label: "TOTAL STAKED", value: fmt(data.headline.staked), sub: "Entry stakes + prediction market" },
              { label: "UNIQUE PARTICIPANTS", value: data.headline.participants.toLocaleString(), sub: "Debaters and prediction-market users" },
              { label: "ENTRIES", value: data.headline.entries.toLocaleString(), sub: "Arguments posted + prediction-market positions" },
              { label: "TOP CATEGORY · VOLUME", value: data.headline.topCategoryByDebates?.name ?? "—", sub: data.headline.topCategoryByDebates ? `${data.headline.topCategoryByDebates.debates} debates` : "No debates" },
              { label: "TOP CATEGORY · STAKES", value: data.headline.topCategoryByStakes?.name ?? "—", sub: data.headline.topCategoryByStakes ? fmt(data.headline.topCategoryByStakes.staked) : "No stakes" },
            ].map((t) => (
              <div key={t.label} className={`${card} p-5`}>
                <p className="text-[10px] font-bold tracking-widest text-gray-400 mb-2">{t.label}</p>
                <p className="text-2xl font-bold text-orange-500 truncate">{t.value}</p>
                <p className="text-xs text-gray-400 mt-1">{t.sub}</p>
              </div>
            ))}
          </div>

          <div>
            {sectionHead(
              "CATEGORY BREAKDOWN",
              "Crowd split: how evenly prediction-market money divides between the two sides (100% = perfect disagreement). Claims upheld: share of judged debates the challenger won.",
              () => downloadCsv(`beef-categories-${data.period}.csv`,
                ["category", "debates", "staked", "avg_pot", "entries", "avg_entries", "participants", "crowd_split_pct", "judged", "claims_upheld_pct", "upsets"],
                data.categories.map((c) => [c.name, c.debates, c.staked, c.avgPot, c.entries, c.avgEntries, c.participants, c.crowdSplit, c.judged, c.claimsUpheld, c.upsets]))
            )}
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full">
                <thead className="border-b border-gray-100">
                  <tr>{["CATEGORY", "DEBATES", "STAKED", "AVG POT", "ENTRIES", "AVG ENTRIES", "PARTICIPANTS", "CROWD SPLIT", "JUDGED", "CLAIMS UPHELD", "UPSETS"].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {data.categories.length === 0 ? (
                    <tr><td colSpan={11} className="px-3 py-6 text-center text-sm text-gray-400">No debates in this period.</td></tr>
                  ) : data.categories.map((c) => (
                    <tr key={c.name} className="border-b border-gray-50 last:border-0">
                      <td className={`${td} font-bold text-gray-900`}>{c.name}</td>
                      <td className={td}>{c.debates}</td>
                      <td className={td}>{fmt(c.staked)}</td>
                      <td className={td}>{fmt(c.avgPot)}</td>
                      <td className={td}>{c.entries}</td>
                      <td className={td}>{c.avgEntries}</td>
                      <td className={td}>{c.participants}</td>
                      <td className={td}>{pct(c.crowdSplit)}</td>
                      <td className={td}>{c.judged}</td>
                      <td className={td}>{pct(c.claimsUpheld)}</td>
                      <td className={td}>{c.upsets}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            {sectionHead(
              "TRENDING TERMS",
              "Names and phrases pulled from debate claims, counted once per debate. Two-word phrases shown once they appear in 2+ debates.",
              () => downloadCsv(`beef-terms-${data.period}.csv`, ["term", "debates", "staked", "entries", "top_category"],
                data.terms.map((t) => [t.term, t.debates, t.staked, t.entries, t.topCategory]))
            )}
            <div className={`${card} overflow-x-auto`}>
              <table className="w-full">
                <thead className="border-b border-gray-100">
                  <tr>{["#", "TERM", "DEBATES", "STAKED", "ENTRIES", "TOP CATEGORY"].map((h) => <th key={h} className={th}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {data.terms.length === 0 ? (
                    <tr><td colSpan={6} className="px-3 py-6 text-center text-sm text-gray-400">No terms in this period.</td></tr>
                  ) : data.terms.map((t, i) => (
                    <tr key={t.term} className="border-b border-gray-50 last:border-0">
                      <td className={`${td} text-gray-300`}>{i + 1}</td>
                      <td className={`${td} font-bold text-gray-900`}>{t.term}</td>
                      <td className={td}>{t.debates}</td>
                      <td className={td}>{fmt(t.staked)}</td>
                      <td className={td}>{t.entries}</td>
                      <td className={td}>{t.topCategory ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {list("MOST ENTRIES", "Arguments posted + prediction-market positions", data.lists.mostEntries,
              (d) => `${d.entries} entries (${d.messages} arguments, ${d.sideBets} positions)`)}
            {list("HIGHEST STAKES", "Entry stakes + prediction market", data.lists.highestStakes,
              (d) => `${fmt(d.staked)} staked`)}
            {list("MOST CONTESTED", "Prediction-market money closest to an even split", data.lists.mostContested,
              (d) => `${pct(d.crowdSplit)} crowd split · ${d.sideBets} positions`)}
            {list("UPSETS", "Judge ruled against the side the crowd backed", data.lists.upsets,
              (d) => `${pct(d.crowdShareOnLoser)} of the crowd's money was on the losing side`)}
          </div>
        </>
      )}
    </div>
  );
}

function InterestsTab() {
  const [data, setData] = useState<{ interests: { name: string; count: number }[]; totalWithInterests: number; totalUsers: number } | null>(null);

  useEffect(() => {
    fetch("/api/admin/interests")
      .then((r) => r.json())
      .then((d) => setData(d));
  }, []);

  if (!data) return <Spinner />;

  const { interests, totalWithInterests, totalUsers } = data;
  const max = interests[0]?.count || 1;
  const pct = totalUsers > 0 ? Math.round((totalWithInterests / totalUsers) * 100) : 0;

  const PRESET = new Set(["POLITICS", "CULTURE", "SPORTS", "TECH", "CALLOUTS"]);

  const preset = interests.filter((i) => PRESET.has(i.name));
  const custom = interests.filter((i) => !PRESET.has(i.name));

  return (
    <div className="space-y-8">
      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
          <p className="text-xs font-bold tracking-widest text-gray-400 mb-1">USERS WITH INTERESTS</p>
          <p className="text-3xl font-bold text-orange-500">{totalWithInterests}</p>
          <p className="text-xs text-gray-400 mt-1">{pct}% of all users</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
          <p className="text-xs font-bold tracking-widest text-gray-400 mb-1">UNIQUE INTERESTS</p>
          <p className="text-3xl font-bold text-orange-500">{interests.length}</p>
          <p className="text-xs text-gray-400 mt-1">{custom.length} custom topics</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
          <p className="text-xs font-bold tracking-widest text-gray-400 mb-1">MOST POPULAR</p>
          <p className="text-3xl font-bold text-orange-500">{interests[0]?.name ?? "—"}</p>
          <p className="text-xs text-gray-400 mt-1">{interests[0]?.count ?? 0} users</p>
        </div>
      </div>

      {/* Preset categories */}
      {preset.length > 0 && (
        <div>
          <p className="text-xs font-bold tracking-widest text-gray-400 mb-3">PLATFORM CATEGORIES</p>
          <div className="space-y-2">
            {preset.map((t, i) => (
              <div key={t.name} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-gray-300 w-5 text-right font-bold">{i + 1}</span>
                    <span className="font-bold text-sm text-gray-900">{t.name}</span>
                  </div>
                  <span className="text-sm font-bold text-orange-500">{t.count} user{t.count !== 1 ? "s" : ""}</span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-orange-400 rounded-full" style={{ width: `${(t.count / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Custom topics */}
      {custom.length > 0 && (
        <div>
          <p className="text-xs font-bold tracking-widest text-gray-400 mb-3">USER-DEFINED TOPICS</p>
          <div className="space-y-2">
            {custom.map((t, i) => (
              <div key={t.name} className="bg-white border border-gray-200 rounded-xl p-4 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-gray-300 w-5 text-right font-bold">{i + 1}</span>
                    <span className="font-bold text-sm text-gray-900">{t.name}</span>
                    <span className="text-xs text-gray-400 border border-gray-200 px-2 py-0.5 rounded-full">custom</span>
                  </div>
                  <span className="text-sm font-bold text-orange-500">{t.count} user{t.count !== 1 ? "s" : ""}</span>
                </div>
                <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                  <div className="h-full bg-amber-300 rounded-full" style={{ width: `${(t.count / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {interests.length === 0 && (
        <div className="bg-white border border-gray-200 rounded-xl text-center py-12 shadow-sm">
          <p className="text-gray-400 text-sm">No interest data yet. It will populate as users sign up.</p>
        </div>
      )}
    </div>
  );
}

function FlaggedTab() {
  const [beefs, setBeefs] = useState<Beef[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchBeefs = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/admin/beefs");
    const data: Beef[] = await res.json();
    // Filter and sort by AI confidence
    const flagged = data
      .filter(b => b.aiConfidence && b.aiConfidence > 70)
      .sort((a, b) => (b.aiConfidence ?? 0) - (a.aiConfidence ?? 0));
    setBeefs(flagged);
    setLoading(false);
  }, []);

  useEffect(() => { fetchBeefs(); }, [fetchBeefs]);

  if (loading) return <Spinner />;

  if (beefs.length === 0) {
    return (
      <div className="bg-white border border-gray-200 rounded-xl text-center py-12 shadow-sm">
        <p className="text-gray-400 text-sm">No flagged content! All beefs look human-written. 🎉</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-orange-50 border border-orange-200 rounded-lg p-4">
        <p className="text-sm text-orange-900">
          <strong>AI Detection:</strong> These beefs have been flagged as potentially AI-generated based on writing patterns.
          Review each one and take appropriate action.
        </p>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 shadow-sm">
        {beefs.map((b) => {
          const confidenceColor =
            (b.aiConfidence ?? 0) >= 85 ? "text-red-600 bg-red-50" :
            (b.aiConfidence ?? 0) >= 70 ? "text-orange-600 bg-orange-50" :
            "text-gray-600 bg-gray-50";

          return (
            <div key={b.id} className="p-4 hover:bg-gray-50 transition-colors">
              <div className="flex items-start justify-between gap-4 mb-3">
                <div className="flex-1">
                  <div className="flex items-center gap-2 mb-2">
                    <span className={`px-2 py-1 rounded text-xs font-bold ${confidenceColor}`}>
                      {Math.round(b.aiConfidence ?? 0)}% AI
                    </span>
                    <span className={`px-2 py-1 rounded text-xs font-medium ${STATUS_COLOR[b.status] || STATUS_COLOR.OPEN}`}>
                      {b.status}
                    </span>
                    <span className="text-xs text-gray-400">{timeAgo(b.createdAt)}</span>
                  </div>
                  <p className="text-sm font-medium text-gray-900 mb-1">{b.claim}</p>
                  <div className="text-xs text-gray-500">
                    <span className="font-medium">{displayName(b.challenger, b.challengerIsAnon)}</span>
                    {b.responder && (
                      <>
                        {" vs "}
                        <span className="font-medium">{displayName(b.responder, b.responderIsAnon)}</span>
                      </>
                    )}
                    <span className="ml-2">· Pot: {fmt(b.totalPot)}</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Link
                    href={`/beef/${b.id}`}
                    target="_blank"
                    className="px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 rounded hover:bg-gray-50 transition-colors"
                  >
                    View Beef
                  </Link>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type EmailHealth = {
  windowDays: number; total: number; delivered: number; deliveryRate: number | null; notDelivered: number;
  rejected: number; bounced: number; delayed: number; unconfirmed: number; pending: number; warnings: string[];
  problems: { id: string; to: string; type: string; status: string; error: string | null; createdAt: string }[];
};

const EMAIL_TYPE_LABEL: Record<string, string> = {
  VERIFICATION: "Email verification", PASSWORD_RESET: "Password reset", INVITE: "Invitation",
  BEEF_ACCEPTED: "Debate accepted", BEEF_ACCEPTED_CONFIRMATION: "Acceptance confirmation", TIME_COUNTER: "Counter-offer",
  BEEF_JUDGED: "Verdict", ADMIN_NEW_BEEF: "Admin alert", FOUNDING_MEMBER: "Founding member", WELCOME_INVITES: "Welcome",
};

function EmailDeliveryPanel() {
  const [h, setH] = useState<EmailHealth | null>(null);

  useEffect(() => {
    const load = () => fetch("/api/admin/email-health").then((r) => (r.ok ? r.json() : null)).then((d) => d && setH(d)).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  if (!h) return null;
  const tiles = [
    { label: "EMAILS SENT", value: h.total.toLocaleString(), sub: `Last ${h.windowDays} days, all email types`, alert: false },
    { label: "DELIVERED", value: h.delivered.toLocaleString(), sub: h.deliveryRate === null ? "No emails yet" : `${h.deliveryRate}% delivery rate`, alert: false },
    { label: "NOT DELIVERED", value: h.notDelivered.toLocaleString(), sub: `${h.rejected} rejected by Resend · ${h.bounced} bounced/spam · ${h.delayed} delayed · ${h.unconfirmed} unconfirmed`, alert: h.notDelivered > 0 },
    { label: "AWAITING CONFIRMATION", value: h.pending.toLocaleString(), sub: "Sent in the last 30 minutes", alert: false },
  ];

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <p className="text-xs font-bold tracking-widest text-gray-500">EMAIL DELIVERY</p>
        <p className="text-xs text-gray-400">Via Resend delivery webhooks · refreshes every 60s</p>
      </div>
      {h.warnings.length > 0 && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 space-y-1">
          {h.warnings.map((w) => <p key={w} className="text-xs text-red-600">⚠ {w}</p>)}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {tiles.map((t) => (
          <div key={t.label} className={`border rounded-xl p-6 shadow-sm ${t.alert ? "bg-red-50 border-red-200" : "bg-white border-gray-200"}`}>
            <p className="text-xs font-bold tracking-widest text-gray-400 mb-2">{t.label}</p>
            <p className={`text-3xl font-bold ${t.alert ? "text-red-500" : "text-orange-500"}`}>{t.value}</p>
            <p className="text-xs text-gray-400 mt-1">{t.sub}</p>
          </div>
        ))}
      </div>
      {h.problems.length > 0 && (
        <div className="mt-4 bg-white border border-gray-200 rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full">
            <thead className="border-b border-gray-100">
              <tr>{["WHEN", "TYPE", "RECIPIENT", "STATUS", "REASON"].map((c) => (
                <th key={c} className="text-left text-[10px] font-bold tracking-widest text-gray-400 px-3 py-2">{c}</th>
              ))}</tr>
            </thead>
            <tbody>
              {h.problems.map((p) => (
                <tr key={p.id} className="border-b border-gray-50 last:border-0 align-top">
                  <td className="px-3 py-2 text-xs text-gray-500 whitespace-nowrap">{timeAgo(p.createdAt)}</td>
                  <td className="px-3 py-2 text-xs text-gray-700 whitespace-nowrap">{EMAIL_TYPE_LABEL[p.type] ?? p.type}</td>
                  <td className="px-3 py-2 text-xs text-gray-700 whitespace-nowrap">{p.to}</td>
                  <td className="px-3 py-2 text-xs font-bold text-red-500 whitespace-nowrap">{p.status}</td>
                  <td className="px-3 py-2 text-xs text-gray-500">{p.error ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Spinner() {
  return <div className="py-12 text-center text-gray-400 text-sm animate-pulse">Loading...</div>;
}

// ── Main Page ─────────────────────────────────────────────────────────────────

const TABS: { id: Tab; label: string }[] = [
  { id: "overview",     label: "Overview"     },
  { id: "users",        label: "Users"        },
  { id: "beefs",        label: "Beefs"        },
  { id: "flagged",      label: "Flagged Content" },
  { id: "withdrawals",  label: "Withdrawals"  },
  { id: "fees",         label: "Fees"         },
  { id: "insights",     label: "Insights"     },
  { id: "topics",       label: "Topics"       },
  { id: "interests",    label: "Interests"    },
];

export default function AdminPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [tab, setTab]     = useState<Tab>("overview");
  const [stats, setStats] = useState<Stats | null>(null);
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    if (status === "unauthenticated") { router.push("/auth/signin"); return; }
    if (status !== "authenticated") return;
    const load = () =>
      fetch("/api/admin/stats").then(async (r) => {
        if (r.status === 403) { router.push("/"); return; }
        if (!r.ok) return;
        setAuthed(true);
        setStats(await r.json());
      }).catch(() => {});
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [status]);

  if (!authed) {
    return <div className="min-h-screen flex items-center justify-center"><p className="text-beef-text-muted animate-pulse text-sm">Checking access...</p></div>;
  }

  return (
    <div className="min-h-screen bg-white text-gray-900">
      <header className="px-8 py-5 border-b border-gray-200">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <Link href="/">
            <div className="cursor-pointer flex items-center gap-3">
              <h1 className="text-2xl font-black tracking-tighter text-gray-900">BEEF</h1>
              <span className="text-xs font-bold tracking-widest text-gray-400 border border-gray-200 px-2 py-0.5 rounded">ADMIN</span>
            </div>
          </Link>
          <div className="flex items-center gap-4">
            <p className="text-xs text-gray-400">{session?.user?.email}</p>
            <Link href="/">
              <button className="bg-amber-900 text-white text-xs font-bold px-4 py-2 rounded-lg hover:bg-amber-800 transition-colors">
                Beef
              </button>
            </Link>
          </div>
        </div>

        {/* Tab bar */}
        <div className="max-w-5xl mx-auto flex items-center gap-1 mt-4 -mb-5">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-4 py-2 text-xs font-bold tracking-widest border-b-2 transition-colors ${
                tab === t.id
                  ? "border-orange-500 text-orange-500"
                  : "border-transparent text-gray-400 hover:text-gray-700"
              }`}
            >
              {t.label.toUpperCase()}
            </button>
          ))}
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-8 py-8 pb-24">
        {tab === "overview"    && <OverviewTab stats={stats} />}
        {tab === "users"       && <UsersTab />}
        {tab === "beefs"       && <BeefsTab />}
        {tab === "flagged"     && <FlaggedTab />}
        {tab === "withdrawals" && <WithdrawalsTab />}
        {tab === "fees"        && <FeesTab />}
        {tab === "insights"    && <InsightsTab />}
        {tab === "topics"      && <TopicsTab />}
        {tab === "interests"   && <InterestsTab />}
      </div>
    </div>
  );
}
