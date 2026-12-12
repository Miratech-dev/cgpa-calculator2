import bcryptjs from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextResponse } from "next/server";
import { prisma } from "./prisma";
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  signSessionToken,
  verifySessionToken,
} from "./session-token";

const BCRYPT_SALT_ROUNDS = 10;
// Precomputed valid bcrypt hash used to equalize timing when a user record does not exist.
const DUMMY_BCRYPT_HASH =
  "$2b$10$L6sq5cpdaONFabYMmmIuLODQaV0OqGt.GwEfgyBZ0iA0bSFm0Rnsm";

export interface SessionUser {
  id: string;
  fullName: string;
  department: string;
  faculty: string;
  photoPath: string | null;
  createdAt: Date;
}

export async function hashPassword(password: string): Promise<string> {
  return bcryptjs.hash(password, BCRYPT_SALT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  passwordHash: string | null | undefined,
): Promise<boolean> {
  if (!passwordHash) {
    await bcryptjs.compare(password, DUMMY_BCRYPT_HASH);
    return false;
  }
  return bcryptjs.compare(password, passwordHash);
}

const isProduction = process.env.NODE_ENV === "production";

export async function attachSessionCookie(
  response: NextResponse,
  userId: string,
): Promise<void> {
  const token = await signSessionToken(userId, SESSION_TTL_SECONDS);
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
    secure: isProduction,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
    secure: isProduction,
  });
}

/**
 * Verifies the HTTP-only session cookie and loads the authenticated user from PostgreSQL.
 * Never returns passwordHash.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const verified = await verifySessionToken(token);

  if (!verified) {
    return null;
  }

  return prisma.user.findUnique({
    where: { id: verified.userId },
    select: {
      id: true,
      fullName: true,
      department: true,
      faculty: true,
      photoPath: true,
      createdAt: true,
    },
  });
}

/**
 * Enforces authentication for server components and redirects unauthenticated users to Sign In.
 */
export async function requireSessionUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    redirect("/sign-in");
  }
  return user;
}

