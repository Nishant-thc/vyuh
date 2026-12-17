/**
 * Canonical O+ Metric & Classification Engine (PRD §4.3, §4.5, §7)
 *
 * Single source of truth for:
 * - Impression-weighted average position (never averaging pre-averaged values)
 * - CTR and period-over-period delta calculations
 * - Authoritative GSC totals vs visible query-row hidden-term gap
 * - Branded / non-branded classification
 * - First-match-wins keyword bucket assignment
 * - Striking distance & content decay detection
 * - Release Gate 1 reconciliation check (~1% tolerance)
 */

export interface MetricRow {
  clicks: number;
  impressions: number;
  positionSum: number;
  isProvisional?: boolean;
}

export interface AggregatedMetrics {
  clicks: number;
  impressions: number;
  ctr: number;
  weightedPosition: number;
  positionSum: number;
  provisionalRows: number;
  finalizedRows: number;
}

export interface HiddenTermGap {
  authoritativeClicks: number;
  visibleQueryClicks: number;
  hiddenClicks: number;
  hiddenClicksShare: number;
  authoritativeImpressions: number;
  visibleQueryImpressions: number;
  hiddenImpressions: number;
  hiddenImpressionsShare: number;
}

export interface BucketRuleDef {
  id?: string;
  name: string;
  priority: number;
  matchMode?: "ANY" | "ALL";
  patterns: string[];
  exclusions?: string[];
}

export interface StrikingDistanceCandidate {
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  weightedPosition: number;
  isBranded: boolean;
  bucketName: string | null;
  targetPosition: number;
  expectedTargetCtr: number;
  estimatedIncrementalClicks: number;
  ctrCurveSource: "SITE_CTR_CURVE" | "CONSERVATIVE_BENCHMARK";
}

export interface ContentDecayCandidate {
  pageUrl: string;
  pageType: string;
  peakPeriodClicks: number;
  recentPeriodClicks: number;
  lostClicks: number;
  decayPercent: number;
  recentImpressions: number;
  recentWeightedPosition: number;
}

export interface ReconciliationResult {
  passed: boolean;
  clicksVariancePct: number;
  impressionsVariancePct: number;
  tolerancePct: number;
  storedClicks: number;
  sourceClicks: number;
  storedImpressions: number;
  sourceImpressions: number;
}

export function computeCtr(clicks: number, impressions: number): number {
  if (impressions <= 0) return 0;
  return clicks / impressions;
}

export function computeWeightedPosition(positionSum: number, impressions: number): number {
  if (impressions <= 0) return 0;
  return positionSum / impressions;
}

export function computeDeltaPct(current: number, baseline: number): number {
  if (baseline === 0) {
    if (current === 0) return 0;
    return 100;
  }
  return ((current - baseline) / Math.abs(baseline)) * 100;
}

export function aggregateMetrics(
  rows: MetricRow[],
  options: { includeProvisional?: boolean } = {}
): AggregatedMetrics {
  const includeProvisional = options.includeProvisional ?? true;
  let clicks = 0;
  let impressions = 0;
  let positionSum = 0;
  let provisionalRows = 0;
  let finalizedRows = 0;

  for (const row of rows) {
    if (row.isProvisional) {
      provisionalRows += 1;
      if (!includeProvisional) continue;
    } else {
      finalizedRows += 1;
    }
    clicks += row.clicks;
    impressions += row.impressions;
    positionSum += row.positionSum;
  }

  return {
    clicks,
    impressions,
    ctr: computeCtr(clicks, impressions),
    weightedPosition: computeWeightedPosition(positionSum, impressions),
    positionSum,
    provisionalRows,
    finalizedRows,
  };
}

export function computeHiddenQueryGap(
  authoritative: { clicks: number; impressions: number },
  visibleQueries: { clicks: number; impressions: number }
): HiddenTermGap {
  const hiddenClicks = Math.max(0, authoritative.clicks - visibleQueries.clicks);
  const hiddenImpressions = Math.max(0, authoritative.impressions - visibleQueries.impressions);

  return {
    authoritativeClicks: authoritative.clicks,
    visibleQueryClicks: visibleQueries.clicks,
    hiddenClicks,
    hiddenClicksShare:
      authoritative.clicks > 0 ? hiddenClicks / authoritative.clicks : 0,
    authoritativeImpressions: authoritative.impressions,
    visibleQueryImpressions: visibleQueries.impressions,
    hiddenImpressions,
    hiddenImpressionsShare:
      authoritative.impressions > 0 ? hiddenImpressions / authoritative.impressions : 0,
  };
}

export function classifyBrandedQuery(query: string, brandedTerms: string[]): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized || brandedTerms.length === 0) return false;
  const normalizedNoSpace = normalized.replace(/\s+/g, "");
  return brandedTerms.some((term) => {
    const clean = term.trim().toLowerCase();
    if (!clean) return false;
    if (normalized.includes(clean)) return true;
    const cleanNoSpace = clean.replace(/\s+/g, "");
    return cleanNoSpace.length >= 4 && normalizedNoSpace.includes(cleanNoSpace);
  });
}

/**
 * First-match-wins keyword bucket classifier (PRD §4.3).
 * Buckets are sorted by ascending `priority` (lower number = higher priority).
 */
