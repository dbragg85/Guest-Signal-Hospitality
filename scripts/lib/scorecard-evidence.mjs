/** Convert bounded pipeline states into customer-facing coverage, without exposing raw errors. */
export function reviewSourceCoverage({ note, googleCount, yelpCount }) {
  const tokens = String(note ?? "").split(";").map((part) => part.replace(/^live_/, ""));
  const synthetic = tokens.some((part) => /(^|_)mock(_|$)/i.test(part));
  return ["google", "yelp"].map((source) => {
    const count = source === "google" ? googleCount : yelpCount;
    const included = typeof count === "number" && Number.isFinite(count) ? count : null;
    const label = source === "google" ? "Google" : "Yelp";
    const error = tokens.some((part) => part.startsWith(source + "_error="));
    const missingYelpUrl = tokens.some((part) => part.startsWith("yelp_skipped_no_url"));
    const skipped = tokens.some((part) => part.startsWith(source + "_skipped"));
    const attempted = tokens.some((part) => part.startsWith(source + "_raw="));
    if (synthetic) return { source, label, count: null, status: "demo", detail: "Live coverage not verified; sample data used." };
    if (error) return { source, label, count: included, status: "error", detail: "Collection failed; coverage may be incomplete." };
    if (included !== null && included > 0) return { source, label, count: included, status: "included", detail: "Included in this snapshot." };
    if (skipped) return { source, label, count: null, status: "skipped", detail: source === "yelp" && missingYelpUrl ? "Not included: matching listing URL was not resolved." : "Not included: collection was not configured." };
    if (attempted) return { source, label, count: 0, status: "empty", detail: "Collection completed, but no reviews from this source made the snapshot's date window and sample cap." };
    return { source, label, count: null, status: "unknown", detail: "Not included; collection status was not recorded." };
  });
}

/** Count reviews, not keyword occurrences. Keep positive speed and waits distinct. */
export function summarizeWaitEvidence(reviews) {
  let waits = 0;
  let quick = 0;
  const seen = new Set();
  for (const review of reviews ?? []) {
    const text = String(review?.review_text ?? "").replace(/<[^>]+>/g, " ");
    const key = review?.external_review_id ? [review?.source, review.external_review_id].join(":") : text.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const waitText = text.replace(/\b(?:never waited|no long (?:lines?|waits?)|not a long (?:line|wait))\b/gi, "");
    if (/\b(?:waited|long (?:lines?|waits?)|slow (?:service|pickup|handoff)|took too long)\b/i.test(waitText)) waits++;
    if (/\b(?:(?:service|staff|pickup|handoff) (?:was |is )?(?:quick|fast)|(?:quick|fast) (?:service|pickup|handoff))\b/i.test(text)) quick++;
  }
  if (!waits) return null;
  return `${waits} ${waits === 1 ? "review mentions" : "reviews mention"} a wait or long line${quick ? `; ${quick} ${quick === 1 ? "praises" : "praise"} quick service or pickup` : ""}. Measure actual handoff times at peak before changing staffing.`;
}
