import assert from "node:assert/strict";
import test from "node:test";
import { auditWebsite, buildSnapshotDeliverablesForScorecard, detectOrderCta } from "../lib/snapshot-deliverables.mjs";
import { reviewSourceCoverage } from "../lib/scorecard-evidence.mjs";

test("source states distinguish included, skipped, empty, error, missing, and demonstration data", () => {
  const [google, yelp] = reviewSourceCoverage({
    note: "live_google_raw=9;yelp_skipped_no_url_set_YELP_FUSION_API_KEY_or_LEAD_INTAKE_APIFY_YELP_URL",
    googleCount: 7, yelpCount: 0,
  });
  assert.equal(google.status, "included");
  assert.equal(google.count, 7);
  assert.equal(yelp.status, "skipped");
  assert.equal(yelp.count, null);
  assert.match(yelp.detail, /listing URL/);
  const [empty, failed] = reviewSourceCoverage({ note: "live_google_raw=0;yelp_error=private details", googleCount: 0, yelpCount: 0 });
  assert.equal(empty.status, "empty");
  assert.equal(failed.status, "error");
  assert.doesNotMatch(failed.detail, /private details/);
  assert.equal(reviewSourceCoverage({ note: "", googleCount: 0, yelpCount: 0 })[1].status, "unknown");
  assert.equal(reviewSourceCoverage({ note: "apify_outside_window_mock_15", googleCount: 15, yelpCount: 0 })[0].status, "demo");
  assert.equal(reviewSourceCoverage({ note: "live_google_raw=9;yelp_skipped_not_configured", googleCount: 7, yelpCount: 0 })[1].status, "skipped");
});

test("website audit sees Mobile order, Order ahead, or a real order href, not generic footer copy", async () => {
  assert.equal(detectOrderCta('<a href="https://www.toasttab.com/cafe"><span>Mobile</span> order</a>'), true);
  assert.equal(detectOrderCta('<button aria-label="Order ahead"><svg></svg></button>'), true);
  assert.equal(detectOrderCta('<a href="https://order.toasttab.com/online/cafe">Shop</a>'), true);
  assert.equal(detectOrderCta('<a href="https://order.toasttab.com/loyalty/cafe">Rewards</a><p>Pickup available</p><script>const a = "<button>Order now</button>"</script>'), false);
  assert.equal(detectOrderCta('<a href="/private-event">Book a private event</a>'), false);
  const fail = await auditWebsite("https://example.test", async () => ({ ok: false, status: 404 }));
  assert.deepEqual(fail.checks, {});
  assert.match(fail.notes.join(), /not verified/);
});

test("Proud Hound-shaped fixture produces thin, attributable observations rather than firm claims", async () => {
  const result = await buildSnapshotDeliverablesForScorecard({
    lead: { business: "Fixture Café", website_url: "https://example.test" },
    overallScore: 93,
    categoryScores: [
      { category: "food", score: 93, mentions: 6 },
      { category: "speed", score: 92, mentions: 3 },
      { category: "return_intent", score: 95, mentions: 1 },
    ],
    pillars: [{ key: "emotional_connection", score: 95 }],
    googleCount: 7, yelpCount: 0, totalReviews: 7, confidenceLevel: "low",
    reviewSourceNote: "live_google_raw=9;yelp_skipped_no_url",
    periodReviews: [
      { review_text: "Waited a bit for pickup at peak, great food." },
      { review_text: "Long lines sometimes, but the service is quick." },
    ],
    periodLabel: "Nov 2026", periodStartIso: "2026-11-01", periodEndIso: "2026-11-30",
    competitors: [],
    websiteFetch: async () => ({ ok: true, status: 200, text: async () => '<a href="/menu">Order ahead</a>' }),
  });
  const payload = result.snapshot_deliverables;
  const block = (key) => payload.items.find((item) => item.key === key);
  assert.equal(payload.version, 3);
  assert.match(block("review_coverage").summary, /2026-11-01 through 2026-11-30 · 7 reviews analyzed/);
  assert.match(block("review_coverage").bullets.join(), /Yelp — Not included/);
  assert.match(block("top_priorities").bullets.join(), /2 reviews mention a wait or long line; 1 praises quick service/);
  assert.match(block("competitor_positioning").bullets.join(), /No peer venues were measured/);
  assert.match(block("website_mobile_health").bullets.join(), /contains an ordering or reservation link/);
  assert.match(block("review_sentiment").bullets.join(), /Return Intent: 1 theme mention/);
  assert.match(result.swot.executive_summary, /food was a positive theme in 6 mentions/);
  assert.doesNotMatch(result.swot.executive_summary, /elite|return intent|public promise/i);
  assert.deepEqual(result.executive_brief.fix_now, []);
  assert.equal(result.pillar_intelligence[0].band, "directional");
});
