import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertPermission, getCurrentUser } from "@/lib/auth/rbac";
import { encryptSecret } from "@/lib/crypto";
import { recordAuditEvent } from "@/lib/audit";
import {
  exchangeBingOAuthCode,
  listBingSitesWithBearer,
} from "@/lib/connectors/bing";

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const baseUrl = reqUrl.origin;
  const redirectUri = `${baseUrl}/api/auth/bing/callback`;
  const { searchParams } = reqUrl;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  const cookieStore = await cookies();
  const expectedState = cookieStore.get("o_plus_bing_oauth_state")?.value;
  cookieStore.delete("o_plus_bing_oauth_state");

  const [chainNext, gscCount, ga4Count] = (state ?? expectedState ?? "").split(/[:_]/);
  const isChainedCf = chainNext === "cf";
  const googleParams =
    gscCount && gscCount !== "0" ? `&google=connected&gsc=${gscCount}&ga4=${ga4Count || "0"}` : "";

  if (error) {
    // Graceful skip if user cancels Bing during chained sign-up — continue to Cloudflare/Connect!
    return NextResponse.redirect(
      `${baseUrl}/connect?${isChainedCf ? "next=cloudflare" : ""}${googleParams}&info=${encodeURIComponent(
        "Bing skipped — you can connect Bing anytime below."
      )}`
    );
  }

  if (!code || !state || state !== expectedState) {
    return NextResponse.redirect(
      `${baseUrl}/connect?error=${encodeURIComponent("Invalid or expired Bing OAuth state.")}`
    );
  }

  try {
    const user = await getCurrentUser();
    assertPermission(user, "manage_sources");

    const tokens = await exchangeBingOAuthCode(code, redirectUri);
    const sitesData = await listBingSitesWithBearer(tokens.accessToken);

    await prisma.sourceConnection.create({
      data: {
        orgId: user.orgId,
        provider: "BING",
        accountEmail: `bing-oauth (${sitesData.sites.length} sites)`,
        scopes: "webmaster.manage",
        status: "CONNECTED",
        lastSuccessAt: new Date(),
        tokenEncryptedRef: `aes256gcm://db/bing-oauth/${user.id}`,
        encryptedCredentials: encryptSecret(
          JSON.stringify({
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            expiresAt: Date.now() + tokens.expiresIn * 1000,
          })
        ),
        metadataJson: JSON.stringify(sitesData),
      },
    });

    await recordAuditEvent({
      orgId: user.orgId,
      userId: user.id,
      channel: "UI",
      action: "BING_OAUTH_CONNECTED",
      metadata: { verifiedSitesCount: sitesData.sites.length },
    });

    return NextResponse.redirect(
      `${baseUrl}/connect?bing=connected&sites=${sitesData.sites.length}${googleParams}${
        isChainedCf ? "&next=cloudflare" : ""
      }`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Bing connection failed";
    return NextResponse.redirect(
      `${baseUrl}/connect?error=${encodeURIComponent(msg)}`
    );
  }
}
