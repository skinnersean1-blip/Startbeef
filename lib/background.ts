import { after } from "next/server";

// Run work after the response is sent. On Vercel a bare un-awaited promise can be frozen
// mid-flight once the response returns, silently dropping emails and pushes; after() keeps
// the function alive until the task finishes.
export function inBackground(label: string, task: () => Promise<unknown>) {
  const run = () => task().catch((err) => console.error(`[${label}]`, err));
  try {
    after(run);
  } catch {
    void run(); // outside a request (scripts, tests)
  }
}
