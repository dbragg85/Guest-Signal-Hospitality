import Link from "next/link";
import { reviewSourceCoverage } from "../../../scripts/lib/scorecard-evidence.mjs";
import { ElevateDeliverablesPanel } from "@/components/portal/ElevateDeliverablesPanel";
import {
  ElevateGapsPanel,
  ElevateUnlockPreviewPanel,
} from "@/components/portal/ElevateGapsPanel";
import { PortalPlanUpgradePanel } from "@/components/portal/PortalPlanUpgradePanel";
import { SnapshotDeliverablesPanel } from "@/components/portal/SnapshotDeliverablesPanel";
import type { PlanInquiryKey } from "@/content/site";
import { guestSignalHeadlineFromDisplayPillars } from "@/lib/guest-signal-display-score";
import {
  parseElevateDeliverables,
  parseElevateGaps,
  parseElevateUnlockPreview,
} from "@/lib/elevate/portal-elevate";
import { parseSnapshotDeliverables } from "@/lib/snapshot/portal-deliverables";
import {
  computePortalPillarScores,
  portalGuestSignalHeadline,
  type PortalPillarComputed,
} from "@/lib/portal-pillar-scores";
import {
  buildEvidenceSwotFromCategories,
  playbookForPillar,
  type EvidenceSwot,
} from "@/lib/scorecard-intelligence";

export type ScorecardRow = {
  id: string;
  period: string;
  score: number | null;
  headline: string | null;
  data: Record<string, unknown> | null;
};

export type RestaurantProfile = {
  name: string;
  slug: string;
  portal_intro: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  logo_url: string | null;
  google_rating: number | null;
  /** Google Places 0–4, or plain-text tier (e.g. `$`, `$$`) when the column is `text`. */
  price_level: string | number | null;
  price_level_label?: string | null;
  competitors: unknown;
  intake_inquiry_plan?: string | null;
};

function Trend({ value }: { value: number | null }) {
  if (value == null) {
    return <span className="text-sm text-slate-500">n/a</span>;
  }
  const up = value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 text-sm font-semibold ${
        up ? "text-emerald-700" : "text-rose-700"
      }`}
    >
      {up ? "↑" : "↓"} {up ? "+" : ""}
      {value}
    </span>
  );
}

function priceLevelLabel(n: number | null | undefined): string {
  if (n == null || Number.isNaN(Number(n))) return "—";
  const v = Math.max(0, Math.min(4, Math.round(Number(n))));
  const labels = ["N/A", "$", "$$", "$$$", "$$$$"];
  return labels[v] ?? "—";
}

/**
 * `raw` from DB: numeric 0–4, numeric string `"2"`, or display text (`$$`).
 * `labelOverride`: optional explicit string from JSON (`price_level_label`).
 */
function displayPriceTier(
  raw: string | number | null | undefined,
  labelOverride?: string | null,
): string {
  const o = typeof labelOverride === "string" ? labelOverride.trim() : "";
  if (o) return o;
  if (raw == null) return "—";
  if (typeof raw === "string") {
    const t = raw.trim();
    if (!t) return "—";
    const n = Number(t);
    if (Number.isFinite(n) && String(n) === t) return priceLevelLabel(n);
    return t;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) return priceLevelLabel(raw);
  return "—";
}

function normalizeWebsiteUrl(website: string | null | undefined): string | null {
  if (!website) return null;
  const value = website.trim();
  if (!value) return null;
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

function logoUrlFromWebsite(website: string | null | undefined): string | null {
  const normalized = normalizeWebsiteUrl(website);
  if (!normalized) return null;
  try {
    const host = new URL(normalized).hostname.toLowerCase();
    if (!host) return null;
    return `https://icons.duckduckgo.com/ip3/${host}.ico`;
  } catch {
    return null;
  }
}

type Competitor = {
  name: string;
  address?: string;
  cuisine_style?: string;
  google_rating?: number;
  google_review_count?: number;
  google_url?: string;
  yelp_rating?: number;
  yelp_review_count?: number;
  yelp_url?: string;
  price_level?: number | string;
  /** Optional; wins over `price_level` when set. */
  price_level_label?: string;
  distance_miles?: number;
};

function parseOptionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is string => typeof x === "string" && Boolean(x.trim()))
    .map((x) => x.trim());
}

function parsePriceLevelValue(raw: unknown): number | string | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const t = raw.trim();
    if (!t) return undefined;
    const n = Number(t);
    if (Number.isFinite(n) && String(n) === t) return n;
    return t;
  }
  return undefined;
}

function parseCompetitors(raw: unknown): Competitor[] {
  if (!Array.isArray(raw)) return [];
  const rows: Competitor[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name : "";
    if (!name.trim()) continue;
    rows.push({
      name,
      address: parseOptionalString(o.address),
      cuisine_style: parseOptionalString(o.cuisine_style),
      google_rating: parseOptionalNumber(o.google_rating),
      google_review_count: parseOptionalNumber(o.google_review_count),
      google_url: parseOptionalString(o.google_url),
      yelp_rating: parseOptionalNumber(o.yelp_rating),
      yelp_review_count: parseOptionalNumber(o.yelp_review_count),
      yelp_url: parseOptionalString(o.yelp_url),
      price_level: parsePriceLevelValue(o.price_level),
      price_level_label: parseOptionalString(o.price_level_label),
      distance_miles: parseOptionalNumber(o.distance_miles),
    });
  }
  return rows
    .sort((a, b) => {
      const da = a.distance_miles ?? 999;
      const db = b.distance_miles ?? 999;
      return da - db;
    })
    .slice(0, 5);
}

const PILLAR_DEF = [
  {
    key: "experience_quality",
    label: "Experience Quality",
    blurb:
      "Food + service blend (headline weight 45%)—how guests experience the visit end-to-end.",
  },
  {
    key: "service_hospitality",
    label: "Service & Hospitality",
    blurb:
      "Staff attentiveness, warmth, and recovery when issues occur during service.",
  },
  {
    key: "food_beverage",
    label: "Food & Beverage",
    blurb:
      "Food quality, beverage execution, and consistency of menu-driven expectations.",
  },
  {
    key: "operational_reliability",
    label: "Operational Reliability",
    blurb:
      "Speed + cleanliness (headline weight 30%)—wait times and standards under rush.",
  },
  {
    key: "emotional_connection",
    label: "Emotional Connection",
    blurb:
      "Atmosphere + return intent (headline weight 25%)—whether guests say they’d come back.",
  },
] as const;

