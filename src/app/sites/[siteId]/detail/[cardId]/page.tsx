import { getCurrentUser } from "@/lib/auth/rbac";
import { getV4CardDetail } from "@/lib/semantic/v4-client-data";
import { ClientTopBar } from "@/components/v4/ClientTopBar";
import { V4CardDetail } from "@/components/v4/V4CardDetail";

export const dynamic = "force-dynamic";

export default async function SiteCardDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ siteId: string; cardId: string }>;
  searchParams: Promise<{ days?: string }>;
}) {
  const [{ siteId, cardId }, sp, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);
  const days = Number(sp.days ?? 28) || 28;
  const { bundle, detail } = await getV4CardDetail(user, siteId, cardId, days);

  return (
    <div>
      <ClientTopBar {...bundle.topBar} />
      <V4CardDetail {...detail} />
    </div>
  );
}
