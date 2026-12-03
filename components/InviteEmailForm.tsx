"use client";

import { useState, type FormEvent } from "react";

export function InviteEmailForm({
  invitationId,
  sentToEmail,
  sentAt,
  onSent,
}: {
  invitationId: string;
  sentToEmail: string | null;
  sentAt: string | null;
  onSent: (email: string, sentAt: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(sentToEmail ?? "");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/invitations/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitationId, email, note: note || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Something went wrong");
      } else {
        onSent(data.sentToEmail, data.sentAt);
        setNote("");
        setOpen(false);
      }
    } catch {
      setError("Something went wrong");
    }
    setSending(false);
  }

  return (
    <div className="mt-3">
      {sentToEmail && sentAt && !open && (
        <p className="text-xs text-beef-text-muted mb-2">
          ✉️ Emailed to <span className="text-beef-text font-bold">{sentToEmail}</span> on{" "}
          {new Date(sentAt).toLocaleDateString()}
        </p>
      )}

      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="btn-primary text-xs px-4 py-2">
          {sentToEmail ? "RESEND OR SEND TO SOMEONE ELSE" : "✉️ EMAIL INVITE"}
        </button>
      ) : (
        <form onSubmit={submit} className="space-y-3 rounded-lg border border-beef-border p-4">
          <div>
            <label htmlFor={`invite-email-${invitationId}`} className="block text-xs font-medium mb-1">Friend&apos;s email</label>
            <input
              id={`invite-email-${invitationId}`}
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="friend@email.com"
              className="w-full px-3 py-2 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold text-sm"
            />
          </div>
          <div>
            <label htmlFor={`invite-note-${invitationId}`} className="block text-xs font-medium mb-1">
              Personal note <span className="text-beef-text-muted">(optional)</span>
            </label>
            <textarea
              id={`invite-note-${invitationId}`}
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, 280))}
              rows={2}
              placeholder="You've been wrong about this for years. Prove it."
              className="w-full px-3 py-2 bg-beef-bg-light border border-beef-border rounded-lg focus:outline-none focus:border-beef-gold text-sm resize-none"
            />
            <p className="text-[11px] text-beef-text-muted text-right">{note.length}/280</p>
          </div>
          <p className="text-xs text-beef-text-muted">
            We&apos;ll send a Welcome to Beef email from you with a button that opens sign-up, code already filled in.
          </p>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={sending} className="btn-primary text-xs px-4 py-2 disabled:opacity-50">
              {sending ? "SENDING..." : "SEND INVITE"}
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); setError(""); }}
              className="text-xs px-4 py-2 border border-beef-border rounded-full hover:border-beef-gold transition-colors"
            >
              CANCEL
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
