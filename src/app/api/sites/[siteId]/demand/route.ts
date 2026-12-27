import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { assertSiteAccess, AuthorizationError, getCurrentUser } from "@/lib/auth/rbac";
import { DEMAND_GEOS } from "@/lib/connectors/google-ads";
import type { GscScope } from "@/lib/connectors/gsc-history";
import { saveClientMcpRules } from "@/lib/mcp/client-rules";
import { importDemandCsv, refreshDemandFromAds } from "@/lib/semantic/keyword-demand-store";
import { demandKeywordCandidates } from "@/lib/semantic/project-report";
import { resolveReportScope, toGscScope } from "@/lib/semantic/report-timeline";

export const maxDuration = 60;
const MAX_FILE_CHARS = 5_000_000;

/** POST { action: "import", text, geo } or { action: "refresh", reportId?, geo } */
export async function POST(request: Request, context: { params: Promise<{ siteId: string }> }) {
  try {
    const user = await getCurrentUser();
    const { siteId } = await context.params;
    const { clientId } = await assertSiteAccess(user, siteId, "edit_rules");
    const body = (await request.json()) as {
      action?: string;
      text?: string;
      geo?: string;
      reportId?: string;
      brandTerms?: string[];
      competitors?: Array<{ name: string; terms: string[] }>;
      adsCustomerId?: string;
    };
    const geo = body.geo && DEMAND_GEOS[body.geo] ? body.geo : undefined;

    if (body.action === "save_brand_competitors") {
      const brandTerms = Array.isArray(body.brandTerms)
        ? body.brandTerms.map((t) => String(t).trim()).filter(Boolean).slice(0, 50)
        : [];
      const compList = Array.isArray(body.competitors)
        ? body.competitors
            .map((c) => ({
              name: String(c.name ?? "").trim(),
              terms: Array.isArray(c.terms)
                ? c.terms.map((t) => String(t).trim()).filter(Boolean).slice(0, 30)
                : [],
            }))
            .filter((c) => c.name.length > 0)
            .slice(0, 15)
        : [];
      const competitorBrandTerms: Record<string, string[]> = {};
      for (const c of compList) {
        competitorBrandTerms[c.name] = c.terms.length > 0 ? c.terms : [c.name];
      }
      await prisma.client.update({
        where: { id: clientId },
        data: { brandedTermsJson: JSON.stringify(brandTerms) },
      });
      await saveClientMcpRules(user, siteId, {
        competitors: compList.map((c) => c.name),
        competitorBrandTerms,
        ...(body.adsCustomerId !== undefined
          ? { adsCustomerId: body.adsCustomerId.replace(/\D/g, "") || undefined }
          : {}),
      });
      return NextResponse.json({ ok: true, brandTerms, competitors: compList });
    }

    if (body.action === "import") {
      if (typeof body.text !== "string" || !body.text.trim()) return NextResponse.json({ error: "The file is empty." }, { status: 400 });
      if (body.text.length > MAX_FILE_CHARS) return NextResponse.json({ error: "This file is too large. Split it into smaller exports." }, { status: 413 });
      return NextResponse.json({ ok: true, ...(await importDemandCsv(user, siteId, body.text, { geo })) });
    }
    if (body.action === "refresh") {
      let scope: GscScope = { kind: "site" };
      if (body.reportId) {
        const report = await prisma.clientReport.findFirst({ where: { id: body.reportId, siteId, deletedAt: null } });
        if (!report) return NextResponse.json({ error: "Report not found" }, { status: 404 });
        scope = toGscScope(await resolveReportScope(report));
      }
      const keywords = await demandKeywordCandidates(siteId, scope);
      return NextResponse.json({ ok: true, ...(await refreshDemandFromAds(user, siteId, keywords, { geo })) });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const status = err instanceof AuthorizationError ? err.statusCode : 422;
    return NextResponse.json({ error: err instanceof Error ? err.message : "Couldn't save search demand" }, { status });
  }
}
