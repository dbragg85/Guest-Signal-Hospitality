/**
 * Builds free-snapshot deliverable blocks for portal scorecards (marketing parity with /snapshot form).
 */

import {
  buildEvidenceSwot,
  buildExecutiveBrief,
  buildPillarIntelligence,
} from "./scorecard-intelligence.mjs";
import { reviewSourceCoverage, summarizeWaitEvidence } from "./scorecard-evidence.mjs";

const CATEGORY_FOCUS = {
  food: "Menu execution and consistency — what guests say about taste, portions, and value.",
  service: "Hospitality and floor coordination — greeting, attentiveness, and recovery when things slip.",
  speed: "Throughput and wait-time perception during peak periods.",
  cleanliness: "Dining room and restroom standards guests notice immediately.",
  atmosphere: "Ambience, noise, and comfort signals that shape return intent.",
};

const CATEGORY_ACTIONS = {
  food: "Tighten line checks on top-mentioned dishes and align portion/value language on the menu.",
  service: "Run a brief service huddle on greet, check-back, and issue escalation during rush.",
  speed: "Map peak-hour coverage against the times guests mention delays; adjust expo or staffing.",
  cleanliness: "Audit front-of-house and restroom reset cadence during service transitions.",
  atmosphere: "Address noise, seating comfort, or music levels called out in recent reviews.",
};