const CATEGORY_WEEK_ACTIONS: Record<string, string> = {
  food: "Line-check the top-mentioned dishes; align portion/value language on the menu.",
  service: "Huddle on greet, check-back, and issue escalation during peak.",
  speed: "Map ticket times for the delay hour guests mention; adjust expo or cover.",
  cleanliness: "Audit FOH and restroom reset cadence between turns.",
  atmosphere: "Fix the noise/comfort issue called out most often this period.",
  consistency: "Standardize plating for items with split reviews.",
  momentum: "Reply to every review in 48h; publish one ops win guests can feel.",
  hospitality: "Coach one recovery phrase every manager can use on-shift.",
  return_intent: "Close every table with a specific invite-back.",
};

type MonthlyRow = {
  month: string;
  score: number;
  delta: number | null;
  /** Set when the row is built from a scorecard list (stable React key). */
  scorecardId?: string;
};
type SwotBlock = EvidenceSwot;

type CategoryScoreRow = { category: string; score: number; mentions: number | null };

/** Merge duplicate category keys (case-insensitive) from hydration / legacy payloads. */
function dedupeCategoryScoreRows(rows: CategoryScoreRow[]): CategoryScoreRow[] {
  const map = new Map<string, CategoryScoreRow>();
  for (const row of rows) {
    const k = row.category.trim().toLowerCase();
    const prev = map.get(k);
    if (!prev) {
      map.set(k, {
        category: row.category.trim(),
        score: row.score,
        mentions: row.mentions,
      });
      continue;
    }
    const mPrev = prev.mentions != null && prev.mentions > 0 ? prev.mentions : 0;
    const mNew = row.mentions != null && row.mentions > 0 ? row.mentions : 0;
    if (mPrev + mNew > 0) {
      const score = Math.round((prev.score * mPrev + row.score * mNew) / (mPrev + mNew));
      map.set(k, { category: prev.category, score, mentions: mPrev + mNew });
    } else {
      map.set(k, {
        category: prev.category,
        score: Math.round((prev.score + row.score) / 2),
        mentions: prev.mentions ?? row.mentions ?? null,
      });
    }
  }
  return Array.from(map.values());
}

type Props = {
  restaurant: RestaurantProfile;
  scorecards: ScorecardRow[];
  activeScorecardId?: string | null;
  onSelectScorecardId?: (id: string) => void;
};

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/** Chronological order for period labels (oldest first) for delta chains. */
function periodSortOrderAscending(period: string): number {
  const trimmed = period.trim().replace(/\s+snapshot$/i, "");
  const yyyyMm = /^(\d{4})[-/](\d{1,2})$/.exec(trimmed);
  if (yyyyMm) {
    const year = Number(yyyyMm[1]);
    const monthNum = Number(yyyyMm[2]);
    if (monthNum >= 1 && monthNum <= 12) return year * 100 + monthNum;
  }
  const quarter = /^q([1-4])[\s-]*(\d{4})$/i.exec(trimmed);
  if (quarter) {
    const q = Number(quarter[1]);
    const year = Number(quarter[2]);
    return year * 100 + q * 3;
  }
  const month = /^([a-z]+)[,\s-]+(\d{4})$/i.exec(trimmed);
  if (month) {
    const monthKey = month[1].toLowerCase();
    const monthNum = MONTH_INDEX[monthKey];
    const year = Number(month[2]);
    if (monthNum) return year * 100 + monthNum;
  }
  return 999999;
}

/** When scorecard JSON has no `monthly` array, build tiles from all loaded scorecards. */
function monthlyBreakdownFromScorecards(cards: ScorecardRow[]): MonthlyRow[] {
  const sorted = [...cards].sort((a, b) => {
    const ao = periodSortOrderAscending(a.period);
    const bo = periodSortOrderAscending(b.period);
    if (ao !== bo) return ao - bo;
    return a.period.localeCompare(b.period);
  });
  const out: MonthlyRow[] = [];
  let prevScore: number | null = null;
  for (const c of sorted) {
    const d =
      c.data && typeof c.data === "object" ? (c.data as Record<string, unknown>) : null;
    const score = portalGuestSignalHeadline(d, c.score);
    if (score == null) continue;
    out.push({
      month: c.period,
      score,
      delta: prevScore == null ? null : score - prevScore,
      scorecardId: c.id,
    });
    prevScore = score;
  }
  return out;
}

