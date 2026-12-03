"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatHours } from "@/lib/beefDuration";

export type PendingCounter = { id: string; hours: number; fromName: string; expiresAt: string };

export function CounterOffersPanel({
  beefId,
  durationHours,
  counters,
}: {
  beefId: string;
  durationHours: number;
  counters: PendingCounter[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function answer(offerId: string, action: "accept" | "decline") {
    setBusy(offerId + action);
    setError("");
    try {
      const res = await fetch(`/api/beef/${beefId}/counter/${offerId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || "Something went wrong");
      router.refresh();
    } catch {
      setError("Something went wrong");
    }
    setBusy(null);
  }

  if (counters.length === 0) return null;

  return (
    <div className="text-left mt-6 pt-6 border-t border-beef-border">
      <p className="section-label mb-1">COUNTER OFFERS</p>
      <p className="text-xs text-beef-text-muted mb-4">
        You set {formatHours(durationHours)}. Accepting a counter starts the beef immediately with that clock.
      </p>
      {error && (
        <div className="bg-red-900/20 border border-red-500 text-red-500 px-4 py-3 rounded-lg mb-3 text-sm">{error}</div>
      )}
      <div className="space-y-3">
        {counters.map((c) => (
          <div key={c.id} className="rounded-lg border border-beef-gold/40 bg-beef-bg p-4 flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm">
              <strong>{c.fromName}</strong> will take it with{" "}
              <strong className="text-beef-gold">{formatHours(c.hours)}</strong> on the clock
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => answer(c.id, "accept")}
                disabled={busy !== null}
                className="btn-primary text-xs px-4 py-2 disabled:opacity-50"
              >
                {busy === c.id + "accept" ? "STARTING..." : "ACCEPT & START"}
              </button>
              <button
                type="button"
                onClick={() => answer(c.id, "decline")}
                disabled={busy !== null}
                className="text-xs px-4 py-2 border border-beef-border rounded-full hover:border-red-400 hover:text-red-400 transition-colors disabled:opacity-50"
              >
                {busy === c.id + "decline" ? "..." : "DECLINE"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
