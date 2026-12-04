import test from "node:test";
import assert from "node:assert/strict";
import { requireApprovedSmokeLead } from "../lib/approved-smoke-lead.mjs";

const id = "dcd1b086-934c-4af9-9cd9-d9f553fdfeb7";
const recipient = "owner+qa@example.com";
const options = { id, recipient, guarded: true, resendConfigured: true };
const lead = { email: "Owner+QA@example.com", inquiry_plan: "free_snapshot", processing_status: "pending", restaurant_id: null };

function mockDb({ row = lead, tagged = true } = {}) {
  return {
    from(table) {
      assert.ok(["lead_intake_submissions", "sales_opportunities"].includes(table));
      return {
        select() { return this; },
        eq(key, value) {
          assert.equal(key, table === "lead_intake_submissions" ? "id" : "lead_intake_id");
          assert.equal(value, id);
          return this;
        },
        async maybeSingle() {
          return { data: table === "lead_intake_submissions" ? row : { is_test: tagged } };
        },
      };
    },
  };
}

test("allows only the exact approved owner test row", async () => {
  assert.equal(await requireApprovedSmokeLead(mockDb(), options), recipient);
});

test("fails closed before accessing database on unsafe or incomplete config", async () => {
  const db = { from() { assert.fail("must not use database"); } };
  for (const unsafe of [{ id: "" }, { guarded: false }, { resendConfigured: false }, { recipient: "" }, { recipient: "a@b.com,c@d.com" }]) {
    await assert.rejects(requireApprovedSmokeLead(db, { ...options, ...unsafe }), /configuration is incomplete/);
  }
});

test("prevents the wrong inbox, non-test, paid, processed, or already-linked rows", async () => {
  for (const data of [
    { tagged: false },
    { row: { ...lead, email: "third-party@example.com" } },
    { row: { ...lead, inquiry_plan: "signal_monitor" } },
    { row: { ...lead, processing_status: "converted" } },
    { row: { ...lead, restaurant_id: id } },
    { row: null },
  ]) {
    await assert.rejects(requireApprovedSmokeLead(mockDb(data), options), /missing or not approved/);
  }
});
