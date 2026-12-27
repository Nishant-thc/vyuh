import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertPermission, buildAuthContextForUserId, getCurrentUser } from "@/lib/auth/rbac";
import { createUserSession, getSessionUserId } from "@/lib/auth/session";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { recordAuditEvent } from "@/lib/audit";
import {
  exchangeGoogleCode,
  GOOGLE_ADS_OAUTH_SCOPES,
  GOOGLE_OAUTH_SCOPES,
  listGoogleProperties,
} from "@/lib/connectors/google";
import { GOOGLE_ADS_PROVIDER, listAccessibleAdsCustomers } from "@/lib/connectors/google-ads";
import { isBingOAuthConfigured } from "@/lib/connectors/bing";
import { autoImportGoogleSitesForOrg } from "@/lib/connectors/auto-import";

export async function GET(request: Request) {
  const reqUrl = new URL(request.url);
  const baseUrl = reqUrl.origin;
  const redirectUri = `${baseUrl}/api/auth/google/callback`;
  const { searchParams } = reqUrl;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  if (error) {
    return NextResponse.redirect(
      `${baseUrl}/connect?error=${encodeURIComponent(`Google OAuth denied: ${error}`)}`
    );
  }

  const cookieStore = await cookies();
  const expectedState = cookieStore.get("o_plus_google_oauth_state")?.value;
  cookieStore.delete("o_plus_google_oauth_state");

  if (!code || !state || state !== expectedState) {
    return NextResponse.redirect(
      `${baseUrl}/connect?error=${encodeURIComponent(
        "Invalid or expired OAuth state. Please try connecting Google again."
      )}`
    );
  }

  const isSignupMode = state.startsWith("signup:");
  const isChainedFlow = state.includes(":chain:");

  try {
    const exchanged = await exchangeGoogleCode(code, redirectUri);

    // Keyword Planner consent: store the Ads login on its own and stop. It must not import
    // Search Console properties or touch the main Google connection.
    if (state.startsWith("ads:")) {
      const user = await getCurrentUser();
      assertPermission(user, "manage_sources");
      const prev = await prisma.sourceConnection.findFirst({
        where: { orgId: user.orgId, provider: GOOGLE_ADS_PROVIDER, accountEmail: exchanged.email },
        select: { id: true, encryptedCredentials: true },
      });
      let preservedRefresh = exchanged.refreshToken;
      if (!preservedRefresh && prev?.encryptedCredentials) {
        try {
          const parsed = JSON.parse(decryptSecret(prev.encryptedCredentials)) as { refreshToken?: string | null };
          if (parsed.refreshToken) preservedRefresh = parsed.refreshToken;
        } catch {
          // ignore
        }
      }
      const encryptedCredentials = encryptSecret(
        JSON.stringify({
          accessToken: exchanged.accessToken,
          refreshToken: preservedRefresh,
          expiresAt: Date.now() + exchanged.expiresIn * 1000,
        })
      );
      const customers = await listAccessibleAdsCustomers(exchanged.accessToken).catch(() => []);
      const data = {
        status: "CONNECTED",
        errorMessage: null,
        lastSuccessAt: new Date(),
        encryptedCredentials,
        metadataJson: JSON.stringify({ customers, discoveredAt: new Date().toISOString() }),
      };
      if (prev) {
        await prisma.sourceConnection.update({ where: { id: prev.id }, data });
      } else {
        await prisma.sourceConnection.create({
          data: {
            ...data,
            orgId: user.orgId,
            provider: GOOGLE_ADS_PROVIDER,
            accountEmail: exchanged.email,
            scopes: GOOGLE_ADS_OAUTH_SCOPES.join(" "),
            tokenEncryptedRef: `aes256gcm://db/google-ads/${exchanged.email}`,
          },
        });
      }
      await recordAuditEvent({
        orgId: user.orgId,
        userId: user.id,
        channel: "UI",
        action: "GOOGLE_ADS_CONNECTED",
        target: exchanged.email,
        metadata: { customerCount: customers.length },
      });
      const msg =
        customers.length > 0
          ? `Google Ads (${exchanged.email}) connected with ${customers.length} customer ID(s). Open any report's Search demand tab to pull volumes.`
          : `Google Ads (${exchanged.email}) connected. Open a report's Search demand tab to get volumes.`;
      return NextResponse.redirect(
        `${baseUrl}/connect?ads=connected&info=${encodeURIComponent(msg)}`
      );
    }
    const props = await listGoogleProperties(exchanged.accessToken);

    let activeUser;
    const existingSessionUserId = await getSessionUserId();

    if (isSignupMode && !existingSessionUserId) {
      // 1-Click Sign-Up / Sign-In with Google: find or create User + Org
      let dbUser = await prisma.user.findUnique({
        where: { email: exchanged.email.toLowerCase() },
      });

      if (!dbUser) {
        const slugBase = exchanged.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
        const org = await prisma.organisation.create({
          data: {
            name: `${exchanged.name}'s Workspace`,
            slug: `${slugBase || "agency"}-${crypto.randomBytes(3).toString("hex")}`,
          },
        });

        dbUser = await prisma.user.create({
          data: {
            orgId: org.id,
            email: exchanged.email.toLowerCase(),
            name: exchanged.name,
            title: "Workspace Owner",
            role: "OWNER",
            status: "ACTIVE",
          },
        });
      }

      await createUserSession(dbUser.id);
      activeUser = await buildAuthContextForUserId(dbUser.id);
      if (!activeUser) throw new Error("Failed to initialize user session");
    } else {
      activeUser = await getCurrentUser();
      assertPermission(activeUser, "manage_sources");
    }

    const existingConn = await prisma.sourceConnection.findFirst({
      where: {
        orgId: activeUser.orgId,
        provider: "GOOGLE",
        accountEmail: exchanged.email,
      },
    });

    // Preserve any existing refreshToken if Google did not issue a new one on re-consent
    let preservedRefreshToken: string | null = exchanged.refreshToken;
    if (!preservedRefreshToken && existingConn?.encryptedCredentials) {
      try {
        const prevCreds = JSON.parse(decryptSecret(existingConn.encryptedCredentials)) as {
          refreshToken?: string | null;
        };
        if (prevCreds.refreshToken) preservedRefreshToken = prevCreds.refreshToken;
      } catch {
        // ignore malformed prior credentials
      }
    }

    const encryptedCredentials = encryptSecret(
      JSON.stringify({
        accessToken: exchanged.accessToken,
        refreshToken: preservedRefreshToken,
        expiresAt: Date.now() + exchanged.expiresIn * 1000,
      })
    );

    if (existingConn) {
      await prisma.sourceConnection.update({
        where: { id: existingConn.id },
        data: {
          status: "CONNECTED",
          errorMessage: null,
          lastSuccessAt: new Date(),
          encryptedCredentials,
          metadataJson: JSON.stringify(props),
        },
      });
    } else {
      await prisma.sourceConnection.create({
        data: {
          orgId: activeUser.orgId,
          provider: "GOOGLE",
          accountEmail: exchanged.email,
          scopes: GOOGLE_OAUTH_SCOPES.join(" "),
          status: "CONNECTED",
          lastSuccessAt: new Date(),
          tokenEncryptedRef: `aes256gcm://db/google/${exchanged.email}`,
          encryptedCredentials,
          metadataJson: JSON.stringify(props),
        },
      });
    }

    await autoImportGoogleSitesForOrg(
      activeUser.orgId,
      props.gscSites,
      props.ga4Properties
    ).catch(() => null);

    await recordAuditEvent({
      orgId: activeUser.orgId,
      userId: activeUser.id,
      channel: "UI",
      action: isSignupMode ? "GOOGLE_1CLICK_SIGNUP_CONNECTED" : "GOOGLE_OAUTH_CONNECTED",
      target: exchanged.email,
      metadata: {
        gscPropertiesFound: props.gscSites.length,
        ga4PropertiesFound: props.ga4Properties.length,
      },
    });

    // Only auto-redirect into Bing OAuth during sign-up when BING_OAUTH_VERIFIED=true is explicitly enabled
    // (prevents unapproved/disabled Bing OAuth apps from trapping new users on Bing's error page).
    // Otherwise land cleanly on /connect with Google connected and the Bing quick-connect card opened!
    const bingAutoChainEnabled =
      isChainedFlow &&
      isBingOAuthConfigured() &&
      process.env.BING_OAUTH_VERIFIED === "true";

    if (bingAutoChainEnabled) {
      const existingBing = await prisma.sourceConnection.findFirst({
        where: { orgId: activeUser.orgId, provider: "BING", status: "CONNECTED" },
      });
      if (!existingBing) {
        return NextResponse.redirect(
          `${baseUrl}/api/auth/bing?chain=cloudflare&gsc=${props.gscSites.length}&ga4=${props.ga4Properties.length}`
        );
      }
    }

    return NextResponse.redirect(
      `${baseUrl}/connect?google=connected&gsc=${props.gscSites.length}&ga4=${props.ga4Properties.length}${
        isChainedFlow ? "&next=bing" : ""
      }`
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Google connection failed";
    return NextResponse.redirect(
      `${baseUrl}/connect?error=${encodeURIComponent(msg)}`
    );
  }
}
