/** Public offer and protocol, separate from legacy plan IDs. */
export const monitorOffer = {
  key: "monitor-29-v1",
  planKey: "signal_monitor",
  name: "Signal Monitor",
  price: "$29",
  priceLabel: "$29/month",
  amountCents: 2900,
  currency: "usd",
  interval: "month",
  hook: "Under $1 a day on average.",
} as const;

export const monitorCheckoutEnabled = process.env.NEXT_PUBLIC_MONITOR_29_CHECKOUT === "1";

export function monitorCheckoutLabel(compact = false): string {
  return compact ? "Monitor · $29/mo" : "Start Signal Monitor · $29/month";
}
