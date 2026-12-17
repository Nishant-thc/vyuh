import Link from "next/link";
import type { ReactNode } from "react";

export type V4Source = "gsc" | "ga4" | "bing" | "cloudflare" | "ai" | "combined";

export const SOURCE_META: Record<
  V4Source,
  { label: string; dotClass: string; hex: string }
> = {
  gsc: { label: "Google Search", dotClass: "bg-[#3B6FD8]", hex: "#3B6FD8" },
  ga4: { label: "Google Analytics", dotClass: "bg-[#E07B2C]", hex: "#E07B2C" },
  bing: { label: "Bing", dotClass: "bg-[#128C84]", hex: "#128C84" },
  cloudflare: { label: "Cloudflare", dotClass: "bg-[#C98A12]", hex: "#C98A12" },
  ai: { label: "AI Assistants", dotClass: "bg-[#7357E8]", hex: "#7357E8" },
  combined: { label: "Cross-source", dotClass: "bg-[#141413]", hex: "#141413" },
};

export function SourceDot({ source, size = "sm" }: { source: V4Source; size?: "sm" | "md" }) {
  const dim = size === "md" ? "h-2.5 w-2.5" : "h-2 w-2";
  return (
    <span
      className={`inline-block rounded-full shrink-0 ${dim} ${SOURCE_META[source].dotClass}`}
      title={SOURCE_META[source].label}
    />
  );
}

/**
 * Small delta chip per Rule 0.4:
 * - Never shows a delta when comparison is hidden (`comparisonHidden`)
 * - `invertGood` flips color semantics (e.g. lower average position is positive)
 */
