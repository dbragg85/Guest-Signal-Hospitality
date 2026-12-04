import { monitorOffer } from "@/content/monitor-offer";

export type AudienceKey =
  | "independent"
  | "multiUnit"
  | "franchise"
  | "hospitalityGroups"
  | "newConcepts";

export const brand = {
  name: "Guest Signal Hospitality",
  tagline: "Clear review priorities for restaurant owners.",
  mission:
    "We turn restaurant reviews into a clear score, recurring themes, and a short action list owners and GMs can use immediately.",
  phone: "",
  email: "audit@guestsignalhospitality.com",
  city: "Cincinnati, OH",
  instagram: "https://www.instagram.com/guest_signal_hospitality/",
};

export const nav = [
  { label: "Plans", href: "/services/" },
  { label: "Markets", href: "/markets/" },
  { label: "Insights", href: "/insights/" },
  { label: "About", href: "/team/" },
  { label: "Contact", href: "/contact/" },
];

/** Query param `plan=` on `/services/inquiry/` (or legacy `/contact`) for service-specific intake */
export type PlanInquiryKey =
  | "free_snapshot"
  | "signal_monitor"
  | "signal_growth"
  | "signal_elevate";

export const PLAN_INQUIRY_LABELS: Record<PlanInquiryKey, string> = {
  free_snapshot: "Free Guest Signal Snapshot",
  signal_monitor: "Signal Monitor",
  signal_growth: "Signal Growth",
  signal_elevate: "Signal Elevate",
};

export function isPlanInquiryKey(v: string | null): v is PlanInquiryKey {
  return v !== null && Object.prototype.hasOwnProperty.call(PLAN_INQUIRY_LABELS, v);
}

/** Single public offer; legacy plan keys are retained for existing accounts. */
export const servicesPricingContext = {
  title: "One simple monthly offer",
  lead: "Start with the free snapshot. Add monthly monitoring only if it helps.",
  bullets: ["Signal Monitor is $29 per month. Under $1 a day on average."],
} as const;

export const pricingPlans: {
  inquiryKey: Exclude<PlanInquiryKey, "free_snapshot">;
  name: string;
  price: string;
  period: string;
  priceNote?: string;
  badge?: string;
  description: string;
  features: string[];
  buttonText: string;
  popular: boolean;
}[] = [{
  inquiryKey: monitorOffer.planKey,
  name: monitorOffer.name,
  price: monitorOffer.price,
  period: "month",
  priceNote: monitorOffer.hook,
  badge: "Self-serve monitoring",
  description: "A simple monthly scorecard for independent restaurants. Cancel anytime.",
  features: [
    "Monthly Guest Signal Score with source coverage and sample size",
    "Guest review themes and what changed",
    "Practical priorities for your next manager meeting",
    "One-page monthly intelligence digest",
  ],
  buttonText: "Start Signal Monitor · $29/month",
  popular: false,
}];

export const freeSnapshot = {
  inquiryKey: "free_snapshot" as const,
  title: "Start with a free Guest Signal Snapshot",
  price: "Free",
  description: "Get one clear score, the review themes behind it, and three priorities for your next manager meeting.",
  features: [
    "Guest Signal Score",
    "Review sentiment overview",
    "Key strengths and improvement areas",
    "Executive summary",
    "Delivered within 48 hours",
  ],
  buttonText: "Get your free snapshot",
  trustText: "No card. No obligation.",
};

/** /services page: SEO hero and snapshot scope (restaurant reputation, SEO, GBP). */
export const servicesPageSeo = {
  title: "Restaurant Reputation, SEO & Google Visibility Plans",
  intro:
    "Turn reviews into a short, useful action list with one $29 monthly plan.",
  supporting:
    "Signal Monitor gives you a monthly scorecard, recurring guest themes, and clear next steps.",
  snapshotHeading: "Start with a free snapshot",
  snapshotLead:
    "See your baseline first. No payment is required for a snapshot.",
  snapshotReviews: [
    "Google review sentiment and recurring guest themes",
    "Guest Signal Score with strengths and risk areas",
    "Google Business Profile visibility and listing health",
    "Website and mobile experience health (speed, clarity, core CTAs)",
    "Basic local SEO opportunities tied to how guests find you",
    "Competitor positioning against nearby restaurants",
    "Optional ongoing monitoring: Signal Monitor ($29/month)",
  ],
  plansKicker: "Paid plans",
  plansTitle: "Restaurant reputation management & local visibility plans",
  plansLead:
    "One self-serve plan to track guest feedback and practical priorities month by month.",
} as const;

