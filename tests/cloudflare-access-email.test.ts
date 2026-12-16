import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { AuthorizationError, buildAuthContextForUserId } from "@/lib/auth/rbac";
import { middleware } from "@/middleware";
import {
  CloudflareAccessBlockedError,
  detectCloudflareAccessInterception,
  fetchWithCloudflareAccess,
  getCloudflareAccessConfigStatus,
  getCloudflareAccessHeaders,
  resolveClientFacingBaseUrl,
} from "@/lib/cloudflare-access";
import { checkRemoteMcpReadiness } from "@/lib/connectivity";
import {
  dispatchClientReportEmail,
  dispatchCloudflareAccessRequestEmail,
  sendTransactionalEmail,
} from "@/lib/services/email";

describe("Cloudflare Access Helper — Header Injection, Interception Detection & Middleware", () => {
  it("injects CF-Access-Client-Id and CF-Access-Client-Secret headers only when both are set", async () => {
    const both = getCloudflareAccessHeaders({
      CF_ACCESS_CLIENT_ID: "cid_123.access",
      CF_ACCESS_CLIENT_SECRET: "csec_secret_456",
    });
    expect(both).toEqual({
      "CF-Access-Client-Id": "cid_123.access",
      "CF-Access-Client-Secret": "csec_secret_456",
    });

    const partial = getCloudflareAccessHeaders({
      CF_ACCESS_CLIENT_ID: "cid_only.access",
    });
    expect(partial).toEqual({});
    expect(
      getCloudflareAccessConfigStatus({ CF_ACCESS_CLIENT_ID: "cid_only.access" }).partial
    ).toBe(true);

    let capturedHeaders: Headers | null = null;
    await fetchWithCloudflareAccess(
      "https://seo.opositive.io/api/mcp",
      { method: "GET" },
      {
        env: {
          CF_ACCESS_CLIENT_ID: "cid_123.access",
          CF_ACCESS_CLIENT_SECRET: "csec_secret_456",
        },
        fetchFn: async (_url, init) => {
          capturedHeaders = new Headers(init?.headers);
          return new Response(JSON.stringify({ enabled: true }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      }
    );

    expect(capturedHeaders!.get("CF-Access-Client-Id")).toBe("cid_123.access");
    expect(capturedHeaders!.get("CF-Access-Client-Secret")).toBe("csec_secret_456");
  });

  it("detects Cloudflare Access 302 redirects and HTML email-OTP login interstitials", async () => {
    const redirectRes = new Response(null, {
      status: 302,
      headers: {
        Location:
          "https://opositive.cloudflareaccess.com/cdn-cgi/access/login/seo.opositive.io?kid=abc",
      },
    });
    const r1 = detectCloudflareAccessInterception(redirectRes);
    expect(r1.intercepted).toBe(true);
    expect(r1.accessDomain).toBe("opositive.cloudflareaccess.com");
    expect(r1.reason).toContain("redirected (HTTP 302)");

    const htmlInterstitial = new Response(
      "<!doctype html><html><head><title>Sign in ・ Cloudflare Access</title></head><body>Enter your email for a one-time PIN</body></html>",
      {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "cf-access-domain": "opositive.cloudflareaccess.com",
        },
      }
    );
    const body = await htmlInterstitial.clone().text();
    const r2 = detectCloudflareAccessInterception(htmlInterstitial, body);
    expect(r2.intercepted).toBe(true);
    expect(r2.reason).toContain("interactive email-verification HTML page");

    // Normal JSON response passes cleanly
    const okJson = new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
    expect(detectCloudflareAccessInterception(okJson, '{"ok":true}').intercepted).toBe(
      false
    );

    // throwOnInterception raises CloudflareAccessBlockedError
    await expect(
      fetchWithCloudflareAccess(
        "https://seo.opositive.io/api/cron/sync",
        { method: "POST" },
        {
          throwOnInterception: true,
          fetchFn: async () => redirectRes.clone(),
        }
      )
    ).rejects.toThrow(CloudflareAccessBlockedError);
  });

  it("surfaces Cloudflare Access blocking clearly in checkRemoteMcpReadiness and attaches Service Token headers", async () => {
    let sawCfHeader = false;
    const blockedCheck = await checkRemoteMcpReadiness({
      env: {
        FEATURE_REMOTE_MCP: "true",
        NEXT_PUBLIC_APP_URL: "https://seo.opositive.io",
        CF_ACCESS_CLIENT_ID: "cid_test.access",
        CF_ACCESS_CLIENT_SECRET: "csec_test_secret",
      },
      fetchFn: async (_url, init) => {
        const h = new Headers(init?.headers);
        if (h.get("CF-Access-Client-Id") === "cid_test.access") {
          sawCfHeader = true;
        }
        return new Response(null, {
          status: 302,
          headers: {
            Location: "https://opositive.cloudflareaccess.com/cdn-cgi/access/login/seo.opositive.io",
          },
        });
      },
    });

    expect(sawCfHeader).toBe(true);
    expect(blockedCheck.status).toBe("misconfigured");
    expect(blockedCheck.details.cloudflareAccessIntercepted).toBe(true);
    expect(blockedCheck.summary).toContain("Blocked by Cloudflare Access");
    expect(JSON.stringify(blockedCheck)).not.toContain("csec_test_secret");
  });

  it("allows unauthenticated external clients to access /client-connect/* and /share/* in middleware", () => {
    const clientConnectReq = new NextRequest(
      "https://seo.opositive.io/client-connect/abc123token"
    );
    const clientConnectRes = middleware(clientConnectReq);
    expect(clientConnectRes.headers.get("location")).toBeNull();

    const shareReq = new NextRequest("https://seo.opositive.io/share/nayara-nov-2026");
    const shareRes = middleware(shareReq);
    expect(shareRes.headers.get("location")).toBeNull();

    // Internal agency route still requires session cookie
    const internalReq = new NextRequest("https://seo.opositive.io/connect");
    const internalRes = middleware(internalReq);
    expect(internalRes.headers.get("location")).toContain("/signup");

    // Dedicated CLIENT_PORTAL_BASE_URL takes precedence over NEXT_PUBLIC_APP_URL
    const resolved = resolveClientFacingBaseUrl({
      NEXT_PUBLIC_APP_URL: "https://internal.opositive.io/",
      CLIENT_PORTAL_BASE_URL: "https://portal.opositive.io/",
    });
    expect(resolved.baseUrl).toBe("https://portal.opositive.io");
    expect(resolved.usesDedicatedClientPortalUrl).toBe(true);
  });
});

describe("Transactional Email Dispatch — Interception Detection, Direct Delivery & RBAC", () => {
  it("sends email via Resend directly without attaching CF secrets to api.resend.com, and detects CF Access interception on custom relays", async () => {
    let resendHeaders: Headers | null = null;
    const okRes = await sendTransactionalEmail(
      {
        to: "client@nayaraenergy.com",
        subject: "Monthly SEO Report",
        text: "Report ready.",
      },
      {
        env: {
          RESEND_API_KEY: "re_test_valid_key",
          EMAIL_FROM: "O+ SEO Hub <reports@opositive.io>",
          CF_ACCESS_CLIENT_ID: "cf_id_should_not_go_to_resend",
          CF_ACCESS_CLIENT_SECRET: "cf_secret_should_not_go_to_resend",
        },
        fetchFn: async (_url, init) => {
          resendHeaders = new Headers(init?.headers);
          return new Response(JSON.stringify({ id: "email_123" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      }
    );
    expect(okRes.sent).toBe(true);
    expect(okRes.messageId).toBe("email_123");
    expect(okRes.blockedByCloudflareAccess).toBe(false);
    // CF Service Token must NOT be leaked to third-party api.resend.com
    expect(resendHeaders!.get("CF-Access-Client-Id")).toBeNull();

    // Custom Cloudflare-fronted relay receives CF-Access-* headers and flags HTML interception
    let relaySawCfHeader = false;
    const blockedRelay = await sendTransactionalEmail(
      {
        to: "client@nayaraenergy.com",
        subject: "Test",
        text: "Test",
      },
      {
        env: {
          RESEND_API_KEY: "re_test_valid_key",
          EMAIL_API_URL: "https://mail-relay.opositive.io/send",
          CF_ACCESS_CLIENT_ID: "relay_cid.access",
          CF_ACCESS_CLIENT_SECRET: "relay_csec_secret",
        },
        fetchFn: async (_url, init) => {
          const h = new Headers(init?.headers);
          relaySawCfHeader =
            h.get("CF-Access-Client-Id") === "relay_cid.access" &&
            h.get("CF-Access-Client-Secret") === "relay_csec_secret";
          return new Response(
            "<html><title>Sign in ・ Cloudflare Access</title></html>",
            {
              status: 200,
              headers: {
                "Content-Type": "text/html",
                "cf-access-domain": "opositive.cloudflareaccess.com",
              },
            }
          );
        },
      }
    );
    expect(relaySawCfHeader).toBe(true);
    expect(blockedRelay.sent).toBe(false);
    expect(blockedRelay.blockedByCloudflareAccess).toBe(true);
    expect(blockedRelay.error).toContain("Cloudflare Access");
    expect(blockedRelay.remediation?.length).toBeGreaterThan(0);

    // Resend 422 unverified sender domain gives clear diagnostic
    const unverifiedDomain = await sendTransactionalEmail(
      { to: "client@external.com", subject: "Hello", text: "Body" },
      {
        env: { RESEND_API_KEY: "re_test_key" },
        fetchFn: async () =>
          new Response(JSON.stringify({ message: "Domain not verified" }), {
            status: 422,
            headers: { "Content-Type": "application/json" },
          }),
      }
    );
    expect(unverifiedDomain.sent).toBe(false);
    expect(unverifiedDomain.error).toContain("422");
    expect(unverifiedDomain.remediation?.[0]).toContain("EMAIL_FROM");
  });

  it("dispatches client Cloudflare invites & report emails in-process (zero loopback fetches) and enforces RBAC + 401 revocation", async () => {
    const owner = await buildAuthContextForUserId("user_owner_aarav");
    const priya = await buildAuthContextForUserId("user_am_priya");
    const vikram = await buildAuthContextForUserId("user_revoked_ex");
    expect(owner).not.toBeNull();
    expect(priya).not.toBeNull();
    expect(vikram).not.toBeNull();

    // 1. OWNER dispatches Cloudflare access invite with ZERO loopback calls to app URL
    const fetchedUrls: string[] = [];
    const cfInvite = await dispatchCloudflareAccessRequestEmail(
      owner!,
      {
        siteId: "site_nayara",
        ownerEmail: "infra@nayaraenergy.com",
        ownerName: "Nayara Ops",
      },
      {
        env: {
          RESEND_API_KEY: "re_test_valid",
          EMAIL_FROM: "O+ SEO Hub <reports@opositive.io>",
          NEXT_PUBLIC_APP_URL: "https://internal.opositive.io",
          CLIENT_PORTAL_BASE_URL: "https://portal.opositive.io",
        },
        fetchFn: async (input) => {
          fetchedUrls.push(String(input));
          return new Response(JSON.stringify({ id: "msg_cf_1" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      }
    );

    expect(cfInvite.emailSentViaProvider).toBe(true);
    expect(cfInvite.blockedByCloudflareAccess).toBe(false);
    expect(cfInvite.clientSubmitUrl).toContain("https://portal.opositive.io/client-connect/");
    // Strictly called Resend directly — NO loopback fetch to internal.opositive.io!
    expect(fetchedUrls).toEqual(["https://api.resend.com/emails"]);

    // Clean up synthetic CLOUDFLARE_REQUEST row
    await prisma.sourceConnection.deleteMany({
      where: {
        provider: "CLOUDFLARE_REQUEST",
        tokenEncryptedRef: cfInvite.requestToken,
      },
    });

    // 2. Priya (scoped to Nayara) can email a Nayara report directly via internal semantic layer
    const nayaraReport = await prisma.clientReport.findFirst({
      where: { clientId: "client_nayara" },
    });
    expect(nayaraReport).not.toBeNull();

    const reportUrls: string[] = [];
    const reportEmail = await dispatchClientReportEmail(
      priya!,
      {
        reportId: nayaraReport!.id,
        recipientEmail: "marketing@nayaraenergy.com",
        recipientName: "Nayara Marketing",
      },
      {
        env: {
          RESEND_API_KEY: "re_test_valid",
          CLIENT_PORTAL_BASE_URL: "https://portal.opositive.io",
        },
        fetchFn: async (input) => {
          reportUrls.push(String(input));
          return new Response(JSON.stringify({ id: "msg_rep_1" }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        },
      }
    );
    expect(reportEmail.emailSentViaProvider).toBe(true);
    expect(reportEmail.portalUrl).toContain("https://portal.opositive.io/share/");
    expect(reportUrls).toEqual(["https://api.resend.com/emails"]);

    // 3. RBAC isolation: Priya cannot send Cloudflare request (lacks manage_sources) or email unauthorized client reports
    await expect(
      dispatchCloudflareAccessRequestEmail(priya!, {
        siteId: "site_kestrel",
        ownerEmail: "ops@kestrelcloud.io",
      })
    ).rejects.toThrow(AuthorizationError);

    // 4. Revoked user Vikram MUST be rejected with 401 on all client email flows
    await expect(
      dispatchCloudflareAccessRequestEmail(vikram!, {
        siteId: "site_nayara",
        ownerEmail: "infra@nayaraenergy.com",
      })
    ).rejects.toThrow(AuthorizationError);

    await expect(
      dispatchClientReportEmail(vikram!, {
        reportId: nayaraReport!.id,
        recipientEmail: "marketing@nayaraenergy.com",
      })
    ).rejects.toThrow(AuthorizationError);
  });
});
