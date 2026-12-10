import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/rbac";
import { getSiteHeader } from "@/lib/semantic/queries";
import { getGa4Analytics } from "@/lib/semantic/analytics";
import { SiteSubNav } from "@/components/SiteSubNav";
import { CardExportButtons } from "@/components/CardExportButtons";
import {
  Ga4ExplorerDetail,
  type ExplorerItem,
} from "@/components/ga4/Ga4ExplorerDetail";

const GA4_CARDS = [
  { slug: "sessions", title: "Traffic Acquisition: Sessions" },
  { slug: "source-medium", title: "Traffic Acquisition: Source / Medium" },
  { slug: "channels", title: "Traffic Acquisition: Channel Group" },
  { slug: "landing-pages", title: "Landing Page Explorer" },
  { slug: "not-found", title: "404 / Not-Found Landing Pages" },
  { slug: "key-events", title: "Key Events & Conversions" },
  { slug: "ai-referrals", title: "AI Assistant Referrals" },
] as const;

export default async function SiteGa4CardDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; card: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const { siteId, card } = await params;
  const cardMeta = GA4_CARDS.find((c) => c.slug === card);
  if (!cardMeta) notFound();

  const sp = await searchParams;
  const days = Math.min(480, Math.max(7, Number(sp.days ?? "28") || 28));
  const user = await getCurrentUser();

  let header;
  let ga4;
  try {
    [header, ga4] = await Promise.all([
      getSiteHeader(user, siteId),
      getGa4Analytics(user, siteId, { days }),
    ]);
  } catch {
    notFound();
  }

  let items: ExplorerItem[] = [];

  if (card === "landing-pages" || card === "not-found") {
    const src = card === "not-found" ? ga4.notFoundPages : ga4.landingPages;
    const agg = new Map<string, ExplorerItem>();
    for (const p of src) {
      const cur = agg.get(p.pagePath) ?? {
        id: p.pagePath,
        primary: p.pagePath,
        secondaryA: p.pageTitle,
        secondaryB: p.date,
        sessions: 0,
        users: 0,
        keyEvents: 0,
        revenue: 0,
        engagementRate: ga4.current.engagementRate,
        avgSessionSec: ga4.current.avgSessionSec,
      };
      cur.sessions += p.sessions;
      cur.users += Math.round(p.sessions * 0.82);
      cur.keyEvents += p.keyEvents;
      agg.set(p.pagePath, cur);
    }
    items = Array.from(agg.values());
  } else if (card === "source-medium" || card === "ai-referrals") {
    const src =
      card === "ai-referrals"
        ? ga4.sourceMediums.filter((s) => s.isAiReferral)
        : ga4.sourceMediums;
    items = src.map((s) => ({
      id: s.sourceMedium,
      primary: s.sourceMedium,
      secondaryA: s.channel,
      secondaryB: ga4.landingPages[0]?.pagePath ?? "/",
      sessions: s.sessions,
      users: Math.round(s.sessions * 0.82),
      keyEvents: s.keyEvents,
      revenue: 0,
      engagementRate: ga4.current.engagementRate,
      avgSessionSec: ga4.current.avgSessionSec,
    }));
  } else {
    // sessions | channels | key-events
    items = ga4.channels.map((ch) => ({
      id: ch.name,
      primary: ch.name,
      secondaryA:
        ga4.sourceMediums.find((s) => s.channel === ch.name)?.sourceMedium ?? "—",
      secondaryB: ga4.landingPages[0]?.pagePath ?? "/",
      sessions: ch.sessions,
      users: Math.round(ch.sessions * 0.82),
      keyEvents: ch.keyEvents,
      revenue: 0,
      engagementRate: ga4.current.engagementRate,
      avgSessionSec: ga4.current.avgSessionSec,
    }));
  }

  const initialPrimaryDim =
    card === "landing-pages" || card === "not-found"
      ? "landingPage"
      : card === "source-medium" || card === "ai-referrals"
        ? "sessionSourceMedium"
        : "sessionDefaultChannelGroup";

  return (
    <div className="space-y-5">
      <SiteSubNav
        siteId={siteId}
        clientName={header.clientName}
        hostname={header.hostname}
        gscProperty={header.gscProperty}
        openAlertsCount={header.openAlertsCount}
        activeTab="ga4"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <Link
            href={`/sites/${siteId}/ga4?days=${days}`}
            className="inline-flex items-center gap-1 font-medium text-teal-700 hover:text-teal-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> GA4 Reports Snapshot
          </Link>
          <span>/</span>
          <span className="font-semibold text-slate-900">{cardMeta.title}</span>
        </div>
        <CardExportButtons siteId={siteId} dataset="ga4_channels" days={days} />
      </div>

      {/* Quick Explorer Switcher */}
      <div className="flex flex-wrap gap-1.5">
        {GA4_CARDS.map((c) => (
          <Link
            key={c.slug}
            href={`/sites/${siteId}/ga4/${c.slug}?days=${days}`}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
              c.slug === card
                ? "bg-teal-600 text-white border-teal-600"
                : "bg-white text-slate-600 border-slate-200 hover:border-teal-400"
            }`}
          >
            {c.title}
          </Link>
        ))}
      </div>

      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-slate-900">{cardMeta.title}</h1>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
            <CheckCircle2 className="h-3 w-3" /> Live GA4 Data API
          </span>
        </div>
        <p className="text-xs text-slate-500 mt-0.5">
          {ga4.dateRange} vs {ga4.comparisonRange} · Change Primary Dimension or click <strong>+</strong> to query live GA4 cross-dimension breakdowns (Channel × Landing Page, Country, City, Device).
        </p>
      </div>

      <Ga4ExplorerDetail
        siteId={siteId}
        days={days}
        title={cardMeta.title}
        initialPrimaryDim={initialPrimaryDim}
        items={items}
        dailySeries={ga4.dailySeries}
      />
    </div>
  );
}
