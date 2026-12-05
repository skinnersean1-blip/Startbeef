"use client";

import { useEffect, useState } from "react";
import { browserSupportsWebAuthn, startRegistration } from "@simplewebauthn/browser";

type Passkey = { id: string; deviceType: string; backedUp: boolean; createdAt: string; lastUsedAt: string };

export function PasskeySettings() {
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null);
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = () =>
    fetch("/api/passkeys").then((r) => (r.ok ? r.json() : { passkeys: [] })).then((d) => setPasskeys(d.passkeys ?? []));

  useEffect(() => {
    setSupported(browserSupportsWebAuthn());
    load();
  }, []);

  async function add() {
    setBusy("add");
    setError("");
    setNotice("");
    try {
      const optionsRes = await fetch("/api/passkeys/register/options", { method: "POST" });
      if (!optionsRes.ok) throw new Error((await optionsRes.json().catch(() => ({}))).error || "Couldn't start passkey setup");
      const attestation = await startRegistration({ optionsJSON: await optionsRes.json() });
      const verifyRes = await fetch("/api/passkeys/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(attestation),
      });
      const data = await verifyRes.json().catch(() => ({}));
      if (!verifyRes.ok) throw new Error(data.error || "Couldn't save that passkey");
      setNotice("Passkey added. You can now sign in with it.");
      load();
    } catch (err) {
      const e = err as Error & { name?: string };
      // Cancelling the system prompt throws NotAllowedError; that's not worth an error banner.
      if (e.name !== "NotAllowedError") setError(e.name === "InvalidStateError" ? "This device already has a Beef passkey." : e.message);
    }
    setBusy(null);
  }

  async function remove(id: string) {
    if (!confirm("Remove this passkey? You won't be able to sign in with it anymore.")) return;
    setBusy(id);
    setError("");
    const res = await fetch(`/api/passkeys/${id}`, { method: "DELETE" });
    if (!res.ok) setError("Couldn't remove that passkey");
    await load();
    setBusy(null);
  }

  return (
    <div className="card-beef mb-6">
      <div className="flex items-center gap-3 mb-4">
        <span className="text-2xl">🔑</span>
        <div>
          <h2 className="text-xl font-bold">Passkeys</h2>
          <p className="text-sm text-beef-text-muted">
            Sign in with Face ID, Touch ID, your phone, or a password manager. No password or 2FA code needed.
          </p>
        </div>
      </div>

      {!supported && <p className="text-sm text-beef-text-muted mb-4">This browser doesn&apos;t support passkeys.</p>}
      {error && <div className="bg-red-900/20 border border-red-500 text-red-500 px-4 py-3 rounded-lg mb-4 text-sm">{error}</div>}
      {notice && <div className="bg-green-900/20 border border-green-600 text-green-400 px-4 py-3 rounded-lg mb-4 text-sm">{notice}</div>}

      {passkeys && passkeys.length > 0 && (
        <ul className="space-y-2 mb-4">
          {passkeys.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-beef-border px-4 py-3">
              <div>
                <p className="text-sm font-bold">{p.deviceType === "multiDevice" ? "Synced passkey" : "Device passkey"}</p>
                <p className="text-xs text-beef-text-muted">
                  {p.deviceType === "multiDevice" ? "Saved to your password manager or cloud keychain" : "Stored on one device or security key"}
                  {" · "}Added {new Date(p.createdAt).toLocaleDateString()} · Last used {new Date(p.lastUsedAt).toLocaleDateString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => remove(p.id)}
                disabled={busy !== null}
                className="text-xs font-bold tracking-widest text-beef-text-muted hover:text-red-400 disabled:opacity-50"
              >
                {busy === p.id ? "REMOVING..." : "REMOVE"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {supported && (
        <button type="button" onClick={add} disabled={busy !== null} className="btn-secondary text-sm px-5 py-2 disabled:opacity-50">
          {busy === "add" ? "WAITING FOR YOUR DEVICE..." : passkeys?.length ? "ADD ANOTHER PASSKEY" : "ADD A PASSKEY"}
        </button>
      )}
    </div>
  );
}
