"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { MAX_BEEF_HOURS, formatHours } from "@/lib/beefDuration";

export function AcceptBeefButton({
  beefId,
  ante,
  durationHours,
  myCounterHours,
}: {
  beefId: string;
  ante: number;
  durationHours: number;
  myCounterHours: number | null;
}) {
  const router = useRouter();
  const { data: session } = useSession();
  const [goAnon, setGoAnon] = useState(false);
  const [loading, setLoading] = useState<null | "accept" | "counter" | "withdraw">(null);
  const [error, setError] = useState("");
  const [showCounter, setShowCounter] = useState(false);
  const canCounter = durationHours < MAX_BEEF_HOURS;
  const [counterHours, setCounterHours] = useState(Math.min(MAX_BEEF_HOURS, Math.max(durationHours + 1, myCounterHours ?? 0)));

  async function call(kind: "accept" | "counter" | "withdraw", url: string, init: RequestInit) {
    setLoading(kind);
    setError("");
    try {
      const res = await fetch(url, init);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Something went wrong");
        setLoading(null);
        return;
      }
      setShowCounter(false);
      setLoading(null);
      router.refresh();
    } catch {
      setError("Something went wrong");
      setLoading(null);
    }
  }

  const json = (body: unknown): RequestInit => ({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  const isHandledUser = session?.user && !session.user.isAnonymous;

  return (
    <div className="space-y-3">
      {error && (
        <div className="bg-red-900/20 border border-red-500 text-red-500 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {isHandledUser && (
        <button
          type="button"
          onClick={() => setGoAnon((v) => !v)}
          className={`w-full flex items-center justify-between px-5 py-3 rounded-lg border-2 transition-all duration-200 ${
            goAnon
              ? "border-beef-orange bg-beef-orange/10"
              : "border-beef-border hover:border-beef-border/80"
          }`}
        >
          <div className="text-left">
            <p className="font-bold text-sm">{goAnon ? "👻 ENTERING AS GHOST" : "ENTER UNDER YOUR HANDLE"}</p>
            <p className="text-xs text-beef-text-muted mt-0.5">
              {goAnon ? "Your codename will be shown instead" : "Tap to hide your identity"}
            </p>
          </div>
          <div className={`w-5 h-5 rounded-full border-2 flex-shrink-0 ${goAnon ? "bg-beef-orange border-beef-orange" : "border-beef-border"}`} />
        </button>
      )}

      <button
        onClick={() => call("accept", `/api/beef/${beefId}/accept`, json({ responderIsAnon: goAnon }))}
        disabled={loading !== null}
        className="w-full btn-primary disabled:opacity-50 disabled:cursor-not-allowed text-lg py-4"
      >
        {loading === "accept" ? "ACCEPTING..." : `ACCEPT: $${ante} · ${durationHours}H CLOCK`}
      </button>

      {myCounterHours !== null && (
        <div className="rounded-lg border border-beef-gold/40 bg-beef-gold/5 px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
          <p className="text-sm">
            Your counter for <strong className="text-beef-gold">{formatHours(myCounterHours)}</strong> is waiting on the challenger.
          </p>
          <button
            type="button"
            onClick={() => call("withdraw", `/api/beef/${beefId}/counter`, { method: "DELETE" })}
            disabled={loading !== null}
            className="text-xs font-bold tracking-widest text-beef-text-muted hover:text-beef-gold disabled:opacity-50"
          >
            {loading === "withdraw" ? "WITHDRAWING..." : "WITHDRAW"}
          </button>
        </div>
      )}

      {canCounter && !showCounter && (
        <button
          type="button"
          onClick={() => setShowCounter(true)}
          className="w-full btn-secondary text-sm py-3"
        >
          {myCounterHours !== null ? "CHANGE YOUR COUNTER" : "NEED MORE TIME? COUNTER"}
        </button>
      )}

      {canCounter && showCounter && (
        <div className="rounded-lg border border-beef-border p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="counter-hours" className="text-sm font-medium">Counter with</label>
            <select
              id="counter-hours"
              value={counterHours}
              onChange={(e) => setCounterHours(Number(e.target.value))}
              className="px-4 py-2 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold"
            >
              {Array.from({ length: MAX_BEEF_HOURS - durationHours }, (_, i) => durationHours + 1 + i).map((h) => (
                <option key={h} value={h}>{formatHours(h)}</option>
              ))}
            </select>
          </div>
          <p className="text-xs text-beef-text-muted">
            The challenger set {formatHours(durationHours)}. If they accept your counter, the beef starts right away with your clock.
            Nothing is charged unless they accept.
          </p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => call("counter", `/api/beef/${beefId}/counter`, json({ hours: counterHours, isAnon: goAnon }))}
              disabled={loading !== null}
              className="flex-1 btn-primary text-sm py-3 disabled:opacity-50"
            >
              {loading === "counter" ? "SENDING..." : `SEND ${counterHours}H COUNTER`}
            </button>
            <button
              type="button"
              onClick={() => setShowCounter(false)}
              disabled={loading !== null}
              className="px-5 py-3 text-sm border border-beef-border rounded-full hover:border-beef-gold transition-colors"
            >
              CANCEL
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
