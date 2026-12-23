"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { TopicStats } from "@/lib/topics";

const WINDOWS = [
  { days: 1, label: "24H" },
  { days: 7, label: "7D" },
  { days: 30, label: "30D" },
  { days: 365, label: "1Y" },
];

const card = "bg-white border border-gray-200 rounded-xl";

function pct(n: number, of: number) {
  return of ? `${Math.round((n / of) * 100)}%` : "—";
}

function SentimentMini({ s }: { s: TopicStats["sentiment"] }) {
  const total = s.positive + s.negative + s.neutral + s.mixed;
  if (!total) return <span className="text-gray-300">—</span>;
  const w = (n: number) => `${(n / total) * 100}%`;
  return (
    <div title={`+${s.positive} / −${s.negative} / mixed ${s.mixed} / neutral ${s.neutral}`} className="flex h-2 w-24 overflow-hidden rounded-full bg-gray-100">
      <div className="bg-green-500" style={{ width: w(s.positive) }} />
      <div className="bg-yellow-400" style={{ width: w(s.mixed) }} />
      <div className="bg-gray-300" style={{ width: w(s.neutral) }} />
      <div className="bg-red-500" style={{ width: w(s.negative) }} />
    </div>
  );
}

// Admin view of what people talk about on Beef. Every number here is built from
// TopicMention rows (lib/topics.ts).
export function TopicsTab() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<{ topics: TopicStats[]; untagged: number; aiEnabled: boolean } | null>(null);
  const [error, setError] = useState("");
  const [backfill, setBackfill] = useState<{ running: boolean; tagged: number; failed: number }>({ running: false, tagged: 0, failed: 0 });

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/topics?days=${days}`);
    if (!res.ok) {
      setError("Couldn't load topics. Have the topic tables been created in Turso?");
      return;
    }
    setError("");
    setData(await res.json());
  }, [days]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (action: "pin" | "hide", id: string, value: boolean) => {
    await fetch("/api/admin/topics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id, value }) });
    load();
  };

  const runBackfill = async () => {
    setBackfill({ running: true, tagged: 0, failed: 0 });
    let tagged = 0;
    let failed = 0;
    for (let round = 0; round < 200; round++) {
      const res = await fetch("/api/admin/topics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "backfill" }) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(out.error ?? "Backfill stopped.");
        break;
      }
      tagged += out.tagged;
      failed += out.failed;
      setBackfill({ running: true, tagged, failed });
      if (out.remaining === 0 || out.tagged === 0) break;
    }
    setBackfill({ running: false, tagged, failed });
    load();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-gray-400 max-w-xl">
          Topics Claude found in Beef claims, debate messages, side bets, board posts and replies. HOT ranks each person at most once per topic per day,
          and gives more weight to posts that back their claims, so volume from one account can&apos;t push a topic up.
        </p>
        <div className="inline-flex rounded-full border border-gray-200 p-0.5 bg-white">
          {WINDOWS.map((w) => (
            <button
              key={w.days}
              onClick={() => setDays(w.days)}
              className={`text-xs font-bold tracking-widest px-3 py-1 rounded-full transition-colors ${days === w.days ? "bg-orange-500 text-white" : "text-gray-500 hover:text-gray-800"}`}
            >
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="text-sm text-red-500">{error}</p>}

      {data && (
        <div className={`${card} p-4 flex items-center justify-between gap-4 flex-wrap`}>
          <p className="text-sm text-gray-600">
            {!data.aiEnabled
              ? "ANTHROPIC_API_KEY isn't set in Vercel, so nothing is being read."
              : data.untagged > 0
                ? `${data.untagged} older ${data.untagged === 1 ? "item hasn't" : "items haven't"} been read yet.`
                : "Everything on the site has been read."}
            {backfill.tagged + backfill.failed > 0 && ` Read ${backfill.tagged} this run${backfill.failed ? `, ${backfill.failed} failed` : ""}.`}
          </p>
          {data.aiEnabled && data.untagged > 0 && (
            <button
              onClick={runBackfill}
              disabled={backfill.running}
              className="text-xs font-bold tracking-widest px-4 py-2 rounded-full bg-orange-500 text-white disabled:opacity-50"
            >
              {backfill.running ? "READING…" : "READ OLDER POSTS"}
            </button>
          )}
        </div>
      )}

      {data && data.topics.length === 0 && <p className="text-sm text-gray-400">No topics yet.</p>}

      {data && data.topics.length > 0 && (
        <div className={`${card} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] font-bold tracking-widest text-gray-400 border-b border-gray-100">
                <th className="px-4 py-3">TOPIC</th>
                <th className="px-3 py-3" title="Ranking score for the selected window">HOT</th>
                <th className="px-3 py-3" title="Distinct people in the window / all time">PEOPLE</th>
                <th className="px-3 py-3">MENTIONS</th>
                <th className="px-3 py-3" title="Days since first mention / days with any mention">RUNNING</th>
                <th className="px-3 py-3">SENTIMENT</th>
                <th className="px-3 py-3" title="Share of mentions giving reasons / citing a source">FACT-BASED</th>
                <th className="px-3 py-3">STAKED</th>
                <th className="px-3 py-3" title="Beefs, debate messages, side bets, board threads, replies">SOURCES</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {data.topics.map((t) => (
                <tr key={t.id} className={`border-b border-gray-50 ${t.hidden ? "opacity-40" : ""}`}>
                  <td className="px-4 py-3">
                    <Link href={`/topic/${t.slug}`} target="_blank" className="font-bold text-gray-800 hover:text-orange-500">
                      {t.name}
                    </Link>
                    {t.rising && <span className="ml-2 text-[10px] font-bold text-orange-500">↑ RISING</span>}
                    {t.pinned && <span className="ml-2 text-[10px] font-bold text-blue-500">PINNED</span>}
                    <p className="text-xs text-gray-400">since {new Date(t.firstSeen).toLocaleDateString()}</p>
                  </td>
                  <td className="px-3 py-3 font-mono">{t.hotScore}</td>
                  <td className="px-3 py-3">
                    {t.peopleWindow} <span className="text-gray-400">/ {t.people}</span>
                  </td>
                  <td className="px-3 py-3">
                    {t.mentions} <span className="text-gray-400 text-xs">({t.mentions24h} today)</span>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {t.daysRunning}d <span className="text-gray-400 text-xs">/ {t.activeDays} active</span>
                  </td>
                  <td className="px-3 py-3">
                    <SentimentMini s={t.sentiment} />
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">
                    {pct(t.withReasons, t.analyzed)} <span className="text-gray-400 text-xs">/ {pct(t.sourced, t.analyzed)}</span>
                  </td>
                  <td className="px-3 py-3">${t.staked.toLocaleString()}</td>
                  <td className="px-3 py-3 text-xs text-gray-500 whitespace-nowrap">
                    {t.sources.BEEF}·{t.sources.MESSAGE}·{t.sources.BET}·{t.sources.THREAD}·{t.sources.COMMENT}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap text-xs">
                    <button onClick={() => act("pin", t.id, !t.pinned)} className="text-blue-500 hover:underline mr-3">
                      {t.pinned ? "Unpin" : "Pin"}
                    </button>
                    <button onClick={() => act("hide", t.id, !t.hidden)} className="text-gray-500 hover:underline">
                      {t.hidden ? "Show" : "Hide"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
