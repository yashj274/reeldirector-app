"""Product analytics for the admin dashboard.

Events come from the app (POST /api/events: screens, app open time, each step of the
reel flow, errors) and from the server itself (every AI call with its time and tokens,
server starts). They are stored in the `app_events` table (supabase/app_events.sql).

Everything below the buffer is pure (lists of dicts in, dicts out) so it can be tested.
"""
from __future__ import annotations

import os
import re
import threading
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional

EVENT_TABLE = "app_events"
NAME_RE = re.compile(r"^[a-z][a-z0-9_]{1,39}$")
# Events only the server writes. The app may never send these names: alerts, AI and server health
# and payments are read by the alert rules and the owner's reports and must not be forgeable.
SERVER_ONLY_EVENTS = frozenset({"alert", "ai_call", "server_start", "payment", "edit_for_me", "export_done", "export_failed"})
MAX_PROPS_CHARS = 1200
REALTIME_MINUTES = 5

# The reel flow, in order. Each step: label and the event names that count as reaching it.
FUNNEL = [
    ("Opened the app", {"app_open", "screen"}),
    ("Created a project", {"project_created"}),
    ("Scanned the location", {"scan_completed"}),
    ("Got a shot list", {"storyboard_completed"}),
    ("Recorded a take", {"recording_completed"}),
    ("Opened the editor", {"editor_opened"}),
    ("Exported a reel", {"export_completed"}),
]
ERROR_EVENTS = {"api_error", "api_unreachable", "js_error"}

# Where visitors came from: referrer host (or utm_source) → label. AI assistants first.
AI_SOURCES = [
    ("ChatGPT", ("chatgpt.com", "chat.openai.com", "openai.com", "chatgpt")),
    ("Perplexity", ("perplexity.ai", "perplexity")),
    ("Claude", ("claude.ai", "anthropic.com", "claude")),
    ("Gemini", ("gemini.google.com", "bard.google.com", "gemini")),
    ("Copilot", ("copilot.microsoft.com", "copilot")),
    ("DeepSeek", ("deepseek.com", "chat.deepseek.com", "deepseek")),
    ("Meta AI", ("meta.ai",)),
    ("Grok", ("grok.com", "x.ai", "grok")),
    ("Poe", ("poe.com",)),
    ("You.com", ("you.com",)),
]
OTHER_SOURCES = [
    ("Google", ("google.",)), ("Instagram", ("instagram.com", "l.instagram.com", "instagram")),
    ("Facebook", ("facebook.com", "fb.com", "l.facebook.com", "facebook")), ("YouTube", ("youtube.com", "youtu.be", "youtube")),
    ("WhatsApp", ("whatsapp.com", "wa.me", "whatsapp")), ("X / Twitter", ("t.co", "twitter.com", "x.com", "twitter")),
    ("LinkedIn", ("linkedin.com", "lnkd.in", "linkedin")), ("Bing", ("bing.com",)), ("TikTok", ("tiktok.com", "tiktok")),
    ("Reddit", ("reddit.com", "reddit")),
]


def traffic_source(props: Dict[str, Any]) -> tuple:
    """(label, is_ai) for an app_open event's referrer / utm_source."""
    utm = str(props.get("utm_source") or "").lower().strip()
    ref = str(props.get("referrer") or "").lower().strip()
    for label, keys in AI_SOURCES:
        if any(k == utm or (("." in k) and (ref == k or ref.endswith("." + k))) for k in keys):
            return label, True
    for label, keys in OTHER_SOURCES:
        if any(k == utm or (("." in k) and (k in ref)) for k in keys):
            return label, False
    if utm:
        return utm[:30], False
    if ref and "reeldirector" not in ref:
        return ref[:40], False
    return "Direct / app", False

# ---------------- server-side buffer (flushed by server.py) ----------------
_buffer: List[Dict[str, Any]] = []
_lock = threading.Lock()


