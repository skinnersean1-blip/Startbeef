"use client";

import { type ReactNode } from "react";
import { SessionProvider } from "next-auth/react";
import { PasskeyNudge } from "./PasskeyNudge";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      {children}
      <PasskeyNudge />
    </SessionProvider>
  );
}