export const services = [
  {
    title: "Google Reviews Intelligence Audit",
    desc: "Extract themes, sentiment shifts, and operational bottlenecks from recent reviews—mapped to impact.",
    bullets: [
      "Sentiment & topic clustering",
      "Peak-hour pain points",
      "Service speed & hospitality drivers",
      "Owner response strategy",
    ],
  },
  {
    title: "SWOT + Competitive Snapshot",
    desc: "A clean owner-ready SWOT with local competitor context and positioning.",
    bullets: [
      "Strengths/weaknesses tied to feedback",
      "Opportunities for growth",
      "Threats and early warning signals",
      "Competitor comparison notes",
    ],
  },
  {
    title: "Reputation Recovery Plan",
    desc: "When ratings dip, we build a practical recovery plan operators can execute.",
    bullets: [
      "90-day recovery roadmap",
      "Quick wins vs. structural fixes",
      "Training priorities",
      "Weekly scorecard tracking",
    ],
  },
];

export const process = [
  {
    step: "01",
    title: "Baseline & data pull",
    desc: "Gather review data, identify trend shifts, and establish benchmarks.",
  },
  {
    step: "02",
    title: "Theme & driver analysis",
    desc: "Cluster feedback into drivers (speed, accuracy, hospitality, value, consistency).",
  },
  {
    step: "03",
    title: "SWOT + competitor context",
    desc: "Translate signals into strengths/weaknesses and opportunities/threats.",
  },
  {
    step: "04",
    title: "Action plan + scorecard",
    desc: "Deliver a prioritized plan with KPIs and simple weekly tracking.",
  },
];

export const audiences: Record<
  AudienceKey,
  { label: string; headline: string; points: string[] }
> = {
  independent: {
    label: "Independent Operators",
    headline: "Stabilize ratings, improve consistency, and grow repeat business.",
    points: [
      "Fix the biggest guest pain points fast",
      "Turn reviews into training priorities",
      "Simple SOPs your team can run",
    ],
  },
  multiUnit: {
    label: "Multi-Unit Groups",
    headline: "Standardize guest experience across locations—without killing speed.",
    points: [
      "Compare locations and spot drift",
      "Create a shared scorecard",
      "Scale what's working system-wide",
    ],
  },
  franchise: {
    label: "Franchise Operators",
    headline: "Hit brand standards and protect local reputation signals.",
    points: [
      "Align execution to brand expectations",
      "Reduce friction during peak rushes",
      "Improve service consistency and speed",
    ],
  },
  hospitalityGroups: {
    label: "Hospitality Groups",
    headline: "Protect reputation across concepts with early warning signals.",
    points: [
      "Detect rating drops early",
      "Cross-concept learnings",
      "Leadership-ready reporting",
    ],
  },
  newConcepts: {
    label: "New Concepts",
    headline: "Launch with feedback loops built in from day one.",
    points: [
      "First 90-day feedback cadence",
      "Process tuning before bad habits form",
      "Positioning and expectation alignment",
    ],
  },
};

/** Leadership bios for /team */
export const team = [
  {
    name: "David Bragg",
    title: "Founder & Lead Analyst",
    bio: "David bridges the line and the spreadsheet—turning review signals into training priorities, recovery plans, and owner-ready scorecards. He pairs that with positioning, service design, and execution planning so guest feedback becomes SOP tweaks, coaching cadences, and leadership talking points your team can actually run. Focused on independents and small groups who want clarity without corporate overhead.",
    linkedin: "https://www.linkedin.com/in/david-bragg-26073326",
  },
];

/** Short trust strip for /team — swap metrics as you collect public proof. */
export const teamPageProofPoints = [
  "Guest Signal Score™ methodology tied to real review themes—not a mystery number",
  "Cincinnati roots with nationwide delivery",
  "Start with a free snapshot before you commit to a plan",
  "Plain-English reporting your GM and owners can use the same week",
] as const;

export const jobs = [
  {
    title: "Restaurant Analyst (Contract)",
    location: "Cincinnati (Hybrid)",
    type: "Part-time / Contract",
    bullets: [
      "Turn review data into operator-ready insights and reports",
      "Draft SWOT analyses and prioritized action plans",
      "Support client calls, presentations, and follow-ups",
      "Analyze competitive positioning and market trends",
      "Collaborate with team to ensure high-quality deliverables"
    ],
  },
  {
    title: "Client Success Manager (Contract)",
    location: "Remote",
    type: "Part-time / Contract",
    bullets: [
      "Onboard new clients and manage delivery timelines",
      "Track KPIs and conduct weekly check-ins",
      "Coordinate report delivery and manage revision cycles",
      "Build relationships with restaurant owners and operators",
      "Gather feedback to continuously improve our services"
    ],
  },
  {
    title: "Hospitality Operations Consultant (Contract)",
    location: "Cincinnati / Remote",
    type: "Part-time / Contract",
    bullets: [
      "Provide operational expertise and recommendations",
      "Develop training materials and SOPs based on insights",
      "Support implementation of action plans",
      "Conduct on-site assessments when needed",
      "Share best practices from industry experience"
    ],
  },
];