def record(name: str, *, props: Optional[Dict[str, Any]] = None, ms: Optional[float] = None,
           ok: Optional[bool] = None, user_id: Optional[str] = None) -> None:
    """Queue a server event. Safe from any thread; never raises."""
    try:
        row = {
            "at": datetime.now(timezone.utc).isoformat(), "name": name, "platform": "server",
            "session_id": "server", "user_id": user_id, "props": props or {},
            "ms": int(ms) if ms is not None else None, "ok": ok,
        }
        with _lock:
            if len(_buffer) < 5000:
                _buffer.append(row)
    except Exception:
        pass


def take_buffer() -> List[Dict[str, Any]]:
    with _lock:
        rows = _buffer[:]
        _buffer.clear()
    return rows


def clean_client_events(events: Iterable[Any], *, user_id: str, session_id: str, platform: str,
                        now: Optional[datetime] = None) -> List[Dict[str, Any]]:
    """Validate events sent by the app. Times older than a day or in the future are clamped."""
    import json

    now = now or datetime.now(timezone.utc)
    platform = platform if platform in {"web", "ios", "android"} else "web"
    session_id = re.sub(r"[^A-Za-z0-9_-]", "", str(session_id or ""))[:40] or "unknown"
    rows = []
    for event in list(events)[:25]:
        if not isinstance(event, dict) or not NAME_RE.match(str(event.get("name") or "")):
            continue
        if event.get("name") in SERVER_ONLY_EVENTS:
            continue
        at = _parse_time(event.get("at")) or now
        if at > now or at < now - timedelta(days=1):
            at = now
        props = event.get("props") if isinstance(event.get("props"), dict) else {}
        if len(json.dumps(props, default=str)) > MAX_PROPS_CHARS:
            props = {"truncated": True}
        ms = event.get("ms")
        rows.append({
            "at": at.isoformat(), "name": event["name"], "platform": platform, "session_id": session_id,
            "user_id": user_id, "props": props,
            "ms": int(ms) if isinstance(ms, (int, float)) and 0 <= ms < 3_600_000 else None,
            "ok": event.get("ok") if isinstance(event.get("ok"), bool) else None,
        })
    return rows


