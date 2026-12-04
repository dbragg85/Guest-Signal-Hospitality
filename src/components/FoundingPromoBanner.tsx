import Link from "next/link";
import { monitorOffer } from "@/content/monitor-offer";

export function FoundingPromoBanner() {
  return (
    <div className="bg-slate-950 px-4 py-2 text-center text-xs text-white sm:text-sm">
      <strong>{monitorOffer.name} · {monitorOffer.priceLabel}</strong>{" "}
      <span className="text-stone-300">{monitorOffer.hook}</span>{" "}
      <Link href="/services/" className="font-semibold text-amber-200 underline underline-offset-2">
        See what’s included
      </Link>
    </div>
  );
}
