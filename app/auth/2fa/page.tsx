import { redirect } from "next/navigation";

// The 2FA code is now entered on the sign-in page and checked by the server during sign-in.
export default function TwoFactorPage() {
  redirect("/auth/signin");
}
