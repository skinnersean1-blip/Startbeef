"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

const CODE_LENGTH = 14; // BEEF-XXXX-XXXX

export function InviteGateCard({
  title = "BEEF IS INVITE-ONLY",
  subtitle = "Anyone can watch. Only members can throw down.",
  autoFocus = false,
}: {
  title?: string;
  subtitle?: string;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (trimmed.length < CODE_LENGTH) {
      setError("Codes look like BEEF-XXXX-XXXX.");
      return;
    }
    setChecking(true);
    setError("");
    try {
      const res = await fetch("/api/invitations/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = await res.json();
      if (data.valid) {
        router.push(`/auth/signup?invite=${encodeURIComponent(trimmed)}`);
        return;
      }
      setError(data.error || "That code isn't valid.");
    } catch {
      setError("Couldn't check that code. Try again.");
    }
    setChecking(false);
  }

  return (
    <div className="card-beef max-w-md w-full text-center">
      <p className="section-label mb-4">INVITE ONLY</p>
      <h2 className="text-3xl font-bold mb-3">{title}</h2>
      <p className="text-muted mb-8">{subtitle}</p>

      <form onSubmit={submit} className="space-y-3 text-left">
        <label htmlFor="invite-code" className="block text-sm font-medium">Invitation code</label>
        <input
          id="invite-code"
          value={code}
          onChange={(e) => { setCode(e.target.value.toUpperCase()); setError(""); }}
          maxLength={CODE_LENGTH}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          placeholder="BEEF-XXXX-XXXX"
          className="w-full px-4 py-3 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold transition-colors font-mono tracking-widest text-center"
        />
        {error && <p className="text-xs text-red-400">{error}</p>}
        <button type="submit" disabled={checking || !code} className="w-full btn-primary disabled:opacity-50 disabled:cursor-not-allowed">
          {checking ? "CHECKING..." : "GET IN"}
        </button>
      </form>

      <div className="flex items-center gap-3 my-6">
        <div className="flex-1 h-px bg-beef-border" />
        <span className="text-xs text-beef-text-muted tracking-widest">ALREADY A MEMBER?</span>
        <div className="flex-1 h-px bg-beef-border" />
      </div>
      <Link href="/auth/signin" className="block w-full btn-secondary text-center">SIGN IN</Link>

      <p className="text-xs text-beef-text-muted mt-6">
        No code? Ask a member, or{" "}
        <a href="mailto:hello@startbeef.com?subject=Beef%20invite%20request" className="text-beef-gold hover:underline">
          request an invite
        </a>
        .
      </p>
    </div>
  );
}

export function InviteGateButton({ className, children }: { className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Invitation required"
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div className="relative w-full max-w-md">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="absolute top-3 right-3 z-10 w-8 h-8 flex items-center justify-center rounded-full text-beef-text-muted hover:text-beef-gold transition-colors"
            >
              ✕
            </button>
            <InviteGateCard autoFocus />
          </div>
        </div>
      )}
    </>
  );
}