export function RestaurantSnapshotTemplate({
  restaurant,
  scorecards,
  activeScorecardId,
  onSelectScorecardId,
}: Props) {
  const selected =
    (activeScorecardId
      ? scorecards.find((row) => row.id === activeScorecardId)
      : null) ??
    scorecards[0] ??
    null;
  const data = selected?.data ?? null;

  function parseNumeric(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string") {
      const n = Number(value);
      if (Number.isFinite(n)) return n;
    }
    return null;
  }

  function parseCategoryScoreRows(raw: unknown): CategoryScoreRow[] {
    const rows: CategoryScoreRow[] = [];
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const record = item as Record<string, unknown>;
        const labelRaw =
          record.category ?? record.name ?? record.label ?? record.key;
        const scoreRaw = record.score ?? record.value;
        if (typeof labelRaw !== "string" || !labelRaw.trim()) continue;
        const score = parseNumeric(scoreRaw);
        if (score == null) continue;
        const mentions = parseNumeric(
          record.mentions ?? record.mention_count ?? record.count ?? record.review_count,
        );
        rows.push({ category: labelRaw, score, mentions });
      }
      return rows;
    }

    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        const score = parseNumeric(v);
        if (score == null) continue;
        rows.push({ category: k, score, mentions: null });
      }
      return rows;
    }

    return rows;
  }

  function parseMonthlyRows(raw: unknown): MonthlyRow[] | null {
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const rows: MonthlyRow[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const monthRaw = row.month ?? row.month_label ?? row.label;
      if (typeof monthRaw !== "string" || !monthRaw.trim()) continue;
      const score =
        parseNumeric(row.score ?? row.guest_signal_score ?? row.value) ?? null;
      if (score == null) continue;
      const delta = parseNumeric(row.delta ?? row.delta_prior);
      rows.push({ month: monthRaw, score, delta });
    }
    return rows.length ? rows : null;
  }

  const gradeCategorySource: Record<string, unknown> = {
    food: data?.food_grade,
    service: data?.service_grade,
    speed: data?.speed_grade,
    consistency: data?.consistency_grade,
    momentum: data?.momentum_grade,
    atmosphere: data?.atmosphere_grade,
    cleanliness: data?.cleanliness_grade,
  };

  const categorySources = [
    data?.category_scores,
    data?.categories,
    data?.score_breakdown,
    data?.breakdown,
    gradeCategorySource,
  ];
  const categoryBreakdownRaw =
    categorySources
      .map((source) => parseCategoryScoreRows(source))
      .find((rows) => rows.length > 0) ?? [];
  const categoryBreakdown = dedupeCategoryScoreRows(categoryBreakdownRaw);

  const breakdownPayload =
    data?.total_score_breakdown && typeof data.total_score_breakdown === "object"
      ? (data.total_score_breakdown as Record<string, unknown>)
      : null;
  const categoryAverageDerived =
    categoryBreakdown.length > 0
      ? Number(
          (
            categoryBreakdown.reduce((sum, row) => sum + row.score, 0) /
            categoryBreakdown.length
          ).toFixed(1),
        )
      : null;
  const totalScoreForBreakdown =
    parseNumeric(breakdownPayload?.scorecard_total_score) ?? selected?.score ?? null;
  const categoryAverageForBreakdown =
    parseNumeric(breakdownPayload?.category_average) ?? categoryAverageDerived;
  const categoryCountForBreakdown =
    parseNumeric(breakdownPayload?.category_count) ?? categoryBreakdown.length;
  const varianceForBreakdown =
    parseNumeric(breakdownPayload?.variance) ??
    (totalScoreForBreakdown != null && categoryAverageForBreakdown != null
      ? Number((totalScoreForBreakdown - categoryAverageForBreakdown).toFixed(1))
      : null);

  const reviewScoringModel = parseOptionalString(data?.review_scoring_model) ?? "";
  const isRubricV1 = reviewScoringModel === "guest_signal_rubric_v1";
  const rubricStarOnlyCount = parseNumeric(breakdownPayload?.star_only_review_count) ?? 0;
  const hideTotalScoreDerivation = false;
  const showCategoryMentionsColumn = categoryBreakdown.some(
    (r) => r.mentions != null && Number.isFinite(r.mentions) && r.mentions > 0,
  );
  const uniformCategoryScores =
    categoryBreakdown.length > 1 &&
    new Set(categoryBreakdown.map((r) => r.score)).size === 1;

  const inquiryPlanKey =
    parseOptionalString(data?.intake_inquiry_plan) ??
    parseOptionalString(restaurant.intake_inquiry_plan) ??
    "free_snapshot";
  const isFreeSnapshotPlan = inquiryPlanKey === "free_snapshot";
  const isElevatePlan = inquiryPlanKey === "signal_elevate";
  const snapshotDeliverables = parseSnapshotDeliverables(data);
  const elevateDeliverables = parseElevateDeliverables(data);
  const elevateGaps = parseElevateGaps(data);
  const elevateUnlockPreview = parseElevateUnlockPreview(data);
  const recommendedPlanKey =
    (snapshotDeliverables?.recommended_plan?.key as PlanInquiryKey | undefined) ?? null;

  function normalizePeriodLabel(input: string): string {
    return input
      .trim()
      .replace(/\s+snapshot$/i, "")
      .toLowerCase()
      .replace(/\s+/g, " ");
  }

  function canonicalPeriodLabel(input: string): string | null {
    const trimmed = input.trim().replace(/\s+snapshot$/i, "");

    const yyyyMm = /^(\d{4})[-/](\d{1,2})$/.exec(trimmed);
    if (yyyyMm) {
      const year = Number(yyyyMm[1]);
      const month = Number(yyyyMm[2]);
      if (month >= 1 && month <= 12) return `m:${year}:${month}`;
    }

    const quarter = /^q([1-4])[\s-]*(\d{4})$/i.exec(trimmed);
    if (quarter) {
      const q = Number(quarter[1]);
      const year = Number(quarter[2]);
      return `q:${year}:${q}`;
    }

    const month = /^([a-z]+)[,\s-]+(\d{4})$/i.exec(trimmed);
    if (month) {
      const monthKey = month[1].toLowerCase();
      const monthNum = MONTH_INDEX[monthKey];
      const year = Number(month[2]);
      if (monthNum) return `m:${year}:${monthNum}`;
    }

    return null;
  }

  const categoryScoreMap = new Map<string, { score: number; mentions: number | null }>(
    categoryBreakdown.map((row) => [
      row.category.trim().toLowerCase(),
      { score: row.score, mentions: row.mentions },
    ]),
  );

  const pillarComputedByKey = Object.fromEntries(
    computePortalPillarScores(data).map((pc) => [pc.key, pc]),
  ) as Record<(typeof PILLAR_DEF)[number]["key"], PortalPillarComputed>;

  const pillars = PILLAR_DEF.map((p) => {
    const pc = pillarComputedByKey[p.key];
    const score = pc.score;
    const blurbKey = `${p.key}_blurb`;
    const customBlurb = data?.[blurbKey];
    const playbook = playbookForPillar(p.key, score);
    const blurb =
      score == null
        ? "Insufficient mention volume in this period to score this pillar yet."
        : typeof customBlurb === "string" && customBlurb.trim()
        ? customBlurb
        : p.blurb;
    return { ...p, score, blurb, playbook };
  });

  const monthlyFromPayload = parseMonthlyRows(data?.monthly ?? data?.monthly_trends);
  const monthlyFromScorecards = monthlyBreakdownFromScorecards(scorecards);
  const monthly = monthlyFromPayload?.length
    ? monthlyFromPayload
    : monthlyFromScorecards.length > 0
      ? monthlyFromScorecards
      : null;
  const monthlySourceIsPayload = Boolean(monthlyFromPayload?.length);
  const totalReviews =
    parseNumeric(data?.total_reviews_analyzed) ??
    parseNumeric(data?.total_reviews) ??
    parseNumeric(data?.review_count);
  const googleReviews =
    parseNumeric(data?.google_reviews_analyzed) ??
    parseNumeric(data?.google_review_count) ??
    parseNumeric(data?.google_reviews);
  const yelpReviews =
    parseNumeric(data?.yelp_reviews_analyzed) ??
    parseNumeric(data?.yelp_review_count) ??
    parseNumeric(data?.yelp_reviews);
  const confidenceRaw = data?.confidence_level;
  const confidenceLevel =
    typeof confidenceRaw === "string"
      ? (() => {
          const t = confidenceRaw.trim().toLowerCase();
          return t === "low" || t === "medium" || t === "high" ? t : null;
        })()
      : null;
  const reviewSourceNote = parseOptionalString(data?.review_source_note) ?? null;
  const sourceCoverage = reviewSourceCoverage({
    note: reviewSourceNote,
    googleCount: googleReviews,
    yelpCount: yelpReviews,
  });
  const sampleOnly = sourceCoverage.some((row) => row.status === "demo");
  const limitedSnapshot = isFreeSnapshotPlan && (
    sampleOnly || confidenceLevel === "low" || (totalReviews != null && totalReviews < 20)
  );
  const legacyLimitedSnapshot = limitedSnapshot && (snapshotDeliverables?.version ?? 0) < 3;
  const visibleDeliverables = legacyLimitedSnapshot && snapshotDeliverables
    ? {
        ...snapshotDeliverables,
        items: snapshotDeliverables.items?.filter((item) => [
          "gbp_visibility", "plan_fit",
        ].includes(item.key)),
      }
    : snapshotDeliverables;
  const scorecardCompetitors = parseCompetitors(data?.competitors);
  const restaurantCompetitors = parseCompetitors(restaurant.competitors);
  const competitors =
    scorecardCompetitors.length > 0 ? scorecardCompetitors : restaurantCompetitors;

  const storedSwot =
    data?.swot && typeof data.swot === "object" ? (data.swot as SwotBlock) : null;
  const derivedSwot = buildEvidenceSwotFromCategories(
    categoryBreakdown,
    pillars.map((p) => ({ key: p.key, label: p.label, score: p.score })),
    competitors,
  );
  const swot: SwotBlock | null = legacyLimitedSnapshot ? null :
    storedSwot &&
    (storedSwot.strengths?.length ||
      storedSwot.weaknesses?.length ||
      storedSwot.opportunities?.length ||
      storedSwot.threats?.length)
      ? {
          ...derivedSwot,
          ...storedSwot,
          executive_summary:
            storedSwot.executive_summary || derivedSwot.executive_summary,
          differentiator: storedSwot.differentiator || derivedSwot.differentiator,
        }
      : categoryBreakdown.length
        ? derivedSwot
        : storedSwot;
  const competitorsFromScorecard = scorecardCompetitors.length > 0;
  /** Full peer table is a Growth+ feature; free snapshot promises positioning notes in deliverables only. */
  const showComparablePeersSection =
    competitors.length > 0 || !isFreeSnapshotPlan;
  const websiteHref = normalizeWebsiteUrl(restaurant.website);
  const profileLogoUrl = restaurant.logo_url ?? logoUrlFromWebsite(restaurant.website);

  const weekMoves = (isFreeSnapshotPlan ? [] : categoryBreakdown)
    .slice()
    .map((row) => {
      const mentions = row.mentions != null && row.mentions > 0 ? row.mentions : 1;
      const impact = Math.round((100 - row.score) * mentions);
      return { ...row, impact };
    })
    .sort((a, b) => b.impact - a.impact || a.score - b.score)
    .slice(0, 3)
    .map((row, idx) => {
      const key = row.category.trim().toLowerCase();
      const action =
        CATEGORY_WEEK_ACTIONS[key] ||
        "Assign an owner and review this theme in the next pre-shift.";
      const label = row.category.replace(/_/g, " ");
      return {
        key: `${key}-${idx}`,
        title: `${idx + 1}. ${label.charAt(0).toUpperCase()}${label.slice(1)}`,
        detail: `Score ${row.score}${
          row.mentions != null && row.mentions > 0 ? ` · ${Math.round(row.mentions)} mentions` : ""
        } · impact ${row.impact} — ${action}`,
      };
    });

  const peerRatings = competitors
    .map((c) => c.google_rating)
    .filter((n): n is number => n != null && Number.isFinite(n));
  const peerAvgRating =
    peerRatings.length > 0
      ? peerRatings.reduce((a, b) => a + b, 0) / peerRatings.length
      : null;
  const ourGoogleRating =
    restaurant.google_rating != null && Number.isFinite(restaurant.google_rating)
      ? restaurant.google_rating
      : null;
  const peersRatedHigher =
    ourGoogleRating != null
      ? peerRatings.filter((r) => r > ourGoogleRating + 0.05).length
      : null;
  const ratingDelta =
    ourGoogleRating != null && peerAvgRating != null
      ? Number((ourGoogleRating - peerAvgRating).toFixed(2))
      : null;

  const headlineFromPillars = guestSignalHeadlineFromDisplayPillars(pillars);
  const storedHeadlineScore =
    selected?.score != null && Number.isFinite(selected.score) ? selected.score : null;
  const headlineScore = sampleOnly ? null : storedHeadlineScore ?? headlineFromPillars;
  const headlineText =
    selected?.headline ??
    (headlineScore != null
      ? "Guest Signal snapshot"
      : "Reporting will appear here when the first scorecard is published.");

  const intakePlanLabel = parseOptionalString(data?.intake_plan_label) ?? null;
  const scoringPeriodNote = parseOptionalString(data?.scoring_period_note) ?? null;
  const intakePlanCallouts = parseStringArray(data?.intake_plan_callouts);
  const intakeAutomation = data?.intake_automation === true;
  const showIntakeContext =
    intakeAutomation &&
    Boolean(
      intakePlanLabel ||
        scoringPeriodNote ||
        intakePlanCallouts.length > 0 ||
        reviewSourceNote,
    );

  return (
    <div className="mt-10 space-y-12">
      <section
        className="rounded-3xl border-2 border-stone-200 bg-white p-6 shadow-lg sm:p-8"
        aria-labelledby="biz-heading"
      >
        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <div className="shrink-0">
              {profileLogoUrl ? (
                <div className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-2xl border border-stone-200 bg-stone-50 sm:h-32 sm:w-32">
                  {/* eslint-disable-next-line @next/next/no-img-element -- remote operator logos; avoid domain allowlist */}
                  <img
                    src={profileLogoUrl}
                    alt={`${restaurant.name} logo`}
                    className="max-h-full max-w-full object-contain p-2"
                  />
                </div>
              ) : (
                <div className="flex h-28 w-28 items-center justify-center rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50 text-center text-xs font-medium text-slate-500 sm:h-32 sm:w-32">
                  Logo
                  <br />
                  not set
                </div>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-800/90">
                Guest Signal snapshot
              </p>
              <h2
                id="biz-heading"
                className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl"
              >
                {restaurant.name}
              </h2>
              <dl className="mt-4 space-y-2 text-sm text-slate-700">
                {restaurant.address ? (
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 font-semibold text-slate-600">
                      Address
                    </dt>
                    <dd className="whitespace-pre-wrap">{restaurant.address}</dd>
                  </div>
                ) : (
                  <p className="text-slate-500">Address not set yet.</p>
                )}
                {restaurant.phone ? (
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 font-semibold text-slate-600">
                      Phone
                    </dt>
                    <dd>
                      <a
                        href={`tel:${restaurant.phone.replace(/\s/g, "")}`}
                        className="font-medium text-amber-900 underline-offset-4 hover:underline"
                      >
                        {restaurant.phone}
                      </a>
                    </dd>
                  </div>
                ) : null}
                {restaurant.website ? (
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 font-semibold text-slate-600">
                      Web
                    </dt>
                    <dd>
                      <a
                        href={websiteHref ?? restaurant.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-amber-900 underline-offset-4 hover:underline"
                      >
                        {restaurant.website.replace(/^https?:\/\//, "")}
                      </a>
                    </dd>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-4 pt-1 text-xs text-slate-600">
                  <span>
                    Google rating:{" "}
                    <strong className="text-slate-800">
                      {restaurant.google_rating != null
                        ? Number(restaurant.google_rating).toFixed(1)
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    Price tier:{" "}
                    <strong className="text-slate-800">
                      {displayPriceTier(restaurant.price_level, restaurant.price_level_label)}
                    </strong>
                  </span>
                </div>
              </dl>
              {restaurant.portal_intro ? (
                <p className="mt-4 max-w-2xl whitespace-pre-wrap text-sm leading-relaxed text-slate-600">
                  {restaurant.portal_intro}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="quarterly-heading">
        <div className="rounded-3xl border-2 border-stone-200 bg-white p-6 shadow-lg sm:p-10">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2
                id="quarterly-heading"
                className="text-xl font-semibold text-slate-900"
              >
                {selected?.period ? `${selected.period} snapshot` : "Latest snapshot"}
              </h2>
              {showIntakeContext ? (
                <div className="mt-4 max-w-2xl rounded-2xl border border-amber-200/90 bg-amber-50/80 p-4 text-sm text-amber-950">
                  <p className="text-xs font-semibold uppercase tracking-wide text-amber-900/80">
                    Intake preview
                  </p>
                  {intakePlanLabel ? (
                    <p className="mt-1 font-semibold text-slate-900">
                      Plan selected: {intakePlanLabel}
                    </p>
                  ) : null}
                  {scoringPeriodNote ? (
                    <p className="mt-2 leading-relaxed text-slate-800">{scoringPeriodNote}</p>
                  ) : null}
                  {intakePlanCallouts.length > 0 ? (
                    <ul className="mt-3 list-disc space-y-1.5 pl-5 text-slate-800">
                      {intakePlanCallouts.map((line, idx) => (
                        <li key={`${idx}-${line.slice(0, 48)}`}>{line}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600">
                {headlineText}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start lg:items-end">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {limitedSnapshot ? "Directional Guest Signal Score" : "Guest Signal Score"}
              </p>
              <p className="text-6xl font-bold tracking-tight text-slate-900 sm:text-7xl">
                {headlineScore ?? "—"}
              </p>
              <p className="mt-2 max-w-sm text-sm text-slate-600">
                {sampleOnly ? "Live coverage was not verified; no customer score is shown." : limitedSnapshot
                  ? "Early evidence only. This score is not a market benchmark or a verdict on operations."
                  : headlineScore != null
                  ? storedHeadlineScore != null
                    ? "Published total — weighted pillars (45% Experience / 30% Ops / 25% Emotional), not a vanity star average."
                    : "Estimated from pillar tiles (45/30/25) because no published total was stored."
                  : "Add a scorecard row in Supabase to populate this view"}
              </p>
            </div>
          </div>
          {limitedSnapshot ? (
            <div className="mt-6 rounded-2xl border border-amber-200/80 bg-amber-50/60 p-5">
              <p className="font-semibold text-slate-900">{sampleOnly ? "Sample data only" : "Limited sample: watch, don’t act yet"}</p>
              <p className="mt-1 text-sm text-slate-700">
                {sampleOnly ? "This preview is not a live restaurant assessment." : "Look for recurring feedback and check it against what happens on the floor before changing operations."}
              </p>
            </div>
          ) : null}
          {swot?.executive_summary ? (
            <div className="mt-8 rounded-2xl border border-amber-200/80 bg-amber-50/60 p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-900/80">
                Owner executive brief
              </p>
              <p className="mt-2 text-sm leading-relaxed text-slate-800">
                {swot.executive_summary}
              </p>
              {swot.differentiator ? (
                <p className="mt-3 text-xs leading-relaxed text-slate-600">
                  {swot.differentiator}
                </p>
              ) : null}
            </div>
          ) : null}
          {weekMoves.length > 0 ? (
            <div className="mt-6 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                This week&apos;s 3 moves
              </p>
              <p className="mt-1 text-sm text-slate-600">
                Ranked by friction impact (how soft the score is × how often guests mention it).
              </p>
              <ol className="mt-4 space-y-3">
                {weekMoves.map((move) => (
                  <li key={move.key} className="text-sm leading-relaxed text-slate-700">
                    <span className="font-semibold text-slate-900">{move.title}</span>
                    <span className="mt-0.5 block text-slate-600">{move.detail}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          {!sampleOnly ? <div className="mt-10 grid gap-4 border-t border-stone-200 pt-8 sm:grid-cols-2 lg:grid-cols-5">
            {pillars.map((row) => (
              <div
                key={row.key}
                className="rounded-2xl border border-stone-200 bg-gradient-to-br from-stone-50 to-white p-4"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {row.label}
                </p>
                <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-amber-800/70">
                  {row.playbook.weightLabel}
                </p>
                <p className="mt-2 text-3xl font-bold text-slate-900">
                  {row.score ?? "—"}
                </p>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  {row.blurb}
                </p>
                {!limitedSnapshot ? <><p className="mt-3 text-xs font-semibold text-slate-800">
                  30-day move
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  {row.score == null
                    ? "Need more themed mentions this period to coach a specific move."
                    : row.playbook.move}
                </p></> : null}
              </div>
            ))}
          </div> : null}
          {totalReviews != null ||
          googleReviews != null ||
          yelpReviews != null ||
          confidenceLevel != null ? (
            <div className="mt-6 rounded-2xl border border-stone-200 bg-stone-50/70 p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">Review source coverage</p>
              <div className="mt-2 flex flex-wrap gap-4">
                {!sampleOnly && totalReviews != null ? (
                  <span>
                    Total analyzed: <strong>{Math.round(totalReviews)}</strong>
                  </span>
                ) : null}
                {selected?.period ? <span>Window: <strong>{selected.period}</strong></span> : null}
                {!sampleOnly && confidenceLevel != null ? (
                  <span>
                    Sample confidence:{" "}
                    <strong className="capitalize">{confidenceLevel}</strong>
                  </span>
                ) : null}
              </div>
              <ul className="mt-2 space-y-1 text-xs text-slate-600">
                {sourceCoverage.map((row) => (
                  <li key={row.source}><strong>{row.label}</strong>{row.count == null ? "" : `: ${row.count} analyzed`} · {row.detail}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </section>

      {isFreeSnapshotPlan ? (
        <PortalPlanUpgradePanel
          recommendedPlanKey={recommendedPlanKey}
          restaurantSlug={restaurant.slug}
          restaurantName={restaurant.name}
        />
      ) : null}

      {visibleDeliverables ? (
        <SnapshotDeliverablesPanel
          deliverables={visibleDeliverables}
          showPlanCta={!isFreeSnapshotPlan}
        />
      ) : isFreeSnapshotPlan ? (
        <section className="mt-10 rounded-2xl border border-amber-200/80 bg-amber-50/50 p-6 text-sm text-slate-700">
          <p className="font-semibold text-slate-900">Snapshot deliverables</p>
          <p className="mt-2">
            This scorecard predates the expanded deliverables package. Re-run lead intake processing to
            refresh GBP, website, SEO, priorities, and plan-fit notes in the portal.
          </p>
        </section>
      ) : null}

      {elevateDeliverables ? (
        <ElevateDeliverablesPanel deliverables={elevateDeliverables} />
      ) : null}

      {isFreeSnapshotPlan && elevateUnlockPreview ? (
        <ElevateUnlockPreviewPanel preview={elevateUnlockPreview} />
      ) : null}

      {elevateGaps.length > 0 ? (
        <ElevateGapsPanel
          gaps={elevateGaps}
          restaurantSlug={restaurant.slug}
          isElevatePlan={isElevatePlan}
        />
      ) : null}

      {categoryBreakdown.length > 0 ? (
        <section aria-labelledby="category-breakdown-heading">
          <h2
            id="category-breakdown-heading"
            className="text-2xl font-semibold tracking-tight text-slate-900"
          >
            Category score breakdown
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Sorted by friction impact (softness × mention frequency).{" "}
            {isRubricV1
              ? "Scores use the same rubric as the Guest Signal headline: mention-based star bands (5★ → 95, 4★ → 85, …), then an 80% / 20% blend with textless reviews when any exist."
              : "Each score maps star level to a band (5★ → 95, 4★ → 85, …) for reviews that mention that category."}
          </p>
          {isRubricV1 && rubricStarOnlyCount > 0 ? (
            <p className="mt-2 max-w-2xl text-xs text-slate-600">
              This period includes {Math.round(rubricStarOnlyCount)} rating-only review
              {rubricStarOnlyCount === 1 ? "" : "s"} (no text); those pull category and pillar scores
              toward the textless star band using the 20% leg above.
            </p>
          ) : null}
          {uniformCategoryScores && !isRubricV1 ? (
            <p className="mt-2 max-w-2xl text-xs text-slate-600">
              Every category shows the same band when all scored mentions share the same star rating
              in-window. That reflects the rubric, not a display bug.
            </p>
          ) : null}
          {isFreeSnapshotPlan ? (
            <p className="mt-3 max-w-2xl rounded-xl border border-stone-200 bg-stone-50/80 px-3 py-2 text-xs text-slate-700">
              <strong className="text-slate-900">Free snapshot:</strong> you see the full pillar and
              category methodology so the headline score is explainable. Paid tiers add recurring
              runs, competitor tracking, alerts, and deeper operational workflows—upgrade for cadence
              and coverage, not because the core math is withheld here.
            </p>
          ) : (
            <p className="mt-3 max-w-2xl text-xs text-slate-600">
              Plan tier: <strong className="text-slate-800">{inquiryPlanKey.replace(/_/g, " ")}</strong>
              — see your agreement or account manager for what is included beyond this snapshot view.
            </p>
          )}
          <div className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/80">
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Category
                  </th>
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Score
                  </th>
                  {showCategoryMentionsColumn ? (
                    <th className="px-4 py-3 font-semibold text-slate-900">Mentions</th>
                  ) : null}
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Impact
                  </th>
                </tr>
              </thead>
              <tbody>
                {categoryBreakdown
                  .slice()
                  .map((row) => {
                    const mentions =
                      row.mentions != null && row.mentions > 0 ? row.mentions : 1;
                    return {
                      ...row,
                      impact: Math.round((100 - row.score) * mentions),
                    };
                  })
                  .sort((a, b) => b.impact - a.impact || a.score - b.score)
                  .map((row, idx) => (
                    <tr
                      key={`${row.category}:${idx}`}
                      className="border-b border-stone-100"
                    >
                      <td className="px-4 py-3 font-medium capitalize text-slate-800">
                        {row.category.replace(/_/g, " ")}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{row.score}</td>
                      {showCategoryMentionsColumn ? (
                        <td className="px-4 py-3 text-slate-700">
                          {row.mentions != null && row.mentions > 0 ? Math.round(row.mentions) : "—"}
                        </td>
                      ) : null}
                      <td className="px-4 py-3 font-medium text-slate-800">
                        {row.impact}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {(totalScoreForBreakdown != null || categoryAverageForBreakdown != null) &&
      !hideTotalScoreDerivation ? (
        <section aria-labelledby="total-derivation-heading">
          <h2
            id="total-derivation-heading"
            className="text-2xl font-semibold tracking-tight text-slate-900"
          >
            Total score derivation
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            {isRubricV1
              ? "Guest Signal headline uses pillar weights (45% Experience, 30% Operational, 25% Emotional). Category average is the simple mean of category rows above — both use the same 80/20 blend when textless reviews exist."
              : "Published total score comes from the scorecard row, with category scores hydrated from snapshot category metrics."}
          </p>
          <div className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
            <table className="min-w-full text-left text-sm">
              <tbody>
                <tr className="border-b border-stone-100">
                  <th className="w-56 px-4 py-3 font-semibold text-slate-900">
                    Published total score
                  </th>
                  <td className="px-4 py-3 text-slate-700">
                    {totalScoreForBreakdown ?? "—"}
                  </td>
                </tr>
                <tr className="border-b border-stone-100">
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Category average
                  </th>
                  <td className="px-4 py-3 text-slate-700">
                    {categoryAverageForBreakdown ?? "—"}
                    {categoryCountForBreakdown
                      ? ` (${Math.round(categoryCountForBreakdown)} categories)`
                      : ""}
                  </td>
                </tr>
                <tr>
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Variance (total - average)
                  </th>
                  <td className="px-4 py-3 text-slate-700">
                    {varianceForBreakdown == null ? "—" : varianceForBreakdown}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {monthly && monthly.length > 0 ? (
        <section aria-labelledby="monthly-heading">
          <h2
            id="monthly-heading"
            className="text-2xl font-semibold tracking-tight text-slate-900"
          >
            Monthly score breakdown
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            {monthlySourceIsPayload
              ? "Directional view when month-level rows are included in the scorecard JSON."
              : "Each tile is a published scorecard period for this restaurant. Change vs prior uses the same headline logic as the hero score, in chronological order."}
          </p>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {monthly.map((m) => (
              <button
                key={m.scorecardId ?? m.month}
                type="button"
                onClick={() => {
                  if (!onSelectScorecardId) return;
                  if (m.scorecardId) {
                    onSelectScorecardId(m.scorecardId);
                    return;
                  }
                  const monthCanonical = canonicalPeriodLabel(m.month);
                  const target = scorecards.find(
                    (row) => {
                      const rowCanonical = canonicalPeriodLabel(row.period);
                      if (monthCanonical && rowCanonical) {
                        return rowCanonical === monthCanonical;
                      }
                      return (
                        normalizePeriodLabel(row.period) ===
                        normalizePeriodLabel(m.month)
                      );
                    },
                  );
                  if (target) onSelectScorecardId(target.id);
                }}
                className="rounded-2xl border border-stone-200 bg-white p-6 text-left shadow-sm transition hover:border-amber-300 hover:shadow md:cursor-pointer"
              >
                <p className="text-sm font-medium text-slate-500">{m.month}</p>
                <p className="mt-3 text-4xl font-bold text-slate-900">
                  {m.score}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-slate-600">
                  <span>vs. prior period</span>
                  <Trend value={m.delta} />
                </div>
                {(m.scorecardId ||
                  scorecards.some((row) => {
                    const monthCanonical = canonicalPeriodLabel(m.month);
                    const rowCanonical = canonicalPeriodLabel(row.period);
                    if (monthCanonical && rowCanonical) {
                      return rowCanonical === monthCanonical;
                    }
                    return (
                      normalizePeriodLabel(row.period) ===
                      normalizePeriodLabel(m.month)
                    );
                  })) ? (
                  <p className="mt-3 text-xs font-semibold text-amber-800">
                    Click to open this period&apos;s scorecard
                  </p>
                ) : null}
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section
          aria-labelledby="monthly-empty-heading"
          className="rounded-2xl border border-dashed border-stone-300 bg-stone-50/50 px-6 py-8"
        >
          <h2
            id="monthly-empty-heading"
            className="text-lg font-semibold text-slate-900"
          >
            Monthly score breakdown
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            {scorecards.length === 0
              ? "Publish at least one scorecard to see period tiles here, or add a "
              : "No periods with a numeric score yet. You can also add a "}
            <code className="rounded bg-stone-200 px-1 text-xs">monthly</code> array
            to scorecard JSON for curated month rows (same layout as the sales demo).
          </p>
        </section>
      )}

      {swot &&
      (swot.strengths?.length ||
        swot.weaknesses?.length ||
        swot.opportunities?.length ||
        swot.threats?.length) ? (
        <section aria-labelledby="swot-heading">
          <h2
            id="swot-heading"
            className="text-2xl font-semibold tracking-tight text-slate-900"
          >
            SWOT analysis
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Evidence-backed strengths, risks, and floor moves from guest language —
            built for operators, not vanity dashboards.
          </p>
          {swot.executive_summary ? (
            <p className="mt-4 max-w-3xl rounded-xl border border-stone-200 bg-stone-50/80 px-4 py-3 text-sm leading-relaxed text-slate-700">
              {swot.executive_summary}
            </p>
          ) : null}
          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {(
              [
                {
                  title: "Strengths",
                  border: "border-l-emerald-600",
                  lines: swot.strengths ?? [],
                },
                {
                  title: "Weaknesses",
                  border: "border-l-amber-500",
                  lines: swot.weaknesses ?? [],
                },
                {
                  title: "Opportunities",
                  border: "border-l-sky-600",
                  lines: swot.opportunities ?? [],
                },
                {
                  title: "Threats",
                  border: "border-l-rose-600",
                  lines: swot.threats ?? [],
                },
              ] as const
            ).map((block) => (
              <div
                key={block.title}
                className={`rounded-2xl border border-stone-200 border-l-4 bg-white p-6 shadow-sm ${block.border}`}
              >
                <h3 className="text-lg font-semibold text-slate-900">
                  {block.title}
                </h3>
                <ul className="mt-4 space-y-2 text-sm leading-relaxed text-slate-600">
                  {block.lines.map((line) => (
                    <li key={line} className="flex gap-2">
                      <span className="text-slate-300">•</span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ) : !legacyLimitedSnapshot ? (
        <section
          aria-labelledby="swot-heading"
          className="rounded-2xl border border-dashed border-stone-300 bg-stone-50/50 px-6 py-8"
        >
          <h2
            id="swot-heading"
            className="text-lg font-semibold text-slate-900"
          >
            SWOT preview
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Add a{" "}
            <code className="rounded bg-stone-200 px-1 text-xs">swot</code>{" "}
            object to the scorecard JSON to populate strengths, weaknesses,
            opportunities, and threats.
          </p>
        </section>
      ) : null}

      {showComparablePeersSection ? (
      <section aria-labelledby="peers-heading">
        <h2
          id="peers-heading"
          className="text-2xl font-semibold tracking-tight text-slate-900"
        >
          Comparable competitors (~20 mi)
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Google-first peer venues for each location, including price tier,
          cuisine style, distance, and Google review evidence.
        </p>
        {competitors.length > 0 && (ourGoogleRating != null || peerAvgRating != null) ? (
          <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50/80 px-4 py-3 text-sm text-slate-700">
            <p className="font-semibold text-slate-900">Peer positioning</p>
            <p className="mt-1">
              {ourGoogleRating != null ? (
                <>
                  Your Google rating: <strong>{ourGoogleRating.toFixed(1)}★</strong>
                </>
              ) : (
                "Your Google rating is not on file yet."
              )}
              {peerAvgRating != null ? (
                <>
                  {" "}
                  · Peer average: <strong>{peerAvgRating.toFixed(2)}★</strong>
                  {ratingDelta != null ? (
                    <>
                      {" "}
                      · Delta:{" "}
                      <strong className={ratingDelta >= 0 ? "text-emerald-700" : "text-rose-700"}>
                        {ratingDelta >= 0 ? "+" : ""}
                        {ratingDelta}
                      </strong>
                    </>
                  ) : null}
                </>
              ) : null}
              {peersRatedHigher != null ? (
                <>
                  {" "}
                  · Peers rated higher: <strong>{peersRatedHigher}</strong> of{" "}
                  {peerRatings.length}
                </>
              ) : null}
            </p>
          </div>
        ) : null}
        {competitorsFromScorecard ? (
          <p className="mt-2 text-xs font-medium text-amber-900/80">
            Showing peers from this period&apos;s scorecard JSON (
            <code className="rounded bg-amber-100/80 px-1">competitors</code>
            ).
          </p>
        ) : competitors.length > 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            Using default peers from the restaurant profile (no per-period{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">competitors</code>{" "}
            on this scorecard).
          </p>
        ) : null}
        {competitors.length === 0 ? (
          <p className="mt-6 rounded-2xl border border-stone-200 bg-white px-4 py-6 text-sm text-slate-600 shadow-sm">
            No competitor rows yet. Add a{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">competitors</code>{" "}
            array to <strong>this scorecard&apos;s</strong> JSON for period-specific
            peers, or set defaults on the{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">competitors</code>{" "}
            column for this restaurant in the Table Editor (array of objects with{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">name</code>,{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">address</code>,{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">
              cuisine_style
            </code>
            ,{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">
              google_rating
            </code>
            ,{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">
              google_review_count
            </code>
            ,{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">google_url</code>
            ,{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">price_level</code>{" "}
            (0–4 number, or text like <code className="rounded bg-stone-100 px-1 text-xs">$$</code>
            ), optional{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">price_level_label</code>,{" "}
            <code className="rounded bg-stone-100 px-1 text-xs">
              distance_miles
            </code>
            ).
          </p>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 bg-white shadow-sm">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/80">
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Competitor
                  </th>
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Cuisine
                  </th>
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Google reviews
                  </th>
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Price
                  </th>
                  <th className="px-4 py-3 font-semibold text-slate-900">
                    Miles
                  </th>
                </tr>
              </thead>
              <tbody>
                {competitors.map((c, idx) => (
                  <tr key={`${c.name}-${idx}`} className="border-b border-stone-100">
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {c.name}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {c.cuisine_style ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {c.google_rating != null ? (
                        <>
                          {c.google_rating.toFixed(1)}
                          {c.google_review_count != null
                            ? ` (${Math.round(c.google_review_count)} reviews)`
                            : ""}
                          {c.google_url ? (
                            <>
                              {" "}
                              <a
                                href={c.google_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-blue-700 underline decoration-stone-300 underline-offset-2 hover:decoration-blue-500"
                              >
                                Source
                              </a>
                            </>
                          ) : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {displayPriceTier(c.price_level, c.price_level_label)}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {c.distance_miles != null
                        ? c.distance_miles.toFixed(1)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      ) : null}

      {!isFreeSnapshotPlan ? (
      <section aria-labelledby="upgrade-heading">
        <div className="rounded-3xl border border-stone-200 bg-stone-50/80 p-8 sm:p-10">
          <h2
            id="upgrade-heading"
            className="text-xl font-semibold tracking-tight text-slate-900"
          >
            Account &amp; cadence
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
            Your plan includes recurring scorecards and alerts per your agreement. For plan changes
            or additional locations,{" "}
            <Link
              href="/contact/"
              className="font-semibold text-amber-900 underline-offset-2 hover:underline"
            >
              book a consultation
            </Link>
            .
          </p>
        </div>
      </section>
      ) : null}
    </div>
  );
}
