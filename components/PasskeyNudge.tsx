"use client";

import { useEffect, useState } from "react";
import { getSession, useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable } from "@simplewebauthn/browser";
import { registerPasskey } from "@/lib/passkeyClient";

// Set by the sign-in page after a successful password sign-in; the prompt shows at most once per sign-in.
export const PASSKEY_OFFER_FLAG = "beef-passkey-offer";
const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
const dismissKey = (userId: string) => `beef-passkey-nudge:${userId}`;

const store = {
  get: (s: Storage, k: string) => { try { return s.getItem(k); } catch { return null; } },
  set: (s: Storage, k: string, v: string) => { try { s.setItem(k, v); } catch { /* storage blocked */ } },
  del: (s: Storage, k: string) => { try { s.removeItem(k); } catch { /* storage blocked */ } },
};

export function PasskeyNudge() {
  const { data: session } = useSession();
  const pathname = usePathname();
  const [userId, setUserId] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);

  // Stay out of the way while another first-run popup (marked data-blocking-prompt) is open.
  useEffect(() => {
    if (!show) return;
    const check = () => setBlocked(!!document.querySelector("[data-blocking-prompt]"));
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [show]);

  useEffect(() => {
    if (typeof window === "undefined" || !store.get(sessionStorage, PASSKEY_OFFER_FLAG)) return;

    let cancelled = false;
    (async () => {
      // The shared session lags behind a redirect:false sign-in, so ask the server directly.
      const id = session?.user?.id ?? (await getSession())?.user?.id;
      if (!id || cancelled) return;
      store.del(sessionStorage, PASSKEY_OFFER_FLAG);

      const dismissed = store.get(localStorage, dismissKey(id));
      if (dismissed === "never" || (dismissed && Date.now() - Number(dismissed) < SNOOZE_MS)) return;
      if (!browserSupportsWebAuthn() || !(await platformAuthenticatorIsAvailable())) return;

      const res = await fetch("/api/passkeys").catch(() => null);
      if (!res?.ok) return;
      const { passkeys } = await res.json();
      if (!cancelled && passkeys.length === 0) {
        setUserId(id);
        setShow(true);
      }
    })();
    return () => { cancelled = true; };
  }, [pathname, session?.user?.id]);

  if (!show || !userId || blocked) return null;

  const dismiss = (forever: boolean) => {
    store.set(localStorage, dismissKey(userId), forever ? "never" : String(Date.now()));
    setShow(false);
  };

  async function add() {
    setState("busy");
    setError("");
    const result = await registerPasskey();
    if (result.ok) {
      setState("done");
      setTimeout(() => setShow(false), 3000);
    } else {
      setState("idle");
      if (!result.cancelled) setError(result.error);
    }
  }

  return (
    <div role="dialog" aria-label="Add a passkey" className="fixed bottom-4 left-4 right-4 sm:left-auto sm:w-96 z-[90] card-beef border-beef-gold/40 shadow-2xl">
      {state === "done" ? (
        <p className="text-sm font-bold text-green-400">✓ Passkey added. Next time, just tap &ldquo;Sign in with a passkey&rdquo;.</p>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <p className="font-bold">🔑 Sign in faster next time?</p>
            <button type="button" onClick={() => dismiss(false)} aria-label="Close" className="text-beef-text-muted hover:text-beef-gold">✕</button>
          </div>
          <p className="text-sm text-beef-text-muted mt-1 mb-4">
            Add a passkey and sign in with Face ID, Touch ID or your device PIN. No password needed.
          </p>
          {error && <p className="text-xs text-red-400 mb-3">{error}</p>}
          <div className="flex items-center gap-3 flex-wrap">
            <button type="button" onClick={add} disabled={state === "busy"} className="btn-primary text-sm px-5 py-2 disabled:opacity-50">
              {state === "busy" ? "WAITING FOR YOUR DEVICE..." : "ADD PASSKEY"}
            </button>
            <button type="button" onClick={() => dismiss(false)} className="text-xs font-bold tracking-widest text-beef-text-muted hover:text-beef-gold">
              NOT NOW
            </button>
            <button type="button" onClick={() => dismiss(true)} className="text-xs text-beef-text-muted hover:text-beef-gold underline">
              Don&apos;t ask again
            </button>
          </div>
        </>
      )}
    </div>
  );
}
