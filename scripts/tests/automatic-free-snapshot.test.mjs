import test from "node:test";
import assert from "node:assert/strict";
import { claimQualifiedLead, eligibleAutomaticLead, listAutomaticLeads, requireAutomaticConfig } from "../lib/automatic-free-snapshot.mjs";
const safeEnv = {
  GSH_FREE_SNAPSHOT_ROLLOUT_CUTOFF: "2026-12-04T00:00:00.123Z", GSH_QA_RECIPIENT: "Test.Owner+first@gmail.com",
  GSH_LIVE_GOOGLE_COLLECTION_AUTHORIZED: "1", APIFY_TOKEN: "fake", APIFY_GOOGLE_ACTOR_ID: "fake",
  RESEND_API_KEY: "fake", RESEND_FROM: "sender@example.com", GSH_QA_ONLY: "0", FORCE_REPROCESS: "0",
  DRY_RUN: "0", LEAD_INTAKE_FREE_SNAPSHOT_ONLY: "1", LEAD_INTAKE_REQUIRE_APIFY: "1",
  LEAD_INTAKE_INVITE_PORTAL_USERS: "1", LEAD_INTAKE_REQUIRE_PORTAL_PROVISIONING: "1",
  LEAD_INTAKE_ID: "", LEAD_INTAKE_ENABLE_YELP: "0", APIFY_GOOGLE_START_URL: "",
  APIFY_GOOGLE_USE_INPUT_TEMPLATE: "0", NTFY_TOPIC: "", OWNER_REPORT_EMAIL_TO: "", LEAD_INTAKE_SUCCESS_WEBHOOK_URL: "",
};
const config = requireAutomaticConfig(safeEnv);
const base = {
  id: "lead", email: "operator@example.com", inquiry_plan: "free_snapshot", processing_status: "pending",
  restaurant_id: null, created_at: "2026-12-04T00:01:00.000Z", message: "", sales_opportunities: { is_test: false },
};

test("release requires explicit UTC cutoff, verified-source flag, credentials and privacy settings", () => {
  assert.equal(config.cutoff, "2026-12-04T00:00:00.123Z");
  for (const unsafe of [
    { GSH_FREE_SNAPSHOT_ROLLOUT_CUTOFF: "" }, { GSH_FREE_SNAPSHOT_ROLLOUT_CUTOFF: "2026-02-30T00:00:00Z" },
    { GSH_LIVE_GOOGLE_COLLECTION_AUTHORIZED: "0" }, { APIFY_GOOGLE_START_URL: "https://example.com" },
    { LEAD_INTAKE_ENABLE_YELP: "1" }, { LEAD_INTAKE_ID: "not-accepted" }, { FORCE_REPROCESS: "1" },
    { RESEND_API_KEY: "" }, { GSH_QA_RECIPIENT: "" }, { NTFY_TOPIC: undefined },
  ]) assert.throws(() => requireAutomaticConfig({ ...safeEnv, ...unsafe }), /safeguards/);
});

test("excludes pre-rollout, paid, linked, processed, obviously QA and owner alias variants", () => {
  assert.equal(eligibleAutomaticLead(base, config), true);
  for (const unsafe of [
    { created_at: "2026-12-04T00:00:00.000Z" }, { inquiry_plan: "signal_monitor" },
    { restaurant_id: "existing" }, { processing_status: "converted" },
    { email: "TESTOWNER+another@googlemail.com" }, { email: "tester+smoke@example.com" },
    { message: "Internal reference GSH-QA-DEC04" },
  ]) assert.equal(eligibleAutomaticLead({ ...base, ...unsafe }, config), false);
});

function fakeDb(rows) {
  const seen = [];
  let effects = 0;
  return {
    seen,
    row() { return rows[0]; },
    effects() { return effects; },
    from(table) {
      const predicates = [];
      let updating = false;
      const builder = {
        select(fields) { seen.push(["select", table, fields]); return this; },
        update(value) { updating = value; return this; },
        eq(k, v) { predicates.push([k, v]); seen.push(["eq", k, v]); return this; },
        is(k, v) { return this.eq(k, v); },
        gte(k, v) { seen.push(["gte", k, v]); return this; },
        order() { return this; },
        limit(value) { seen.push(["limit", value]); return this; },
        then(resolve) { resolve({ data: rows }); },
        async maybeSingle() {
          if (table === "sales_opportunities") return { data: rows[0].sales_opportunities };
          const index = rows.findIndex((x) => predicates.every(([k, v]) => x[k] === v));
          if (index < 0) return { data: null };
          if (updating) { rows[index] = { ...rows[index], ...updating }; effects++; }
          const { id, message, created_at } = rows[index];
          return { data: { id, message, created_at } };
        },
      };
      return builder;
    },
  };
}

test("queries for corresponding non-test opportunities and caps routine batch", async () => {
  const db = fakeDb([
    { ...base, id: "missing", sales_opportunities: null },
    { ...base, id: "test", sales_opportunities: { is_test: true } },
    ...["1", "2", "3", "4"].map(id => ({ ...base, id })),
  ]);
  assert.deepEqual((await listAutomaticLeads(db, config)).map(x => x.id), ["1", "2", "3"]);
  assert.ok(db.seen.some(x => x.join() === "eq,sales_opportunities.is_test,false"));
  assert.ok(db.seen.some(x => x.join() === "limit,24"));
});

test("fake scheduled enqueue → claim → handoff, with only one winner for duplicate event", async () => {
  const db = fakeDb([{ ...base }]);
  const [pending] = await listAutomaticLeads(db, config);
  const outcomes = await Promise.all([claimQualifiedLead(db, pending, config), claimQualifiedLead(db, pending, config)]);
  assert.equal(outcomes.filter(Boolean).length, 1);
  assert.equal(db.effects(), 1);
  assert.equal(db.row().processing_status, "processing");
  assert.equal(await claimQualifiedLead(db, pending), false); // QA also cannot grab it twice.
});

test("a newly tagged test after scan is never handed to the provider", async () => {
  const db = fakeDb([{ ...base }]);
  const [pending] = await listAutomaticLeads(db, config);
  db.row().sales_opportunities = { is_test: true };
  await assert.rejects(claimQualifiedLead(db, pending, config), /could not be reconfirmed/);
  assert.equal(db.row().processing_status, "processing"); // isolated for private reconciliation, not auto-retried
});