export function assignKeywordBucket(
  query: string,
  buckets: BucketRuleDef[]
): string | null {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return null;

  const sorted = [...buckets].sort((a, b) => a.priority - b.priority);
  for (const bucket of sorted) {
    const exclusions = bucket.exclusions ?? [];
    if (
      exclusions.some((ex) => ex.trim() && normalized.includes(ex.trim().toLowerCase()))
    ) {
      continue;
    }

    const patterns = bucket.patterns.filter((p) => p.trim().length > 0);
    if (patterns.length === 0) continue;

    const mode = bucket.matchMode ?? "ANY";
    const matched =
      mode === "ALL"
        ? patterns.every((p) => normalized.includes(p.trim().toLowerCase()))
        : patterns.some((p) => normalized.includes(p.trim().toLowerCase()));

    if (matched) return bucket.name;
  }

  return null;
}

const CONSERVATIVE_TOP3_CTR = 0.11; // Conservative fallback CTR for position 3

export function detectStrikingDistance(
  queries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    positionSum: number;
    isBranded: boolean;
    bucketName: string | null;
  }>,
  options: {
    minPosition?: number;
    maxPosition?: number;
    minImpressions?: number;
    siteTop3Ctr?: number | null;
    limit?: number;
  } = {}
): StrikingDistanceCandidate[] {
  const minPos = options.minPosition ?? 4;
  const maxPos = options.maxPosition ?? 20;
  const minImpressions = options.minImpressions ?? 250;
  const targetPos = 3;
  const useSiteCurve =
    typeof options.siteTop3Ctr === "number" && options.siteTop3Ctr > 0.02;
  const expectedTargetCtr = useSiteCurve
    ? (options.siteTop3Ctr as number)
    : CONSERVATIVE_TOP3_CTR;

  const candidates: StrikingDistanceCandidate[] = [];

  for (const q of queries) {
    if (q.impressions < minImpressions) continue;
    const pos = computeWeightedPosition(q.positionSum, q.impressions);
    if (pos < minPos || pos > maxPos) continue;

    const currentCtr = computeCtr(q.clicks, q.impressions);
    const projectedClicks = Math.round(q.impressions * expectedTargetCtr);
    const incremental = Math.max(0, projectedClicks - q.clicks);

    candidates.push({
      query: q.query,
      clicks: q.clicks,
      impressions: q.impressions,
      ctr: currentCtr,
      weightedPosition: pos,
      isBranded: q.isBranded,
      bucketName: q.bucketName,
      targetPosition: targetPos,
      expectedTargetCtr,
      estimatedIncrementalClicks: incremental,
      ctrCurveSource: useSiteCurve ? "SITE_CTR_CURVE" : "CONSERVATIVE_BENCHMARK",
    });
  }

  candidates.sort((a, b) => b.estimatedIncrementalClicks - a.estimatedIncrementalClicks);
  return options.limit ? candidates.slice(0, options.limit) : candidates;
}

export function detectContentDecay(
  pages: Array<{
    pageUrl: string;
    pageType: string;
    peakPeriodClicks: number;
    recentPeriodClicks: number;
    recentImpressions: number;
    recentPositionSum: number;
  }>,
  options: { minPeakClicks?: number; minDecayPercent?: number; limit?: number } = {}
): ContentDecayCandidate[] {
  const minPeakClicks = options.minPeakClicks ?? 50;
  const minDecayPercent = options.minDecayPercent ?? 15;

  const decaying: ContentDecayCandidate[] = [];
  for (const p of pages) {
    if (p.peakPeriodClicks < minPeakClicks) continue;
    const lostClicks = p.peakPeriodClicks - p.recentPeriodClicks;
    if (lostClicks <= 0) continue;
    const decayPercent = (lostClicks / p.peakPeriodClicks) * 100;
    if (decayPercent < minDecayPercent) continue;

    decaying.push({
      pageUrl: p.pageUrl,
      pageType: p.pageType,
      peakPeriodClicks: p.peakPeriodClicks,
      recentPeriodClicks: p.recentPeriodClicks,
      lostClicks,
      decayPercent,
      recentImpressions: p.recentImpressions,
      recentWeightedPosition: computeWeightedPosition(
        p.recentPositionSum,
        p.recentImpressions
      ),
    });
  }

  decaying.sort((a, b) => b.lostClicks - a.lostClicks);
  return options.limit ? decaying.slice(0, options.limit) : decaying;
}

/**
 * Release Gate 1 reconciliation check (PRD §8.3):
 * Verifies stored totals reconcile within tolerance (default 1.0%) against source totals.
 */
export function reconcileTotals(
  stored: { clicks: number; impressions: number },
  source: { clicks: number; impressions: number },
  tolerancePct = 1.0
): ReconciliationResult {
  const clicksVariancePct =
    source.clicks === 0
      ? stored.clicks === 0
        ? 0
        : 100
      : (Math.abs(stored.clicks - source.clicks) / source.clicks) * 100;

  const impressionsVariancePct =
    source.impressions === 0
      ? stored.impressions === 0
        ? 0
        : 100
      : (Math.abs(stored.impressions - source.impressions) / source.impressions) * 100;

  return {
    passed: clicksVariancePct <= tolerancePct && impressionsVariancePct <= tolerancePct,
    clicksVariancePct,
    impressionsVariancePct,
    tolerancePct,
    storedClicks: stored.clicks,
    sourceClicks: source.clicks,
    storedImpressions: stored.impressions,
    sourceImpressions: source.impressions,
  };
}
