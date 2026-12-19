import { NextResponse } from "next/server";
import { attachSessionCookie, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getClientIp,
  signInAccountLimiter,
  signInIpLimiter,
} from "@/lib/rate-limit";
import { validateSignInFields } from "@/lib/validation";

function tooManyRequestsResponse(retryAfterSeconds: number) {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  return NextResponse.json(
    {
      error: `Too many sign-in attempts. Please try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
      },
    },
  );
}

export async function POST(request: Request) {
  const clientIp = getClientIp(request);
  const ipKey = `signin:ip:${clientIp}`;
  try {
    const ipDecision = await signInIpLimiter.check(ipKey);
    if (!ipDecision.allowed) {
      return tooManyRequestsResponse(ipDecision.retryAfterSeconds);
    }

    let body: { fullName?: unknown; password?: unknown };
    try {
      const parsed: unknown = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json(
          { error: "Invalid request payload." },
          { status: 400 },
        );
      }
      body = parsed as { fullName?: unknown; password?: unknown };
    } catch {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 },
      );
    }

    const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    const validation = validateSignInFields({ fullName, password });
    if (!validation.valid) {
      return NextResponse.json(
        {
          error: "Please enter your Full Name and Password.",
          fieldErrors: validation.fieldErrors,
        },
        { status: 400 },
      );
    }

    const fullNameKey = fullName.toLowerCase();
    const accountKey = `signin:acct:${clientIp}:${fullNameKey}`;
    const accountDecision = await signInAccountLimiter.check(accountKey);
    if (!accountDecision.allowed) {
      return tooManyRequestsResponse(accountDecision.retryAfterSeconds);
    }

    await signInIpLimiter.record(ipKey);

    const user = await prisma.user.findUnique({
      where: { fullNameKey },
      select: {
        id: true,
        fullName: true,
        department: true,
        faculty: true,
        photoPath: true,
        passwordHash: true,
      },
    });

    const passwordMatches = await verifyPassword(password, user?.passwordHash);
    if (!user || !passwordMatches) {
      await signInAccountLimiter.record(accountKey);

      return NextResponse.json(
        { error: "Invalid Full Name or Password." },
        { status: 401 },
      );
    }

    await signInAccountLimiter.reset(accountKey);

    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          fullName: user.fullName,
          department: user.department,
          faculty: user.faculty,
          photoPath: user.photoPath,
        },
      },
      { status: 200 },
    );

    await attachSessionCookie(response, user.id);
    return response;
  } catch (error) {
    console.error("Sign-in error:", error);
    const message =
      error instanceof Error && error.message.includes("SESSION_SECRET")
        ? "Authentication is not configured (SESSION_SECRET missing)."
        : "Unable to sign in right now. Please try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
