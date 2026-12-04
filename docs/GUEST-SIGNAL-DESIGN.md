# Guest Signal Hospitality: design and copy standard

## Product promise

**Know what guests notice. Pick one thing to fix.** Guest Signal gives independent restaurant owners a short, evidence-backed action list. We are not a full marketing agency, a POS, or an online ordering platform.

## One customer flow

1. **Show the work.** One clearly marked fictional scorecard, the source and sample size, and one operational recommendation.
2. **Offer the free snapshot.** Ask only for restaurant details and the email needed to deliver it. No payment.
3. **Offer one paid plan.** Use the price from `src/content/monitor-offer.ts`, currently **Signal Monitor, $29/month**. Put checkout beside what's included, not beside every explanation. No retired promotion or unsupported guarantees.
4. **Guide setup in context.** Reuse the same site shell and owner onboarding layout for the Google paths. Use a Google step only when the owner needs it. Do not ask for passwords or imply simulated links create a real connection.
5. **Keep owner and guest separate.** The QR leads directly to a guest survey; it must not link to owner controls or authentication. Prototype feedback must be clearly described as fictional and not stored by the public demo.

## Visual defaults

- Use the app's Plus Jakarta Sans font, warm stone background, white cards, slate text and amber primary button.
- In Next.js, follow `src/app/globals.css` and reuse `.btn-primary`, `.btn-secondary`, `.card`, the shared app shell and `GuestSignalIntro`. Don't build a new hero or dark background for a new feature.
- In separate previews, reuse the distributed brand CSS, font and mark. Add a scoped stylesheet only for the feature's controls. Use the standard header and short status label.
- Start with phone width: readable 16px body text, 44px controls, visible focus, one clear primary action. A secondary action should be quieter.
- Show evidence before claims: source, time window, sample count, and limitations. Label fictional examples; distinguish a hypothesis to check from proof of a problem.

## Editorial rules

Use the operator's language. Start with the outcome, then say what the product does, what it doesn't do, and what happens next. Keep the benefits to three or fewer. Qualify sources and avoid guaranteed results, ranking promises, or unapproved integrations. Use one price label from the offer file. No testimonial without permission and a supportable claim.

## Competitive calls

- [CW Dynamic](https://cwdynamic.com/google-business-profile-management-services/): borrow the clearly listed price and scope. Avoid the repeated pitch, long menus and dense feature lists; compress detail into a short inclusion list and expandable questions where needed.
- [Owner.com](https://www.owner.com/): borrow the outcome-first framing and restaurant-specific examples, not the online-ordering product scope.
- [Toast Guest CRM](https://pos.toasttab.com/products/guest-crm): borrow the clarity around guest feedback; distinguish our focused, lightweight workflow from a full POS suite.

Use the [page and copy template](templates/GUEST-SIGNAL-PAGE.md) when creating or revising a screen.
