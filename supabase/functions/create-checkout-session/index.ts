import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SITE_ORIGIN =
  Deno.env.get("SITE_ORIGIN")?.replace(/\/+$/, "") ||
  "https://guestsignalhospitality.com";

const IS_PRODUCTION = SITE_ORIGIN.includes("guestsignalhospitality.com");

// A versioned, server-owned offer. Old clients and arbitrary prices fail closed.
const MONITOR_OFFER = "monitor-29-v1";
const MONITOR_PLAN = "signal_monitor";
const MONITOR_AMOUNT = 2900;
const MONITOR_CURRENCY = "usd";
const MONITOR_INTERVAL = "month";
const MONITOR_LOOKUP_KEY = "gsh_monitor_29_monthly_v1";
const LIVE_MONITOR_PRICE_ID = "price_1Uio3MAlcqLVCGHltI4mntt2";
const LIVE_MONITOR_PRODUCT_ID = "prod_UwrschSK6mQe0e";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function corsHeaders(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  const allowed =
    origin === SITE_ORIGIN ||
    (!IS_PRODUCTION && /^http:\/\/localhost:\d+$/.test(origin))
      ? origin
      : SITE_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function json(req: Request, body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

const MAX_REQUEST_SIZE = 65536; // 64KB

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(req) });
  }
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);

  const contentLength = parseInt(req.headers.get("content-length") ?? "0", 10);
  if (contentLength > MAX_REQUEST_SIZE) {
    return json(req, { error: "payload_too_large" }, 413);
  }

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY")?.trim();
  if (!stripeKey) return json(req, { error: "stripe_not_configured" }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: "invalid_json" }, 400);
  }

  const planKey = String(body.planKey ?? "").trim();
  if (planKey !== MONITOR_PLAN || body.offerKey !== MONITOR_OFFER) {
    return json(req, { error: "offer_unavailable" }, 409);
  }

  const email = String(body.email ?? "").trim().toLowerCase();
  if (email && !EMAIL_REGEX.test(email)) {
    return json(req, { error: "invalid_email" }, 400);
  }
  const restaurantName = String(body.restaurantName ?? "")
    .trim()
    .replace(/[\x00-\x1F\x7F]/g, "")
    .slice(0, 200);
  const attribution = body.attribution && typeof body.attribution === "object"
    ? body.attribution as Record<string, unknown>
    : {};
  const safeAttribution: Record<string, string> = {};
  for (const [key, max] of Object.entries({
    session_id: 36, landing_path: 300, ref_host: 120, utm_source: 80,
    utm_medium: 80, utm_campaign: 80, utm_content: 80,
  })) {
    const value = String(attribution[key] ?? "").trim();
    if (value) safeAttribution[key] = value.replace(/[\x00-\x1F\x7F]/g, "").slice(0, max);
  }
  const liveMode = /^(?:sk|rk)_live_/.test(stripeKey);
  const testMode = /^(?:sk|rk)_test_/.test(stripeKey);
  const priceId = liveMode ? LIVE_MONITOR_PRICE_ID : Deno.env.get("STRIPE_TEST_MONITOR_PRICE_ID")?.trim();
  const productId = liveMode ? LIVE_MONITOR_PRODUCT_ID : Deno.env.get("STRIPE_TEST_MONITOR_PRODUCT_ID")?.trim();
  if ((!liveMode && (!testMode || IS_PRODUCTION)) || !priceId || !productId) {
    return json(req, { error: "stripe_monitor_price_not_configured" }, 503);
  }

  // Verify the exact Stripe catalog entry before creating a Checkout session.
  try {
    const priceResponse = await fetch(`https://api.stripe.com/v1/prices/${encodeURIComponent(priceId)}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${stripeKey}` },
    });
    if (!priceResponse.ok) return json(req, { error: "stripe_monitor_price_unavailable" }, 503);
    const price = await priceResponse.json();
    if (
      price?.id !== priceId || price?.product !== productId ||
      price?.active !== true || price?.livemode !== liveMode ||
      price?.lookup_key !== MONITOR_LOOKUP_KEY || price?.type !== "recurring" ||
      price?.billing_scheme !== "per_unit" || price?.unit_amount !== MONITOR_AMOUNT ||
      price?.currency !== MONITOR_CURRENCY || price?.recurring?.interval !== MONITOR_INTERVAL ||
      price?.recurring?.interval_count !== 1 || price?.recurring?.usage_type !== "licensed" ||
      price?.transform_quantity != null
    ) {
      return json(req, { error: "stripe_monitor_price_mismatch" }, 503);
    }
  } catch {
    return json(req, { error: "stripe_monitor_price_unavailable" }, 503);
  }

  const params = new URLSearchParams();
  params.set("mode", "subscription");
  params.set("success_url", `${SITE_ORIGIN}/services/?checkout=success&plan=${planKey}`);
  params.set("cancel_url", `${SITE_ORIGIN}/services/?checkout=cancelled&plan=${planKey}`);
  params.set("automatic_tax[enabled]", "false");
  params.set("managed_payments[enabled]", "false");
  params.set("client_reference_id", planKey);
  params.set("metadata[plan_key]", planKey);
  for (const [key, value] of Object.entries(safeAttribution)) {
    params.set(`metadata[${key}]`, value);
  }
  if (restaurantName) params.set("metadata[restaurant_name]", restaurantName);
  if (email) {
    params.set("customer_email", email);
    params.set("metadata[customer_email]", email);
  }

  params.set("metadata[offer_key]", MONITOR_OFFER);
  params.set("subscription_data[metadata][offer_key]", MONITOR_OFFER);
  params.set("subscription_data[metadata][plan_key]", MONITOR_PLAN);
  params.set("line_items[0][price]", priceId);
  params.set("line_items[0][quantity]", "1");

  let payload;
  try {
    const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params,
    });
    if (!response.ok) {
      console.error("[create-checkout-session] Stripe session failed:", response.status);
      return json(req, { error: "stripe_session_failed" }, 502);
    }
    payload = await response.json();
    if (typeof payload?.id !== "string" || typeof payload?.url !== "string") {
      return json(req, { error: "stripe_session_failed" }, 502);
    }
    const checkoutUrl = new URL(payload.url);
    if (checkoutUrl.origin !== "https://checkout.stripe.com" || checkoutUrl.username || checkoutUrl.password) {
      return json(req, { error: "stripe_session_failed" }, 502);
    }
  } catch {
    return json(req, { error: "stripe_session_failed" }, 502);
  }

  return json(req, {
    url: payload.url,
    id: payload.id,
    offerKey: MONITOR_OFFER,
    amountCents: MONITOR_AMOUNT,
    currency: MONITOR_CURRENCY,
    interval: MONITOR_INTERVAL,
  });
});
