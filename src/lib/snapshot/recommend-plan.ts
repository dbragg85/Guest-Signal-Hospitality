import { monitorOffer, monitorCheckoutLabel } from "@/content/monitor-offer";
import { SNAPSHOT_PRIORITY_OPTIONS } from "@/lib/snapshot/constants";
import type { SnapshotPlanRecommendation, SnapshotPriority } from "@/lib/snapshot/types";

export function snapshotPriorityLabel(priority: SnapshotPriority): string {
  return SNAPSHOT_PRIORITY_OPTIONS.find((o) => o.value === priority)?.label ?? priority;
}

/** The snapshot records the owner's priority, but only one monthly plan is sold. */
export function recommendSnapshotPlan(priority: SnapshotPriority): SnapshotPlanRecommendation {
  return {
    planKey: monitorOffer.planKey,
    planName: monitorOffer.name,
    rationale: `You selected “${snapshotPriorityLabel(priority)}”. The free snapshot covers your baseline; Signal Monitor is optional if you want to track changes with monthly scorecards.`,
    ctaLabel: monitorCheckoutLabel(),
    ctaHref: "/services/",
  };
}
