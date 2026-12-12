"""Alerts for the owner: checked every few minutes by the server, stored as `alert`
events (shown in Admin → Alerts) and sent to Telegram and/or email when configured.

Channels (environment variables on Render; each is optional):
  Telegram: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
  Email:    RESEND_API_KEY, ALERT_EMAIL (where to send), ALERT_FROM (optional sender)

The rules are pure functions so they can be tested.
"""
from __future__ import annotations

import os
from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional

import requests

WINDOW_MINUTES = 15
QUIET_MINUTES = 60  # the same kind of alert is not repeated within this time

# Thresholds can be tuned on Render without a code change.
ERROR_SPIKE = int(os.environ.get("ALERT_ERROR_SPIKE", "10"))            # app/API errors in 15 min
UNREACHABLE_SESSIONS = int(os.environ.get("ALERT_UNREACHABLE", "3"))    # sessions that could not reach the server
AI_FAIL_RATE = int(os.environ.get("ALERT_AI_FAIL_RATE", "30"))          # % of AI calls failing (min 5 calls)
RESTARTS_PER_HOUR = int(os.environ.get("ALERT_RESTARTS", "3"))


def evaluate(events: List[Dict[str, Any]], failed_jobs: List[Dict[str, Any]], now: datetime,
             recent_alerts: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """New alerts for the last WINDOW_MINUTES. `events` may hold more; times must be parsed in `_at`."""
    since = now - timedelta(minutes=WINDOW_MINUTES)
    window = [e for e in events if e["_at"] >= since]
    client = [e for e in window if e.get("platform") != "server"]
    found: List[Dict[str, Any]] = []

    errors = [e for e in client if e.get("name") in {"api_error", "js_error"} or str(e.get("name", "")).endswith("_failed")]
    if len(errors) >= ERROR_SPIKE:
        kinds: Dict[str, int] = {}
        for e in errors:
            kinds[e.get("name")] = kinds.get(e.get("name"), 0) + 1
        top = ", ".join(f"{k.replace('_', ' ')} ×{v}" for k, v in sorted(kinds.items(), key=lambda kv: -kv[1])[:3])
        found.append({"kind": "error_spike", "level": "high",
                      "title": f"{len(errors)} errors in the last {WINDOW_MINUTES} minutes",
                      "detail": f"Most common: {top}. Open Admin → Health for details."})

    unreachable = {e.get("session_id") for e in client if e.get("name") == "api_unreachable"}
    if len(unreachable) >= UNREACHABLE_SESSIONS:
        found.append({"kind": "server_unreachable", "level": "high",
                      "title": f"{len(unreachable)} people could not reach the server",
                      "detail": "The API did not respond to them in the last 15 minutes. It may be asleep, restarting or overloaded."})

    ai = [e for e in window if e.get("name") == "ai_call" and e.get("platform") == "server"]
    failed_ai = [e for e in ai if e.get("ok") is False]
    if len(ai) >= 5 and 100 * len(failed_ai) / len(ai) >= AI_FAIL_RATE:
        tasks = sorted({str((e.get("props") or {}).get("task") or "?") for e in failed_ai})
        found.append({"kind": "ai_failing", "level": "high",
                      "title": f"AI is failing: {len(failed_ai)} of {len(ai)} calls",
                      "detail": f"Tasks: {', '.join(tasks)}. Check the API key, credits, or the provider's status."})

    for job in failed_jobs:
        found.append({"kind": f"export_failed:{job.get('id')}", "level": "medium",
                      "title": "An export failed",
                      "detail": str(job.get("error") or "No reason recorded")[:300]})

    hour = [e for e in events if e.get("name") == "server_start" and e.get("platform") == "server"
            and e["_at"] >= now - timedelta(hours=1)]
    if len(hour) >= RESTARTS_PER_HOUR:
        found.append({"kind": "restarts", "level": "medium",
                      "title": f"The server restarted {len(hour)} times in the last hour",
                      "detail": "Frequent restarts usually mean it runs out of memory (the free Render plan has 512 MB)."})

    quiet_since = now - timedelta(minutes=QUIET_MINUTES)
    # Only alerts the server itself recorded count (the app can never write an `alert` row).
    recent_alerts = [a for a in recent_alerts if a.get("platform", "server") == "server"]
    recent_kinds = {str((a.get("props") or {}).get("kind")) for a in recent_alerts
                    if a.get("_at") and a["_at"] >= quiet_since}
    # Export failures are each alerted once, whenever they happened.
    all_kinds = {str((a.get("props") or {}).get("kind")) for a in recent_alerts}
    return [a for a in found if (a["kind"] not in all_kinds if a["kind"].startswith("export_failed:") else a["kind"] not in recent_kinds)]


def channels() -> Dict[str, bool]:
    return {
        "telegram": bool(os.environ.get("TELEGRAM_BOT_TOKEN") and os.environ.get("TELEGRAM_CHAT_ID")),
        "email": bool(os.environ.get("RESEND_API_KEY") and os.environ.get("ALERT_EMAIL")),
    }


def send(alert: Dict[str, Any], app_url: str = "") -> Dict[str, Optional[str]]:
    """Deliver to every configured channel. Returns an error message per failed channel."""
    results: Dict[str, Optional[str]] = {}
    icon = "🔴" if alert.get("level") == "high" else "🟠"
    text = f"{icon} ReelDirector: {alert['title']}\n{alert.get('detail', '')}"
    if app_url:
        text += f"\n{app_url}/admin"
    if channels()["telegram"]:
        try:
            response = requests.post(
                f"https://api.telegram.org/bot{os.environ['TELEGRAM_BOT_TOKEN']}/sendMessage",
                json={"chat_id": os.environ["TELEGRAM_CHAT_ID"], "text": text, "disable_web_page_preview": True},
                timeout=10,
            )
            results["telegram"] = None if response.ok else f"Telegram {response.status_code}: {response.text[:200]}"
        except Exception as exc:
            results["telegram"] = "Telegram: " + str(exc).replace(os.environ.get("TELEGRAM_BOT_TOKEN") or "\0", "***")
    if channels()["email"]:
        try:
            response = requests.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}"},
                json={
                    "from": os.environ.get("ALERT_FROM") or "ReelDirector Alerts <onboarding@resend.dev>",
                    "to": [os.environ["ALERT_EMAIL"]],
                    "subject": f"{icon} {alert['title']}",
                    "text": text,
                },
                timeout=10,
            )
            results["email"] = None if response.ok else f"Email {response.status_code}: {response.text[:200]}"
        except Exception as exc:
            results["email"] = f"Email: {exc}"
    return results
