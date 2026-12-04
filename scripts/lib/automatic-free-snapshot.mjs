const BATCH_LIMIT = 3;
const SCAN_LIMIT = 24;
const EMAIL = /^[^\s,@]+@[^\s,@]+\.[^\s,@]+$/;

function mailbox(value) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (!EMAIL.test(normalized)) return "";
  const [local, domain] = normalized.split("@");
  const base = local.split("+")[0];
  return ["gmail.com", "googlemail.com"].includes(domain)
    ? `${base.replaceAll(".", "")}@gmail.com`
    : `${base}@${domain}`;
}

export function requireAutomaticConfig(env) {
  const cutoff = String(env.GSH_FREE_SNAPSHOT_ROLLOUT_CUTOFF ?? "").trim();
  const parsed = new Date(cutoff);
  const expanded = cutoff.includes(".") ? cutoff : cutoff.replace(/Z$/, ".000Z");
  const ownerMailbox = mailbox(env.GSH_QA_RECIPIENT);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(cutoff) ||
      !Number.isFinite(parsed.valueOf()) || parsed.toISOString() !== expanded ||
      !ownerMailbox || env.GSH_LIVE_GOOGLE_COLLECTION_AUTHORIZED !== "1" ||
      !env.APIFY_TOKEN?.trim() || !env.APIFY_GOOGLE_ACTOR_ID?.trim() ||
      !env.RESEND_API_KEY?.trim() || !env.RESEND_FROM?.trim() ||
      env.GSH_QA_ONLY !== "0" || env.FORCE_REPROCESS !== "0" || env.DRY_RUN !== "0" ||
      env.LEAD_INTAKE_FREE_SNAPSHOT_ONLY !== "1" || env.LEAD_INTAKE_REQUIRE_APIFY !== "1" ||
      env.LEAD_INTAKE_INVITE_PORTAL_USERS !== "1" || env.LEAD_INTAKE_REQUIRE_PORTAL_PROVISIONING !== "1" ||
      env.LEAD_INTAKE_ID !== "" || env.LEAD_INTAKE_ENABLE_YELP !== "0" ||
      env.APIFY_GOOGLE_START_URL !== "" || env.APIFY_GOOGLE_USE_INPUT_TEMPLATE !== "0" ||
      env.NTFY_TOPIC !== "" || env.OWNER_REPORT_EMAIL_TO !== "" || env.LEAD_INTAKE_SUCCESS_WEBHOOK_URL !== "") {
    throw new Error("Automatic Free Snapshot safeguards are not configured.");
  }
  return { cutoff: parsed.toISOString(), ownerMailbox };
}

export function eligibleAutomaticLead(lead, config) {
  const rawEmail = String(lead?.email ?? "").trim().toLowerCase();
  const local = rawEmail.split("@")[0];
  return Boolean(lead?.id && lead.inquiry_plan === "free_snapshot" && lead.processing_status === "pending" &&
    lead.restaurant_id === null && Date.parse(lead.created_at) >= Date.parse(config.cutoff) &&
    EMAIL.test(rawEmail) && mailbox(rawEmail) !== config.ownerMailbox &&
    !/(?:^|[+.\-_])(qa|test|smoke)(?:$|[+.\-_]|\d)/i.test(local) &&
    !/\bGSH-QA\b/i.test(String(lead.message ?? "")));
}

export async function listAutomaticLeads(db, config) {
  const { data, error } = await db.from("lead_intake_submissions").select("*,sales_opportunities!inner(is_test)")
    .eq("sales_opportunities.is_test", false).eq("processing_status", "pending").eq("inquiry_plan", "free_snapshot")
    .is("restaurant_id", null).gte("created_at", config.cutoff)
    .order("created_at", { ascending: true }).order("id", { ascending: true }).limit(SCAN_LIMIT);
  if (error) throw new Error("Could not read eligible Free Snapshot requests.");
  return (data ?? []).filter((lead) => {
    const relation = lead.sales_opportunities;
    return (Array.isArray(relation) ? relation.length === 1 && relation[0].is_test === false : relation?.is_test === false) &&
      eligibleAutomaticLead(lead, config);
  }).slice(0, BATCH_LIMIT);
}

export async function claimQualifiedLead(db, lead, config = null) {
  let query = db.from("lead_intake_submissions")
    .update({ processing_status: "processing", pipeline_last_error: null })
    .eq("id", lead.id).eq("email", lead.email).eq("processing_status", "pending")
    .eq("inquiry_plan", "free_snapshot").is("restaurant_id", null);
  if (config) query = query.gte("created_at", config.cutoff);
  const { data, error } = await query.select("id,message,created_at").maybeSingle();
  if (error) throw new Error("Could not claim the selected Free Snapshot request.");
  if (!data || data.id !== lead.id) return false;
  if (!config) return true;

  // Re-read the opportunity after claiming, narrowing the race with staff marking tests.
  // If the eligibility read fails or the row changed, leave the claim paused for review; never send.
  const { data: opportunity, error: opportunityError } = await db.from("sales_opportunities")
    .select("is_test").eq("lead_intake_id", lead.id).maybeSingle();
  if (opportunityError || opportunity?.is_test !== false ||
      !eligibleAutomaticLead({ ...lead, ...data }, config)) {
    throw new Error("Claimed Free Snapshot could not be reconfirmed.");
  }
  return true;
}
