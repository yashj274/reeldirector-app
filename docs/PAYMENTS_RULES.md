# Rules for paid plans (read before building Razorpay)

Owner asked (11 Dec 2026) that these be in place before any subscription goes live.
These are product rules, not legal advice; have a lawyer check the final flow.

## Cancelling must be as easy as subscribing (CCPA dark-patterns guidelines, 2023)
- Profile → Plan → **Cancel plan**: at most two taps, inside the app, no phone call, email or chat needed.
- One plain confirm screen ("Cancel Pro? You keep Pro until <date>."), no guilt wording, no
  pre-ticked "stay" options, no hidden button, no extra offer screens in the way.
- Cancelling stops the next renewal at once (Razorpay `subscriptions.cancel` with
  `cancel_at_cycle_end: 1`), and the app shows "Pro until <date>, will not renew".
- Before paying, show clearly: price incl. GST, billing period, that it renews automatically,
  the next renewal date, and how to cancel. No fake timers or "only 2 left".

## Notice before every auto-debit (RBI e-mandate rules)
- Use Razorpay Subscriptions (card / UPI AutoPay e-mandates): Razorpay sends the
  **pre-debit notification at least 24 hours before each charge**, as the RBI requires.
- Also send our own reminder (email + in-app) ~3 days before renewal with amount, date and a
  one-tap "Manage / cancel" link.
- Charges above the RBI limit without extra authentication (₹15,000 per debit at present)
  need the customer to approve each one; keep plan prices below it.
- Record each payment with `analytics.record("payment", ...)` (see CLAUDE.md) and keep the
  plan in `app_metadata` / a backend-only table, never `user_metadata`.

## Only a verified payment notice can grant a plan (fake-payment protection)
`backend/payments.py` already holds the checks; the Razorpay webhook route must use them:
- Verify `X-Razorpay-Signature` (HMAC-SHA256 of the **raw** request body with `RAZORPAY_WEBHOOK_SECRET`)
  before reading anything (`payments.signature_ok` / `payments.decide`). No secret set → refuse all.
- Never grant Pro from the "payment successful" page, from the app, or from anything the browser
  sends. That page only shows "waiting for confirmation" and asks the server.
- Only known events (`subscription.activated/charged/resumed` grant; cancelled/completed/halted/paused
  revoke) and only plan ids listed in `RAZORPAY_PLANS="plan_xxx:pro"` count.
- The user is `notes.user_id`, which **our server** sets when it creates the subscription, never a
  user id sent by the app.
- Apply each event once: store the `X-Razorpay-Event-Id` in a table with a unique key (Razorpay
  retries), and never let an older event undo a newer cancel (`payments.EventLedger` shows the rule).
- Write the plan only to `app_metadata` (server), never `user_metadata`. Paid features are checked on
  the server for every request (as premium export already is).
- Test with Razorpay **test mode** keys only; tests in `backend/tests/test_security.py` cover forged,
  changed, repeated and out-of-order notices.

## Checklist before launch
- [ ] Cancel flow built and tested on phone + web
- [ ] Renewal reminder sent and tested
- [ ] Price, GST and renewal shown before payment
- [ ] Refund / cancellation policy page linked from Terms
