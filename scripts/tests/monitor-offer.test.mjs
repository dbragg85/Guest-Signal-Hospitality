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

const livePriceId = "price_1Uio3MAlcqLVCGHltI4mntt2";
const liveProductId = "prod_UwrschSK6mQe0e";
const catalogPrice = {
  id: livePriceId, product: liveProductId, active: true, livemode: true,
  lookup_key: "gsh_monitor_29_monthly_v1", type: "recurring", billing_scheme: "per_unit",
  unit_amount: 2900, currency: "usd", recurring: { interval: "month", interval_count: 1, usage_type: "licensed" },
};
const validOffer = { planKey: "signal_monitor", offerKey: "monitor-29-v1" };

function mockEdge({ env = {}, price = catalogPrice, priceStatus = 200, checkoutUrl = "https://checkout.stripe.com/c/test" } = {}) {
  let handler;
  const requests = [];
  runInNewContext(stripTypeScriptTypes(edge), {
    Deno: {
      env: { get: (key) => ({
        STRIPE_SECRET_KEY: "sk_live_fake",
        STRIPE_PRICE_SIGNAL_MONITOR: "price_legacy",
        STRIPE_INTRO_COUPON_ID: "legacy_coupon",
        ...env,
      })[key] },
      serve: (fn) => { handler = fn; },
    },
    fetch: async (url, options) => {
      requests.push({ url, body: options.body });
      if (options.method === "GET") return Response.json(price, { status: priceStatus });
      return Response.json({ id: "cs_test_fixture", url: checkoutUrl });
    },
    Request, Response, URL, URLSearchParams, console,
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
  assert.equal(edge.requests.length, 2);
  const [priceRequest, { url, body }] = edge.requests;
  assert.equal(priceRequest.url, `https://api.stripe.com/v1/prices/${livePriceId}`);
  assert.equal(url, "https://api.stripe.com/v1/checkout/sessions");
  assert.equal(body.get("line_items[0][price]"), livePriceId);
  assert.equal([...body.keys()].some((key) => key.startsWith("line_items[0][price_data]")), false);
  assert.equal(body.get("metadata[offer_key]"), "monitor-29-v1");
  assert.equal(body.get("subscription_data[metadata][offer_key]"), "monitor-29-v1");
  assert.equal(body.has("allow_promotion_codes"), false);
  assert.equal([...body.keys()].some((key) => key.startsWith("discounts")), false);
  const { offerKey, amountCents, currency, interval } = await response.json();
  assert.deepEqual({ offerKey, amountCents, currency, interval }, {
    offerKey: "monitor-29-v1", amountCents: 2900, currency: "usd", interval: "month",
  });
});

test("mismatched or unreadable catalog prices never create a session", async () => {
  for (const price of [
    { ...catalogPrice, id: "price_legacy" },
    { ...catalogPrice, product: "prod_wrong" },
    { ...catalogPrice, active: false },
    { ...catalogPrice, livemode: false },
    { ...catalogPrice, lookup_key: "legacy" },
    { ...catalogPrice, unit_amount: 14900 },
    { ...catalogPrice, currency: "cad" },
    { ...catalogPrice, recurring: { ...catalogPrice.recurring, interval_count: 2 } },
    { ...catalogPrice, recurring: { ...catalogPrice.recurring, usage_type: "metered" } },
  ]) {
    const edge = mockEdge({ price });
    const response = await edge.send(validOffer);
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "stripe_monitor_price_mismatch");
    assert.equal(edge.requests.length, 1);
  }
  const edge = mockEdge({ priceStatus: 404 });
  assert.equal((await edge.send(validOffer)).status, 503);
  assert.equal(edge.requests.length, 1);
});

test("sandbox checkout requires an explicit sandbox catalog outside the production origin", async () => {
  const env = {
    STRIPE_SECRET_KEY: "sk_test_fake",
    STRIPE_TEST_MONITOR_PRICE_ID: "price_test",
    STRIPE_TEST_MONITOR_PRODUCT_ID: "prod_test",
  };
  const deniedProduction = mockEdge({ env });
  assert.equal((await deniedProduction.send(validOffer)).status, 503);
  assert.deepEqual(deniedProduction.requests, []);
  env.SITE_ORIGIN = "http://localhost:3000";
  const missingPrice = mockEdge({ env: { ...env, STRIPE_TEST_MONITOR_PRICE_ID: undefined } });
  assert.equal((await missingPrice.send(validOffer)).status, 503);
  assert.deepEqual(missingPrice.requests, []);
  const sandbox = mockEdge({ env, price: { ...catalogPrice, id: "price_test", product: "prod_test", livemode: false } });
  assert.equal((await sandbox.send(validOffer)).status, 200);
  assert.equal(sandbox.requests[1].body.get("line_items[0][price]"), "price_test");
});

test("the Edge function fails closed on checkout URLs outside hosted Stripe", async () => {
  for (const checkoutUrl of ["https://checkout.stripe.com.other.test/c/test", "http://checkout.stripe.com/c/test", "https://checkout.stripe.com:1234/c/test"]) {
    const response = await mockEdge({ checkoutUrl }).send(validOffer);
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: "stripe_session_failed" });
  }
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
