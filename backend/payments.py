"""Safe checks for paid plans (Razorpay), ready before payments are switched on.

Rules (docs/PAYMENTS_RULES.md):
- Paid features come only from a payment notice (webhook) whose signature is verified with the
  webhook secret over the exact raw body. The "payment successful" page and anything the app
  sends about itself are never trusted.
- Only known event types and known plan ids count; the user is the one our server attached to the
  subscription when it was created (notes.user_id), never one named by the browser.
- Each event is applied once (Razorpay retries), and an older event can never restore a plan that a
  newer one cancelled.
- No secret is ever logged. With no webhook secret configured, everything is refused.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
from typing import Any, Dict, Optional

GRANTING_EVENTS = {"subscription.activated", "subscription.charged", "subscription.resumed"}
ENDING_EVENTS = {"subscription.cancelled", "subscription.completed", "subscription.halted", "subscription.paused",
                 "subscription.pending"}
ACTIVE_STATUSES = {"active", "authenticated"}


def webhook_secret() -> str:
    return os.environ.get("RAZORPAY_WEBHOOK_SECRET", "")


def plan_ids() -> Dict[str, str]:
    """Razorpay plan id → our plan name, from RAZORPAY_PLANS="plan_abc:pro,plan_def:business"."""
    found: Dict[str, str] = {}
    for item in os.environ.get("RAZORPAY_PLANS", "").split(","):
        if ":" in item:
            plan_id, name = (part.strip() for part in item.split(":", 1))
            if plan_id and name in {"pro", "business"}:
                found[plan_id] = name
    return found


def signature_ok(raw_body: bytes, signature: Optional[str], secret: Optional[str] = None) -> bool:
    """Razorpay signs the raw body with HMAC-SHA256 using the webhook secret (fails closed)."""
    secret = webhook_secret() if secret is None else secret
    if not secret or not signature or not raw_body:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


def decide(raw_body: bytes, signature: Optional[str], *, secret: Optional[str] = None,
           plans: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    """What a webhook may change: {"action": "grant"|"revoke"|"ignore"|"reject", ...}. Pure; no side effects."""
    if not signature_ok(raw_body, signature, secret):
        return {"action": "reject", "reason": "bad_signature"}
    try:
        event = json.loads(raw_body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return {"action": "reject", "reason": "bad_body"}
    kind = str(event.get("event") or "")
    if kind not in GRANTING_EVENTS | ENDING_EVENTS:
        return {"action": "ignore", "reason": "unsupported_event", "event": kind}
    subscription = (((event.get("payload") or {}).get("subscription") or {}).get("entity")) or {}
    user_id = str(((subscription.get("notes") or {}).get("user_id")) or "")
    plan = (plans if plans is not None else plan_ids()).get(str(subscription.get("plan_id") or ""))
    if not user_id or not plan:
        return {"action": "ignore", "reason": "unknown_user_or_plan", "event": kind}
    base = {"event": kind, "user_id": user_id, "plan": plan, "subscription_id": str(subscription.get("id") or ""),
            "event_at": int(event.get("created_at") or 0)}
    if kind in GRANTING_EVENTS and str(subscription.get("status") or "") in ACTIVE_STATUSES:
        return {"action": "grant", **base}
    if kind in ENDING_EVENTS:
        return {"action": "revoke", **base}
    return {"action": "ignore", "reason": "not_active", **base}


class EventLedger:
    """Applies each event once and never lets an older event undo a newer one (per subscription).
    In memory here; the real webhook must keep this in the database (event id unique)."""

    def __init__(self) -> None:
        self.seen: set = set()
        self.latest: Dict[str, int] = {}

    def should_apply(self, event_id: str, decision: Dict[str, Any]) -> bool:
        if not event_id or event_id in self.seen:
            return False
        self.seen.add(event_id)
        key = decision.get("subscription_id") or decision.get("user_id") or ""
        when = int(decision.get("event_at") or 0)
        if when < self.latest.get(key, 0):
            return False
        self.latest[key] = when
        return True