# ---------------- aggregation ----------------
def _parse_time(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if not value:
        return None
    try:
        text = str(value).replace("Z", "+00:00")
        parsed = datetime.fromisoformat(text)
    except ValueError:
        try:  # Postgres can send fractional seconds with odd precision
            parsed = datetime.fromisoformat(re.sub(r"\.(\d+)", lambda m: "." + m.group(1)[:6].ljust(6, "0"), text))
        except ValueError:
            return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def percentile(values: List[float], q: float) -> Optional[int]:
    values = sorted(v for v in values if v is not None)
    if not values:
        return None
    index = min(len(values) - 1, max(0, int(round(q * (len(values) - 1)))))
    return int(round(values[index]))


def _screen_path(path: Any) -> str:
    path = str(path or "/")
    path = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", ":id", path)
    return path[:60] or "/"


def _day(at: datetime) -> str:
    return at.date().isoformat()


def build_report(*, events: List[Dict[str, Any]], users: List[Dict[str, Any]], projects: List[Dict[str, Any]],
                 jobs: List[Dict[str, Any]], days: int, now: Optional[datetime] = None,
                 server_started_at: Optional[datetime] = None) -> Dict[str, Any]:
    now = now or datetime.now(timezone.utc)
    start = now - timedelta(days=days)
    for row in events:
        row["_at"] = _parse_time(row.get("at")) or now
    window = [e for e in events if e["_at"] >= start]
    client = [e for e in window if e.get("platform") != "server"]
    server = [e for e in window if e.get("platform") == "server"]
    signups = {str(u["id"]): _parse_time(u.get("created_at")) for u in users if u.get("id")}

    # ---- overview ----
    active_users = {e["user_id"] for e in client if e.get("user_id")}
    sessions = {e.get("session_id") for e in client if e.get("session_id")}
    new_users = [uid for uid, at in signups.items() if at and at >= start]
    window_projects = [p for p in projects if (_parse_time(p.get("created_at")) or start) >= start]
    window_jobs = [j for j in jobs if (_parse_time(j.get("created_at")) or start) >= start]
    overview = {
        "total_users": len(signups), "new_users": len(new_users), "active_users": len(active_users),
        "sessions": len(sessions), "projects_created": len(window_projects),
        "exports_completed": sum(1 for j in window_jobs if j.get("status") == "completed"),
        "exports_failed": sum(1 for j in window_jobs if j.get("status") == "failed"),
    }

    # ---- realtime ----
    recent_cut = now - timedelta(minutes=REALTIME_MINUTES)
    recent = [e for e in client if e["_at"] >= recent_cut]
    last_screen: Dict[str, str] = {}
    for e in sorted(recent, key=lambda e: e["_at"]):
        if e.get("name") == "screen":
            last_screen[e.get("session_id") or "?"] = _screen_path((e.get("props") or {}).get("path"))
    realtime = {
        "active_now": len({e.get("session_id") for e in recent}),
        "users_now": len({e.get("user_id") for e in recent if e.get("user_id")}),
        "screens": Counter(last_screen.values()).most_common(8),
        "feed": [
            {"at": e["_at"].isoformat(), "name": e.get("name"), "platform": e.get("platform"),
             "detail": _detail(e)}
            for e in sorted(client, key=lambda e: e["_at"], reverse=True)[:25]
        ],
    }

    # ---- visitors (per day) ----
    day_keys = [(start + timedelta(days=i + 1)).date().isoformat() for i in range(days)]
    active_by_day: Dict[str, set] = defaultdict(set)
    for e in client:
        if e.get("user_id"):
            active_by_day[_day(e["_at"])].add(e["user_id"])
    signups_by_day = Counter(_day(at) for at in signups.values() if at and at >= start)
    platform_users: Dict[str, set] = defaultdict(set)
    for e in client:
        platform_users[e.get("platform") or "web"].add(e.get("user_id") or e.get("session_id"))
    screens = Counter(_screen_path((e.get("props") or {}).get("path")) for e in client if e.get("name") == "screen")
    visitors = {
        "days": [{"day": d, "active": len(active_by_day.get(d, ())), "signups": signups_by_day.get(d, 0)} for d in day_keys],
        "platforms": {k: len(v) for k, v in sorted(platform_users.items())},
        "top_screens": screens.most_common(10),
    }

    # ---- funnel ----
    reached: Dict[str, set] = defaultdict(set)
    for e in client:
        if e.get("user_id"):
            reached[e.get("name")].add(e["user_id"])
    for p in window_projects:
        if p.get("user_id"):
            reached["project_created"].add(str(p["user_id"]))
    for j in window_jobs:
        if j.get("status") == "completed" and j.get("user_id"):
            reached["export_completed"].add(str(j["user_id"]))
    steps = []
    for label, names in FUNNEL:
        users_here = set().union(*(reached.get(n, set()) for n in names))
        steps.append({"label": label, "users": len(users_here)})
    first = steps[0]["users"] or 1
    for step in steps:
        step["percent"] = round(100 * step["users"] / first)

    # ---- retention: weekly cohorts by signup week ----
    activity_days: Dict[str, set] = defaultdict(set)
    for e in events:
        if e.get("user_id") and e.get("platform") != "server":
            activity_days[e["user_id"]].add(e["_at"])
    cohorts = []
    this_week = now - timedelta(days=now.weekday())
    this_week = this_week.replace(hour=0, minute=0, second=0, microsecond=0)
    for back in range(5, -1, -1):
        week_start = this_week - timedelta(weeks=back)
        members = [uid for uid, at in signups.items() if at and week_start <= at < week_start + timedelta(weeks=1)]
        weeks = []
        for k in range(1, back + 1):
            lo, hi = week_start + timedelta(weeks=k), week_start + timedelta(weeks=k + 1)
            kept = sum(1 for uid in members if any(lo <= t < hi for t in activity_days.get(uid, ())))
            weeks.append(round(100 * kept / len(members)) if members else None)
        cohorts.append({"week": week_start.date().isoformat(), "users": len(members), "weeks": weeks})

    # ---- events ----
    event_counts = Counter(e.get("name") for e in client).most_common(30)

    # ---- health: errors ----
    failures = [e for e in client if e.get("name") in ERROR_EVENTS or str(e.get("name")).endswith("_failed")]
    ai_failures = [e for e in server if e.get("name") == "ai_call" and e.get("ok") is False]
    failed_jobs = [j for j in window_jobs if j.get("status") == "failed"]
    errors = {
        "total": len(failures) + len(ai_failures) + len(failed_jobs),
        "by_kind": Counter(
            [_error_kind(e) for e in failures] + [f"AI {(e.get('props') or {}).get('task', '?')} failed" for e in ai_failures]
            + ["Export failed"] * len(failed_jobs)
        ).most_common(12),
        "recent": [
            {"at": e["_at"].isoformat(), "kind": _error_kind(e), "detail": _detail(e), "platform": e.get("platform")}
            for e in sorted(failures + ai_failures, key=lambda e: e["_at"], reverse=True)[:20]
        ] + [
            {"at": str(j.get("updated_at") or j.get("created_at")), "kind": "Export failed",
             "detail": str(j.get("error") or "")[:160], "platform": "server"}
            for j in failed_jobs[:5]
        ],
    }

    # ---- health: performance ----
    ai_by_task: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for e in server:
        if e.get("name") == "ai_call":
            ai_by_task[str((e.get("props") or {}).get("task") or "other")].append(e)
    ai_perf = sorted([
        {"task": task, "calls": len(rows),
         "p50_ms": percentile([r["ms"] for r in rows if r.get("ms") is not None and r.get("ok") is not False], 0.5),
         "p95_ms": percentile([r["ms"] for r in rows if r.get("ms") is not None and r.get("ok") is not False], 0.95),
         "fail_rate": round(100 * sum(1 for r in rows if r.get("ok") is False) / len(rows))}
        for task, rows in ai_by_task.items()
    ], key=lambda row: -row["calls"])
    export_seconds = [
        (_parse_time(j.get("updated_at")) - _parse_time(j.get("created_at"))).total_seconds()
        for j in window_jobs if j.get("status") == "completed" and _parse_time(j.get("updated_at")) and _parse_time(j.get("created_at"))
    ]
    load_ms = [e["ms"] for e in client if e.get("name") == "app_open" and e.get("ms") is not None]
    performance = {
        "app_load_p50_ms": percentile(load_ms, 0.5), "app_load_p95_ms": percentile(load_ms, 0.95),
        "export_p50_s": percentile(export_seconds, 0.5), "export_p95_s": percentile(export_seconds, 0.95),
        "ai": ai_perf,
    }

    # ---- health: uptime ----
    unreachable = Counter(_day(e["_at"]) for e in client if e.get("name") == "api_unreachable")
    uptime = {
        "server_started_at": server_started_at.isoformat() if server_started_at else None,
        "uptime_minutes": int((now - server_started_at).total_seconds() // 60) if server_started_at else None,
        "restarts": sum(1 for e in server if e.get("name") == "server_start"),
        "unreachable_by_day": [{"day": d, "count": unreachable.get(d, 0)} for d in day_keys],
    }

    # ---- AI usage ----
    tokens_in = tokens_out = 0
    by_model: Dict[str, Dict[str, int]] = defaultdict(lambda: {"calls": 0, "in": 0, "out": 0})
    for e in server:
        if e.get("name") != "ai_call" or e.get("ok") is False:
            continue
        props = e.get("props") or {}
        model = str(props.get("model") or "unknown")
        t_in, t_out = int(props.get("in") or 0), int(props.get("out") or 0)
        tokens_in += t_in
        tokens_out += t_out
        by_model[model]["calls"] += 1
        by_model[model]["in"] += t_in
        by_model[model]["out"] += t_out
    cost = None
    models = []
    for model, row in sorted(by_model.items(), key=lambda item: -item[1]["calls"]):
        price = model_price(model)
        model_cost = round(row["in"] / 1e6 * price[0] + row["out"] / 1e6 * price[1], 2) if price else None
        if model_cost is not None:
            cost = round((cost or 0) + model_cost, 2)
        models.append({"model": model, **row, "cost_usd": model_cost})
    ai_usage = {"calls": sum(r["calls"] for r in by_model.values()), "tokens_in": tokens_in,
                "tokens_out": tokens_out, "cost_usd": cost, "models": models}

    # ---- traffic sources and AI traffic (visits = app opens) ----
    source_counts: Counter = Counter()
    ai_counts: Counter = Counter()
    ai_by_day: Counter = Counter()
    for e in client:
        if e.get("name") != "app_open":
            continue
        label, is_ai = traffic_source(e.get("props") or {})
        source_counts[label] += 1
        if is_ai:
            ai_counts[label] += 1
            ai_by_day[_day(e["_at"])] += 1
    visits = sum(source_counts.values())
    traffic = {
        "visits": visits, "sources": source_counts.most_common(12),
        "ai_visits": sum(ai_counts.values()),
        "ai_share": round(100 * sum(ai_counts.values()) / visits) if visits else 0,
        "ai_sources": ai_counts.most_common(),
        "ai_days": [{"day": d, "visits": ai_by_day.get(d, 0)} for d in day_keys],
    }

    # ---- revenue: plans now; payments once a provider records `payment` events ----
    plans = Counter(str(u.get("plan") or "free") for u in users)
    payments = [e for e in server if e.get("name") == "payment" and e.get("ok") is not False]
    by_currency: Dict[str, float] = defaultdict(float)
    revenue_days: Dict[str, float] = defaultdict(float)
    payers = set()
    for e in payments:
        props = e.get("props") or {}
        try:
            amount = float(props.get("amount") or 0)
        except (TypeError, ValueError):
            continue
        currency = str(props.get("currency") or "INR").upper()
        by_currency[currency] += amount
        if currency == "INR":
            revenue_days[_day(e["_at"])] += amount
        if e.get("user_id"):
            payers.add(e["user_id"])
    revenue = {
        "payments_enabled": bool(os.environ.get("PAYMENTS_PROVIDER")),
        "plans": sorted(plans.items(), key=lambda kv: -kv[1]),
        "paid_users": sum(v for k, v in plans.items() if k != "free"),
        "totals": {k: round(v, 2) for k, v in by_currency.items()},
        "payments": len(payments), "paying_users": len(payers),
        "days": [{"day": d, "amount": round(revenue_days.get(d, 0), 2)} for d in day_keys],
    }

    # ---- alerts ----
    alert_rows = [
        {"at": e["_at"].isoformat(), **{k: (e.get("props") or {}).get(k) for k in ("kind", "level", "title", "detail", "sent")}}
        for e in sorted((e for e in events if e.get("name") == "alert" and e.get("platform") == "server"),
                        key=lambda e: e["_at"], reverse=True)[:50]
    ]

    return {
        "traffic": traffic, "revenue": revenue, "alerts": alert_rows,
        "days": days, "generated_at": now.isoformat(), "overview": overview, "realtime": realtime,
        "visitors": visitors, "funnel": steps, "retention": cohorts, "events": event_counts,
        "health": {"errors": errors, "performance": performance, "uptime": uptime}, "ai_usage": ai_usage,
    }


def model_price(model: str) -> Optional[tuple]:
    """USD per million input/output tokens, from env AI_PRICE_<MODEL> = "in,out"
    (e.g. AI_PRICE_CLAUDE_HAIKU_5_5="1,5"). None when not set: the dashboard then
    shows tokens only rather than a guessed cost."""
    key = "AI_PRICE_" + re.sub(r"[^A-Z0-9]+", "_", model.upper()).strip("_")
    raw = os.environ.get(key, "")
    try:
        a, b = (float(x) for x in raw.split(","))
        return a, b
    except ValueError:
        return None


def _error_kind(e: Dict[str, Any]) -> str:
    name = str(e.get("name") or "")
    props = e.get("props") or {}
    if name == "api_error":
        return f"API {props.get('status', '?')} {props.get('path', '')}".strip()
    if name == "api_unreachable":
        return "Server unreachable"
    if name == "js_error":
        return "App crash/error"
    if name == "ai_call":
        return f"AI {props.get('task', '?')} failed"
    return name.replace("_failed", " failed").replace("_", " ").capitalize()


def _detail(e: Dict[str, Any]) -> str:
    props = e.get("props") or {}
    for key in ("message", "path", "task", "error", "status"):
        if props.get(key):
            return str(props[key])[:160]
    return f"{e['ms']} ms" if e.get("ms") is not None else ""