function cleanUrl(raw) {
  const s = String(raw ?? "").trim();
  if (!s || s === "—") return null;
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

function humanCategory(cat) {
  return String(cat ?? "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function scoreBand(score) {
  if (score == null || !Number.isFinite(score)) return "insufficient data";
  if (score >= 90) return "strong";
  if (score >= 80) return "solid";
  if (score >= 70) return "mixed";
  return "needs attention";
}

/**
 * @param {string} url
 * @returns {Promise<{ ok: boolean, notes: string[], checks: Record<string, boolean> }>}
 */
export function detectOrderCta(html) {
  const elements = String(html ?? "")
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .matchAll(/<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi);
  const ctaText = /\b(?:mobile order(?:ing)?|order ahead|order (?:online|now|pickup|delivery)|online ordering|mobile ordering|reserve(?: a table| now)?|book (?:a table|now)|make a reservation|order for (?:pickup|delivery))\b/i;
  for (const [, , attributes, contents] of elements) {
    const label = attributes.match(/\baria-label\s*=\s*["']([^"']+)["']/i)?.[1] ?? "";
    const rendered = contents.replace(/<[^>]+>/g, " ").replace(/&(?:nbsp|#160|#xA0);/gi, " ").replace(/\s+/g, " ");
    if (ctaText.test(`${label} ${rendered}`)) return true;
    const href = attributes.match(/(?:^|\s)href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
    if (!href) continue;
    try {
      const target = new URL(href[1] ?? href[2] ?? href[3], "https://example.invalid");
      if (!["https:", "http:"].includes(target.protocol)) continue;
      if (/\/(?:gift-cards?|loyalty|rewards)(?:\/|$)/i.test(target.pathname)) continue;
      const toast = /(?:^|\.)toasttab\.com$/i.test(target.hostname);
      if (
        (toast && /^\/(?:online|order)(?:\/|$)/i.test(target.pathname)) ||
        /\/(?:order-(?:online|ahead)|online-ordering|reservations?|book-a-table)(?:\/|$)/i.test(target.pathname)
      ) return true;
    } catch {
      // A malformed link is not live evidence of a customer action.
    }
  }
  return false;
}

export async function auditWebsite(url, fetchPage = fetch) {
  const href = cleanUrl(url);
  if (!href) {
    return {
      ok: false,
      notes: ["No website URL was provided on intake — add one so we can scan mobile experience and core CTAs."],
      checks: {},
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchPage(href, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "User-Agent": "GuestSignalSnapshotBot/1.0 (+https://guestsignalhospitality.com)" },
    });
    if (!res.ok) return { ok: false, notes: [`Website scan returned HTTP ${res.status}; order links and mobile layout were not verified.`], checks: {} };
    const html = await res.text();
    const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
    const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(html);
    const hasDescription = /<meta[^>]+name=["']description["'][^>]+content=["'][^"']+/i.test(html);
    const hasHttps = href.startsWith("https://");
    const hasOrderCta = detectOrderCta(html);
    const notes = [
      `Loaded ${href} (${res.status}) for a lightweight health scan.`,
      hasHttps
        ? "Site uses HTTPS — good for trust and local search signals."
        : "Consider moving to HTTPS if guests still land on an insecure URL.",
      hasViewport
        ? "Mobile viewport meta tag present — baseline for phone-friendly layout."
        : "No viewport meta detected — mobile guests may see a cramped desktop layout.",
      hasTitle ? "Page title tag present." : "Missing or empty title tag — weak signal for search snippets.",
      hasDescription
        ? "Meta description present."
        : "No meta description — opportunity to clarify cuisine and location in search results.",
      hasOrderCta
        ? "The fetched page contains an ordering or reservation link or button. Its placement and checkout were not tested."
        : "The fetched page did not confirm an ordering or reservation link. Check the live site on a phone before recommending a change.",
    ];
    return {
      ok: res.ok,
      notes,
      checks: { hasViewport, hasTitle, hasDescription, hasHttps, hasOrderCta },
    };
  } catch {
    return {
      ok: false,
      notes: [
        "The website scan did not complete. Order links and mobile layout were not verified.",
      ],
      checks: {},
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildGbpNotes(lead, { googleCount, periodLabel }) {
  const gbp = cleanUrl(lead?.gbp_url);
  const bullets = [];
  if (gbp) {
    bullets.push(`Listing link on file: ${gbp}`);
  } else {
    bullets.push(
      "No Google Business Profile link was submitted — share your Maps listing on your next intake for faster verification.",
    );
  }
  if (googleCount > 0) {
    bullets.push(
      `${googleCount} Google review(s) analyzed for ${periodLabel} — use this window to align posts, hours, and photos with what guests mention.`,
    );
  } else {
    bullets.push(
      `No in-window Google reviews were available for ${periodLabel}; confirm your listing URL and review volume for the scoring month.`,
    );
  }
  bullets.push(
    "Checklist: hours accuracy, primary category, photos refreshed, and Q&A answered — these drive Maps visibility independent of star rating alone.",
  );
  return bullets;
}

function buildSeoNotes(websiteAudit, lead, cityState) {
  const bullets = [];
  const loc = [lead?.city, lead?.state].filter(Boolean).join(", ");
  if (loc) {
    bullets.push(`Local intent anchor: ${lead.business?.trim() || "your restaurant"} in ${loc}.`);
  }
  if (websiteAudit.checks?.hasDescription === false) {
    bullets.push("Add a meta description with cuisine, neighborhood, and one signature hook guests search for.");
  }
  if (websiteAudit.checks?.hasTitle === false) {
    bullets.push("Strengthen the homepage title with city + primary cuisine for branded and near-me queries.");
  }
  bullets.push(
    "Align Google Business Profile description and website H1 so guests see the same value story in Search and Maps.",
  );
  if (cityState) {
    bullets.push(`Monitor “restaurant near ${lead?.city || "you"}” and cuisine-specific phrases in Growth-tier keyword tracking.`);
  }
  return bullets;
}

function topPriorities(categoryScores, { limited, waitEvidence }) {
  if (limited) {
    const rows = [];
    if (waitEvidence) rows.push(`Watch pickup and wait times: ${waitEvidence}`);
    const strongest = categoryScores.filter((row) => row.score >= 85 && row.mentions >= 3)
      .sort((a, b) => b.mentions - a.mentions || b.score - a.score)[0];
    if (strongest) rows.push(`Protect ${humanCategory(strongest.category).toLowerCase()}: ${strongest.mentions} theme mentions; keep the current standard and look for repeat evidence next period.`);
    return [...rows, "Collect more feedback before changing staffing, menus, or service standards."];
  }
  return [...categoryScores]
    .filter((row) => row.score < 80 && row.mentions >= 3)
    .sort((a, b) => a.score - b.score)
    .slice(0, 3)
    .map((row, idx) => {
      const action = CATEGORY_ACTIONS[row.category] || "Review guest comments in this theme and assign an owner for the next 30 days.";
      return `${idx + 1}. ${humanCategory(row.category)} (${scoreBand(row.score)}, score ${row.score}) — ${action}`;
    });
}

function competitorNotes(competitors) {
  if (competitors?.length) {
    return competitors.slice(0, 5).map((c) => {
      const rating = c.google_rating != null ? `${c.google_rating}★` : "rating n/a";
      const count = c.google_review_count != null ? `${c.google_review_count} reviews` : "review count n/a";
      const dist = c.distance_miles != null ? `${c.distance_miles} mi` : "distance n/a";
      return `${c.name} — ${rating}, ${count}, ~${dist} (${c.cuisine_style || "peer"})`;
    });
  }
  return [
    "No peer venues were measured in this snapshot; we did not infer market position from your reviews.",
    "Share competitor names on intake if you want them curated into your next scorecard refresh.",
  ];
}

function planFitBlock(lead) {
  const summary = lead?.snapshot_summary;
  const priority = summary && typeof summary === "object" && summary.priorityLabel
    ? `You selected “${summary.priorityLabel}” at intake. `
    : "";
  return {
    key: "signal_monitor",
    name: "Signal Monitor",
    price: "$29/month",
    rationale: `${priority}The free snapshot gives you a baseline. Signal Monitor is optional if you want to track changes with monthly scorecards.`,
    ctaPath: "/services/",
  };
}

/**
 * @param {object} params
 * @returns {Promise<{ snapshot_deliverables: object, swot: object }>}
 */
export async function buildSnapshotDeliverablesForScorecard({
  lead,
  overallScore,
  categoryScores,
  pillars,
  googleCount,
  yelpCount = null,
  totalReviews = null,
  confidenceLevel,
  reviewSourceNote,
  periodReviews = [],
  periodStartIso,
  periodEndIso,
  periodLabel,
  competitors,
  websiteFetch,
}) {
  const websiteAudit = await auditWebsite(lead?.website_url, websiteFetch);
  const coverage = reviewSourceCoverage({ note: reviewSourceNote, googleCount, yelpCount });
  const demo = coverage.some((row) => row.status === "demo");
  const limited = demo || confidenceLevel === "low" || (totalReviews != null && totalReviews < 20);
  const waitEvidence = demo ? null : summarizeWaitEvidence(periodReviews);
  const useCategories = demo ? [] : categoryScores;
  const swot = buildEvidenceSwot(useCategories, pillars, competitors, { limited, waitEvidence, demo });
  const pillarIntel = demo ? [] : buildPillarIntelligence(pillars, { limited });
  const executiveBrief = buildExecutiveBrief({
    overallScore: demo ? null : overallScore,
    periodLabel,
    swot,
    pillars: pillarIntel,
    limited,
  });
  const priorities = demo ? [] : topPriorities(useCategories, { limited, waitEvidence });
  const planFit = planFitBlock(lead);

  const sentimentBullets = useCategories.length
    ? useCategories
        .slice()
        .sort((a, b) => b.mentions - a.mentions)
        .slice(0, 5)
        .map(
          (r) =>
            r.mentions < 3
              ? `${humanCategory(r.category)}: ${r.mentions} theme mention(s); too few for a firm conclusion.`
              : `${humanCategory(r.category)}: ${r.mentions} theme mentions in ${periodLabel}${limited ? ", early signal only." : `; score ${r.score}.`}`,
        )
    : ["Insufficient categorized mentions in this period — volume may be low or themes are still clustering."];

  const items = [
    {
      key: "review_coverage",
      title: "Evidence behind this snapshot",
      summary: demo
        ? "This is a demonstration using sample data, not a live customer assessment."
        : `${periodStartIso && periodEndIso ? `${periodStartIso} through ${periodEndIso}` : periodLabel}${totalReviews != null ? ` · ${totalReviews} reviews analyzed` : ""}${limited ? " · limited sample; treat scores as directional" : ""}.`,
      bullets: coverage.map((row) => `${row.label}${row.count == null ? "" : `: ${row.count} analyzed`} — ${row.detail}`),
    },
    {
      key: "executive_brief",
      title: "Owner executive brief",
      summary:
        executiveBrief.summary ||
        (overallScore != null
          ? `Headline Guest Signal Score ${overallScore} for ${periodLabel}.`
          : "Score pending sufficient review volume."),
      bullets: [
        ...(executiveBrief.protect || []).map((s) => `Protect: ${s}`),
        ...(executiveBrief.fix_now || []).map((s) => `Fix now: ${s}`),
        executiveBrief.differentiator,
      ].filter(Boolean),
    },
    {
      key: "guest_signal_score",
      title: "Guest Signal Score",
      summary:
        demo ? "Not reported for sample data."
          : overallScore != null
          ? `${limited ? "Directional score" : "Weighted score"} ${overallScore} for ${periodLabel}. It is not a star rating or a market benchmark.`
          : "Score pending sufficient review volume in the scoring window.",
    },
    {
      key: "pillar_playbooks",
      title: "Pillar scores + 30-day playbooks",
      summary: "Each pillar includes why it matters and the next floor move — the gap vs inbox-only reputation tools.",
      bullets: pillarIntel.map((p) =>
        p.score != null
          ? `${p.label} (${p.score}, ${p.band}): ${p.thirty_day_playbook}`
          : `${p.label}: insufficient mention volume this period.`,
      ),
    },
    {
      key: "review_sentiment",
      title: "Review sentiment overview",
      summary: "How guests describe food, service, speed, cleanliness, and atmosphere in the scoring month.",
      bullets: sentimentBullets,
    },
    {
      key: "gbp_visibility",
      title: "Google Business Profile visibility notes",
      summary: "Listing health and review coverage signals tied to how you show up on Maps and Search.",
      bullets: demo ? ["Google Business Profile was not verified for this sample."] : buildGbpNotes(lead, { googleCount, periodLabel }),
    },
    {
      key: "website_mobile_health",
      title: "Website and mobile health notes",
      summary: "Lightweight scan of your public site for mobile readiness and guest-facing CTAs.",
      bullets: websiteAudit.notes,
    },
    {
      key: "seo_opportunities",
      title: "Basic SEO opportunities",
      summary: "Practical findability improvements aligned with your market and guest language.",
      bullets: buildSeoNotes(websiteAudit, lead, true),
    },
    {
      key: "competitor_positioning",
      title: "Competitor positioning notes",
      summary: competitors?.length ? "Ratings and review volume for the peer listings on file." : "No measured comparison available.",
      bullets: competitorNotes(competitors),
    },
    {
      key: "top_priorities",
      title: limited ? "What to watch next" : "Action priorities",
      summary: limited ? "Validate early signals before making operating changes." : "Actions flagged only where several mentions support a below-threshold theme.",
      bullets: priorities.length ? priorities : ["No sufficiently supported action was flagged in this window."],
    },
    {
      key: "plan_fit",
      title: "Optional ongoing monitoring",
      summary: `${planFit.name} (${planFit.price}). ${planFit.rationale}`,
      bullets: [
        "Under $1 a day on average.",
      ],
    },
  ];

  return {
    snapshot_deliverables: {
      version: 3,
      generated_at: new Date().toISOString(),
      period_label: periodLabel,
      items,
      recommended_plan: planFit,
      guest_signal_score: demo ? null : overallScore,
      executive_brief: executiveBrief,
      pillar_intelligence: pillarIntel,
    },
    swot,
    executive_brief: executiveBrief,
    pillar_intelligence: pillarIntel,
  };
}