export function DeltaChip({
  deltaPct,
  comparisonHidden,
  baselinePct,
  invertGood = false,
}: {
  deltaPct: number | null | undefined;
  comparisonHidden?: boolean;
  baselinePct?: number;
  invertGood?: boolean;
}) {
  if (comparisonHidden) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full font-mono-label text-[11px] bg-[#F5F3EE] text-[#6B6A64] border border-[#E7E3DA]">
        {typeof baselinePct === "number"
          ? `Baseline ${baselinePct}% synced`
          : "Comparison hidden"}
      </span>
    );
  }
  if (deltaPct === null || deltaPct === undefined || Number.isNaN(deltaPct)) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full font-mono-label text-[11px] bg-[#F5F3EE] text-[#6B6A64]">
        —
      </span>
    );
  }

  const rounded = Math.round(deltaPct * 10) / 10;
  const isZero = Math.abs(rounded) < 0.05;
  const isPositiveMove = invertGood ? rounded < 0 : rounded > 0;
  const arrow = rounded > 0 ? "▲" : rounded < 0 ? "▼" : "·";

  if (isZero) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full font-mono-label text-[11px] bg-[#F5F3EE] text-[#5C5B55] tabular-nums">
        0%
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full font-mono-label text-[11px] font-medium tabular-nums ${
        isPositiveMove
          ? "bg-[#E4F3EA] text-[#17683F]"
          : "bg-[#FBE8E3] text-[#A3301B]"
      }`}
    >
      <span>{arrow}</span>
      <span>{Math.abs(rounded).toFixed(Math.abs(rounded) >= 10 ? 0 : 1)}%</span>
    </span>
  );
}

/**
 * Standard v4 White Card (`22px` radius, `1px solid #E7E3DA`, zero drop-shadow).
 * Clicking the card opens its dedicated detail view (`href`) per Rule 0.3.
 */
export function V4Card({
  title,
  source,
  href,
  rightSlot,
  footerText,
  className = "",
  children,
}: {
  title: string;
  source: V4Source;
  href?: string;
  rightSlot?: ReactNode;
  footerText?: string;
  className?: string;
  children: ReactNode;
}) {
  const inner = (
    <div
      className={`bg-white border border-[#E7E3DA] rounded-[22px] p-[18px] flex flex-col justify-between h-full transition-colors ${
        href ? "hover:border-[#CFC9BC] cursor-pointer group" : ""
      } ${className}`}
    >
      <div>
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <SourceDot source={source} />
            <h3 className="text-[14px] font-semibold text-[#141413] truncate group-hover:underline decoration-[#D97757]/60 underline-offset-4">
              {title}
            </h3>
          </div>
          {rightSlot && <div className="shrink-0">{rightSlot}</div>}
        </div>
        {children}
      </div>
      {footerText && (
        <div className="mt-3 pt-2.5 border-t border-[#F1EDE4] flex items-center justify-between text-[11px] font-mono-label text-[#6B6A64]">
          <span>{footerText}</span>
          {href && (
            <span className="text-[#5C5B55] group-hover:text-[#141413]">
              Open →
            </span>
          )}
        </div>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full">
        {inner}
      </Link>
    );
  }
  return inner;
}

/**
 * Dark Takeaways Card (Rule 0.2: max 3 one-liners starting with ↑, !, or ↓).
 */
export function V4TakeawaysCard({
  title = "Takeaways",
  items,
  footerText,
  href,
}: {
  title?: string;
  items: Array<{ type: "good" | "problem" | "decline"; text: string }>;
  footerText?: string;
  href?: string;
}) {
  const prefix = {
    good: { sym: "↑", cls: "text-[#2E9E66]" },
    problem: { sym: "!", cls: "text-[#E8A33A]" },
    decline: { sym: "↓", cls: "text-[#D97757]" },
  };

  const card = (
    <div
      className={`bg-[#141413] text-[#F5F3EE] rounded-[22px] p-[18px] flex flex-col justify-between h-full ${
        href ? "hover:bg-[#1E1E1C] cursor-pointer transition-colors" : ""
      }`}
    >
      <div>
        <div className="flex items-center justify-between mb-3.5">
          <span className="font-mono-label text-[11px] uppercase tracking-[0.08em] text-[#A8A69E]">
            {title}
          </span>
          <span className="h-1.5 w-1.5 rounded-full bg-[#D97757]" />
        </div>
        <ul className="space-y-3">
          {items.slice(0, 3).map((item, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-[13px] leading-[1.45]">
              <span className={`font-mono-label font-bold shrink-0 ${prefix[item.type].cls}`}>
                {prefix[item.type].sym}
              </span>
              <span className="text-[#F5F3EE]">{item.text}</span>
            </li>
          ))}
        </ul>
      </div>
      {footerText && (
        <div className="mt-4 pt-2.5 border-t border-[#2C2B28] font-mono-label text-[11px] text-[#A8A69E] flex items-center justify-between">
          <span>{footerText}</span>
          {href && <span>See all →</span>}
        </div>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full">
        {card}
      </Link>
    );
  }
  return card;
}

/**
 * Rule 0.5 & Section 1.6: Missing data is NEVER zero.
 * Renders a grey Connect card when a source is not connected,
 * or "No data for these dates" when connected with 0 rows.
 */
export function V4UnavailableCard({
  title,
  source,
  reason,
  connectHref = "/connect",
  isNotConnected = true,
}: {
  title: string;
  source: V4Source;
  reason?: string;
  connectHref?: string;
  isNotConnected?: boolean;
}) {
  return (
    <div className="bg-[#ECEAE3] border border-dashed border-[#CFC9BC] rounded-[22px] p-[18px] flex flex-col justify-between h-full min-h-[160px]">
      <div className="flex items-center gap-2">
        <SourceDot source={source} />
        <h3 className="text-[14px] font-semibold text-[#3D3C38]">{title}</h3>
      </div>
      <div className="my-4">
        <p className="text-[13px] text-[#5C5B55]">
          {reason ??
            (isNotConnected
              ? `${SOURCE_META[source].label} is not connected for this client.`
              : "No data for these dates.")}
        </p>
      </div>
      <div>
        <Link
          href={connectHref}
          className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-white border border-[#E7E3DA] text-[12px] font-medium text-[#141413] hover:bg-[#F5F3EE]"
        >
          {isNotConnected ? `Connect ${SOURCE_META[source].label}` : "Check data"}
        </Link>
      </div>
    </div>
  );
}

/**
 * KPI Tile (Section 1.3): label, big Doto number, delta chip, 28-day sparkline.
 */
export function V4KpiTile({
  label,
  value,
  deltaPct,
  comparisonHidden,
  baselinePct,
  invertGood,
  sparkline,
  source,
  href,
  subtitle,
}: {
  label: string;
  value: string;
  deltaPct?: number | null;
  comparisonHidden?: boolean;
  baselinePct?: number;
  invertGood?: boolean;
  sparkline?: number[];
  source: V4Source;
  href?: string;
  subtitle?: string;
}) {
  const max = sparkline && sparkline.length > 0 ? Math.max(...sparkline, 1) : 1;
  const min = sparkline && sparkline.length > 0 ? Math.min(...sparkline) : 0;
  const range = Math.max(max - min, 1);

  const pts =
    sparkline && sparkline.length > 1
      ? sparkline
          .map((v, i) => {
            const x = (i / (sparkline.length - 1)) * 100;
            const y = 26 - ((v - min) / range) * 22;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ")
      : null;

  const content = (
    <div
      className={`bg-white border border-[#E7E3DA] rounded-[22px] p-[16px] flex flex-col justify-between h-full transition-colors ${
        href ? "hover:border-[#CFC9BC] cursor-pointer" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-mono-label text-[11px] uppercase tracking-[0.06em] text-[#6B6A64] truncate">
          <SourceDot source={source} />
          {label}
        </span>
        <DeltaChip
          deltaPct={deltaPct}
          comparisonHidden={comparisonHidden}
          baselinePct={baselinePct}
          invertGood={invertGood}
        />
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <div>
          <div className="font-doto text-[30px] font-black leading-none text-[#141413]">
            {value}
          </div>
          {subtitle && (
            <div className="mt-1.5 text-[11px] text-[#5C5B55]">{subtitle}</div>
          )}
        </div>
        {pts && (
          <svg viewBox="0 0 100 28" className="w-20 h-7 shrink-0 overflow-visible">
            <polyline
              fill="none"
              stroke={SOURCE_META[source].hex}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={pts}
            />
          </svg>
        )}
      </div>
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block h-full">
        {content}
      </Link>
    );
  }
  return content;
}
