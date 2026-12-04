// Fail closed before the customer processor can write records or send mail.
export async function requireApprovedSmokeLead(db, { id, recipient, resendConfigured, guarded }) {
  const normalized = String(recipient ?? "").trim().toLowerCase();
  if (!guarded || !resendConfigured || !/^[^\s,@]+@[^\s,@]+\.[^\s,@]+$/.test(normalized) ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id ?? "")) {
    throw new Error("Smoke test configuration is incomplete.");
  }

  const { data: lead, error: leadError } = await db.from("lead_intake_submissions")
    .select("email,inquiry_plan,processing_status,restaurant_id").eq("id", id).maybeSingle();
  const { data: opportunity, error: opportunityError } = await db.from("sales_opportunities")
    .select("is_test").eq("lead_intake_id", id).maybeSingle();
  if (leadError || opportunityError || opportunity?.is_test !== true ||
      lead?.inquiry_plan !== "free_snapshot" || lead?.processing_status !== "pending" || lead?.restaurant_id !== null ||
      String(lead?.email ?? "").trim().toLowerCase() !== normalized) {
    throw new Error("Smoke test row is missing or not approved.");
  }
  return normalized;
}
