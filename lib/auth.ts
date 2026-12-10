import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { prisma } from "./prisma";
import { isAdmin } from "./admin";
import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server";
import { allowedOrigin, readChallenge, rpID, toWebAuthnCredential } from "./passkeys";
import { TWO_FACTOR_INVALID, TWO_FACTOR_REQUIRED, verifyTwoFactorCode } from "./twoFactor";

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/auth/signin",
    signOut: "/auth/signout",
    error: "/auth/error",
  },
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        identifier: { label: "Email or Handle", type: "text" },
        password: { label: "Password", type: "password" },
        totp: { label: "Two-factor code", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.identifier || !credentials?.password) {
          throw new Error("Invalid credentials");
        }

        // Find user by email or handle
        const user = await prisma.user.findFirst({
          where: {
            OR: [
              { email: credentials.identifier },
              { handle: credentials.identifier },
              { username: credentials.identifier },
            ],
          },
        });

        if (!user || !user.passwordHash) {
          throw new Error("Invalid credentials");
        }

        const isPasswordValid = await compare(
          credentials.password,
          user.passwordHash
        );

        if (!isPasswordValid) {
          throw new Error("Invalid credentials");
        }

        // 2FA is enforced here, on the server: no session exists until the code checks out.
        if (user.twoFactorEnabled && user.twoFactorSecret) {
          if (!credentials.totp) throw new Error(TWO_FACTOR_REQUIRED);
          if (!(await verifyTwoFactorCode(user, credentials.totp))) throw new Error(TWO_FACTOR_INVALID);
        }

        return {
          id: user.id,
          email: user.email,
          username: user.username,
          handle: user.handle,
          isAnonymous: user.isAnonymous,
          anonHandle: user.anonHandle,
        };
      },
    }),
    // A passkey proves possession of the device plus a biometric/PIN, so it stands in for password + 2FA.
    CredentialsProvider({
      id: "passkey",
      name: "passkey",
      credentials: { response: { label: "Passkey response", type: "text" } },
      async authorize(credentials, req) {
        const headers = (req?.headers ?? {}) as Record<string, string | undefined>;
        const challenge = readChallenge(headers.cookie, "login", "");
        const origin = allowedOrigin(headers.origin);
        if (!credentials?.response || !challenge || !origin) throw new Error("Passkey sign-in expired");

        let response: AuthenticationResponseJSON;
        try {
          response = JSON.parse(credentials.response);
        } catch {
          throw new Error("Invalid passkey response");
        }

        const authenticator = await prisma.authenticator.findUnique({
          where: { credentialID: response.id },
          include: { user: true },
        });
        if (!authenticator) throw new Error("Passkey not recognized");

        const { verified, authenticationInfo } = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge,
          expectedOrigin: origin,
          expectedRPID: rpID(),
          credential: toWebAuthnCredential(authenticator),
          requireUserVerification: false,
        }).catch(() => ({ verified: false, authenticationInfo: null }));
        if (!verified || !authenticationInfo) throw new Error("Passkey verification failed");

        await prisma.authenticator.update({
          where: { id: authenticator.id },
          data: { counter: authenticationInfo.newCounter, lastUsedAt: new Date() },
        });

        const user = authenticator.user;
        return {
          id: user.id,
          email: user.email,
          username: user.username,
          handle: user.handle,
          isAnonymous: user.isAnonymous,
          anonHandle: user.anonHandle,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.username = user.username;
        token.handle = user.handle;
        token.isAnonymous = user.isAnonymous;
        token.anonHandle = user.anonHandle;
        token.email = user.email;
      }
      // Check admin status on every token refresh
      token.isAdmin = isAdmin(token.email as string);
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.username = token.username as string;
        session.user.handle = token.handle as string;
        session.user.isAnonymous = token.isAnonymous as boolean;
        session.user.anonHandle = token.anonHandle as string | null;
        session.user.isAdmin = token.isAdmin as boolean;
      }
      return session;
    },
  },
};
