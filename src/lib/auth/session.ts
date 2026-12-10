import crypto from "crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";

export const SESSION_COOKIE_NAME = "o_plus_session";

export async function createUserSession(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date();
  expiresAt.setUTCDate(expiresAt.getUTCDate() + 30);

  await prisma.userSession.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
    },
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });

  return rawToken;
}

export async function getSessionUserId(): Promise<string | null> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!raw) return null;
    const session = await prisma.userSession.findUnique({
      where: { tokenHash: sha256Hex(raw) },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      return null;
    }
    return session.userId;
  } catch {
    return null;
  }
}

export async function destroyCurrentSession(): Promise<void> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (raw) {
      await prisma.userSession.updateMany({
        where: { tokenHash: sha256Hex(raw), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    cookieStore.delete(SESSION_COOKIE_NAME);
  } catch {
    // ignore outside request context
  }
}
