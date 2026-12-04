"use client";

import { useState } from "react";
import type { PlanInquiryKey } from "@/content/site";
import Link from "next/link";
import { monitorCheckoutEnabled, monitorOffer } from "@/content/monitor-offer";
import { trackEvent } from "@/lib/tracking";
import { getFirstTouchAttribution } from "@/lib/attribution";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "") || "";
const SUPABASE_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

type Props = {
  planKey: Exclude<PlanInquiryKey, "free_snapshot">;
  label: string;
  className?: string;
  /** Show cancel-anytime trust line under the button (default true). */
  showTrust?: boolean;
};

export function StripeCheckoutButton({ planKey, label, className, showTrust = true }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkoutAvailable = monitorCheckoutEnabled && planKey === monitorOffer.planKey;

  async function startCheckout() {
    if (!checkoutAvailable) return;
    setError(null);
    setLoading(true);
    trackEvent("checkout_start", {
      plan_key: planKey,
      offer_key: monitorOffer.key,
    });
    try {
      if (!SUPABASE_URL || !SUPABASE_ANON) {
        throw new Error("Checkout is not configured yet.");
      }
      const response = await fetch(
        `${SUPABASE_URL}/functions/v1/create-checkout-session`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SUPABASE_ANON}`,
            apikey: SUPABASE_ANON,
          },
          body: JSON.stringify({
            planKey,
            offerKey: monitorOffer.key,
            attribution: getFirstTouchAttribution(),
          }),
        },
      );
      const payload = (await response.json()) as {
        url?: string;
        offerKey?: string;
        amountCents?: number;
        currency?: string;
        interval?: string;
      };
      if (!response.ok || !payload.url ||
          payload.offerKey !== monitorOffer.key ||
          payload.amountCents !== monitorOffer.amountCents ||
          payload.currency !== monitorOffer.currency ||
          payload.interval !== monitorOffer.interval) {
        throw new Error("The $29/month checkout is unavailable. No payment was taken.");
      }
      const checkoutUrl = new URL(payload.url);
      if (checkoutUrl.protocol !== "https:" || checkoutUrl.hostname !== "checkout.stripe.com") {
        throw new Error("The $29/month checkout is unavailable. No payment was taken.");
      }
      trackEvent("checkout_created", { plan_key: planKey });
      window.location.href = checkoutUrl.href;
    } catch (err) {
      trackEvent("checkout_fail", { plan_key: planKey });
      setError(err instanceof Error ? err.message : "Checkout failed.");
      setLoading(false);
    }
  }

  if (!checkoutAvailable) {
    return (
      <div className="grid gap-1.5">
        <Link href="/contact/#contact-form" className={className}>
          Ask about Monitor · $29/month
        </Link>
        {showTrust ? (
          <p className="text-center text-[11px] leading-snug text-slate-500">
            Online checkout is not open yet. No payment required.
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-1.5">
      <button
        type="button"
        onClick={() => void startCheckout()}
        disabled={loading}
        className={className}
      >
        {loading ? "Starting checkout…" : label}
      </button>
      {showTrust && !error ? (
        <p className="text-center text-[11px] leading-snug text-slate-500">
          $29/month. Cancel anytime. No long-term contract.
        </p>
      ) : null}
      {error ? (
        <p className="text-xs font-medium text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
