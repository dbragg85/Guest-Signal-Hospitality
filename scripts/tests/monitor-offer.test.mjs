import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import test from "node:test";

const read = (file) => readFile(new URL(`../../${file}`, import.meta.url), "utf8");
const edge = (await read("supabase/functions/create-checkout-session/index.ts"))
  .replace(/^import .*;$/m, "");
const offer = await read("src/content/monitor-offer.ts");
const component = await read("src/components/StripeCheckoutButton.tsx");

function mockEdge() {
  let handler;
  const requests = [];
  runInNewContext(stripTypeScriptTypes(edge), {
    Deno: {
      env: { get: (key) => ({
        STRIPE_SECRET_KEY: "fake",
        STRIPE_PRICE_SIGNAL_MONITOR: "price_legacy",
        STRIPE_INTRO_COUPON_ID: "legacy_coupon",
      })[key] },
      serve: (fn) => { handler = fn; },
    },
    fetch: async (url, options) => {
      requests.push({ url, body: options.body });
      return Response.json({ id: "cs_test_fixture", url: "https://checkout.stripe.com/c/test" });
    },
    Request, Response, URLSearchParams, console,
  });
  return {
    requests,
    send: (body) => handler(new Request("https://test.example", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })),
  };
}

test("rejects old, unknown and wrong-plan offers before contacting Stripe", async () => {
  const edge = mockEdge();
  for (const body of [
    { planKey: "signal_monitor" },
    { planKey: "signal_monitor", offerKey: "legacy" },
    { planKey: "signal_growth", offerKey: "monitor-29-v1" },
  ]) {
    const response = await edge.send(body);
    assert.equal(response.status, 409);
  }
  assert.deepEqual(edge.requests, []);
});

test("the new contract ignores consumer prices and all legacy Stripe prices and discounts", async () => {
  const edge = mockEdge();
  const response = await edge.send({
    planKey: "signal_monitor", offerKey: "monitor-29-v1", amountCents: 14900,
    applyFoundingPromo: true,
  });
  assert.equal(response.status, 200);
  const [{ url, body }] = edge.requests;
  assert.equal(url, "https://api.stripe.com/v1/checkout/sessions");
  assert.equal(body.get("line_items[0][price_data][unit_amount]"), "2900");
  assert.equal(body.get("line_items[0][price_data][currency]"), "usd");
  assert.equal(body.get("line_items[0][price_data][recurring][interval]"), "month");
  assert.equal(body.get("metadata[offer_key]"), "monitor-29-v1");
  assert.equal(body.get("subscription_data[metadata][offer_key]"), "monitor-29-v1");
  assert.equal(body.has("line_items[0][price]"), false);
  assert.equal(body.has("allow_promotion_codes"), false);
  assert.equal([...body.keys()].some((key) => key.startsWith("discounts")), false);
  const { offerKey, amountCents, currency, interval } = await response.json();
  assert.deepEqual({ offerKey, amountCents, currency, interval }, {
    offerKey: "monitor-29-v1", amountCents: 2900, currency: "usd", interval: "month",
  });
});

test("browser checkout is opt-in and requires the $29 confirmation contract", () => {
  assert.match(offer, /NEXT_PUBLIC_MONITOR_29_CHECKOUT === "1"/);
  assert.match(component, /if \(!checkoutAvailable\) return/);
  assert.match(component, /No payment required/);
  assert.match(component, /payload\.offerKey !== monitorOffer\.key/);
  assert.match(component, /payload\.amountCents !== monitorOffer\.amountCents/);
  assert.match(component, /payload\.currency !== monitorOffer\.currency/);
  assert.match(component, /payload\.interval !== monitorOffer\.interval/);
});

test("Stripe event reporting keys the new $29 value to the exact versioned offer", async () => {
  const source = await read("supabase/functions/stripe-webhook/index.ts");
  assert.match(source, /planKey === "signal_monitor" && metadata\.offer_key === "monitor-29-v1"\s*\? 2900\s*: PLAN_VALUES\[planKey\]/);
  assert.match(source, /monthly_value_cents: monthlyValue/);
});
