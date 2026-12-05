import { startRegistration } from "@simplewebauthn/browser";

export type PasskeyResult = { ok: true } | { ok: false; cancelled: boolean; error: string };

// Runs the full add-a-passkey flow in the browser: fetch options, show the system prompt, save on the server.
export async function registerPasskey(): Promise<PasskeyResult> {
  try {
    const optionsRes = await fetch("/api/passkeys/register/options", { method: "POST" });
    if (!optionsRes.ok) {
      const body = await optionsRes.json().catch(() => ({}));
      return { ok: false, cancelled: false, error: body.error || "Couldn't start passkey setup" };
    }
    const attestation = await startRegistration({ optionsJSON: await optionsRes.json() });
    const verifyRes = await fetch("/api/passkeys/register/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(attestation),
    });
    if (!verifyRes.ok) {
      const body = await verifyRes.json().catch(() => ({}));
      return { ok: false, cancelled: false, error: body.error || "Couldn't save that passkey" };
    }
    return { ok: true };
  } catch (err) {
    const name = (err as Error).name;
    // NotAllowedError = the user closed the system prompt.
    if (name === "NotAllowedError") return { ok: false, cancelled: true, error: "" };
    if (name === "InvalidStateError") return { ok: false, cancelled: false, error: "This device already has a Beef passkey." };
    return { ok: false, cancelled: false, error: (err as Error).message || "Something went wrong" };
  }
}
