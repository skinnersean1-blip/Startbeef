"use client";

import { useState, type FormEvent } from "react";

const DELIVERY_LABEL: Record<string, { text: string; className: string }> = {
  SENT: { text: "Sent, waiting for delivery confirmation", className: "text-beef-text-muted" },
  DELAYED: { text: "Delivery delayed, still trying", className: "text-yellow-400" },
  DELIVERED: { text: "✓ Delivered", className: "text-green-400" },
  BOUNCED: { text: "Bounced. The address may be wrong; copy the link and send it another way.", className: "text-red-400" },
  COMPLAINED: { text: "Marked as spam by the recipient", className: "text-red-400" },
  FAILED: { text: "Couldn't be sent. Try resending, or copy the link.", className: "text-red-400" },
};

export function InviteEmailForm({
  invitationId,
  sentToEmail,
  sentAt,
  deliveryStatus,
  onSent,
}: {
  invitationId: string;
  sentToEmail: string | null;
  sentAt: string | null;
  deliveryStatus: string | null;
  onSent: (email: string, sentAt: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function send(to: string, withNote?: string) {
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/invitations/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitationId, email: to, note: withNote || undefined }),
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

  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(email, note);
  };

  if (sentToEmail && sentAt) {
    const delivery = deliveryStatus ? DELIVERY_LABEL[deliveryStatus] : null;
    return (
      <div className="mt-3 space-y-2">
        <p className="text-xs text-beef-text-muted">
          ✉️ Emailed to <span className="text-beef-text font-bold">{sentToEmail}</span> on{" "}
          {new Date(sentAt).toLocaleDateString()}
        </p>
        {delivery && <p className={`text-xs ${delivery.className}`}>{delivery.text}</p>}
        {error && <p className="text-xs text-red-400">{error}</p>}
        <button
          type="button"
          onClick={() => send(sentToEmail)}
          disabled={sending}
          className="btn-secondary text-xs px-4 py-2 disabled:opacity-50"
        >
          {sending ? "RESENDING..." : "RESEND"}
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="btn-primary text-xs px-4 py-2">
          ✉️ EMAIL INVITE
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
            Once sent, this code is reserved for that person. Double-check the address.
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
