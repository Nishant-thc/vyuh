import { prisma } from "@/lib/db";
import { ClientCloudflareSubmitForm } from "@/components/ClientCloudflareSubmitForm";
import { Cloud, ShieldAlert } from "lucide-react";

/**
 * Clean, client-facing page sent via email to a property owner
 * so they can grant strictly View-Only Cloudflare log access in 2 clicks.
 */
export default async function ClientConnectCloudflarePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const reqConn = await prisma.sourceConnection.findFirst({
    where: {
      tokenEncryptedRef: token,
      provider: { in: ["CLOUDFLARE_REQUEST", "CLOUDFLARE"] },
    },
  });

  if (!reqConn) {
    return (
      <div className="max-w-md mx-auto mt-14 bg-white border border-rose-200 rounded-xl p-6 text-center space-y-2">
        <ShieldAlert className="h-8 w-8 text-rose-600 mx-auto" />
        <h1 className="text-base font-semibold text-slate-900">
          Request Link Invalid or Expired
        </h1>
        <p className="text-xs text-slate-500">
          Please ask your SEO team to send a fresh Cloudflare view-only access request.
        </p>
      </div>
    );
  }

  const meta = JSON.parse(reqConn.metadataJson) as {
    hostname?: string;
    clientName?: string;
    requestedBy?: string;
  };

  return (
    <div className="max-w-lg mx-auto mt-8 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5">
      <div className="space-y-1">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
          <Cloud className="h-4 w-4" /> O+ SEO Hub — View-Only Cloudflare Access
        </div>
        <h1 className="text-xl font-semibold text-slate-900">
          Connect {meta.hostname ?? "your website"} for AI Bot &amp; Crawler Insights
        </h1>
        <p className="text-xs text-slate-500">
          Requested by <strong>{meta.requestedBy ?? "your SEO team"}</strong>. Used
          exclusively to analyze AI bots, search crawlers, and page requests.
        </p>
      </div>

      <ClientCloudflareSubmitForm
        requestToken={token}
        hostname={meta.hostname ?? "your domain"}
        clientName={meta.clientName ?? meta.hostname ?? "Website"}
      />
    </div>
  );
}
