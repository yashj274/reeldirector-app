import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import analytics  # noqa: E402

NOW = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)


def ev(name, minutes_ago, user="u1", session="s1", platform="web", **extra):
    return {"at": (NOW - timedelta(minutes=minutes_ago)).isoformat(), "name": name, "user_id": user,
            "session_id": session, "platform": platform, "props": extra.pop("props", {}), **extra}


def test_clean_client_events_validates_and_clamps():
    rows = analytics.clean_client_events(
        [{"name": "screen", "props": {"path": "/x"}}, {"name": "Bad Name"}, {"name": "app_open", "ms": 900,
          "at": (NOW + timedelta(hours=1)).isoformat()}, "junk", {"name": "big", "props": {"x": "y" * 5000}}],
        user_id="u1", session_id="abc$%", platform="ios", now=NOW)
    assert [r["name"] for r in rows] == ["screen", "app_open", "big"]
    assert rows[1]["at"] == NOW.isoformat() and rows[1]["ms"] == 900
    assert rows[0]["session_id"] == "abc" and rows[0]["platform"] == "ios"
    assert rows[2]["props"] == {"truncated": True}


def test_report_covers_dashboard_sections():
    events = [
        ev("app_open", 2, ms=1200),
        ev("screen", 2, props={"path": "/project/0b0c7e8e-1111-2222-3333-444455556666/editor"}),
        ev("scan_completed", 60), ev("storyboard_completed", 59), ev("recording_completed", 50),
        ev("editor_opened", 40), ev("api_error", 30, props={"status": 502, "path": "/clips/quality"}),
        ev("app_open", 3000, user="u2", session="s2", platform="android", ms=3000),
        {"at": (NOW - timedelta(minutes=10)).isoformat(), "name": "ai_call", "platform": "server", "session_id": "server",
         "user_id": None, "ms": 2000, "ok": True, "props": {"task": "director", "model": "claude-haiku-5-5", "in": 1000, "out": 50}},
        {"at": (NOW - timedelta(minutes=9)).isoformat(), "name": "ai_call", "platform": "server", "session_id": "server",
         "user_id": None, "ms": 9000, "ok": False, "props": {"task": "scan"}},
    ]
    users = [{"id": "u1", "created_at": (NOW - timedelta(days=2)).isoformat()},
             {"id": "u2", "created_at": (NOW - timedelta(days=20)).isoformat()}]
    projects = [{"id": "p1", "user_id": "u1", "created_at": (NOW - timedelta(hours=2)).isoformat()}]
    jobs = [{"id": "j1", "user_id": "u1", "status": "completed", "created_at": (NOW - timedelta(minutes=30)).isoformat(),
             "updated_at": (NOW - timedelta(minutes=28)).isoformat()},
            {"id": "j2", "user_id": "u1", "status": "failed", "error": "ffmpeg crashed",
             "created_at": (NOW - timedelta(minutes=20)).isoformat(), "updated_at": (NOW - timedelta(minutes=19)).isoformat()}]
    os.environ["AI_PRICE_CLAUDE_HAIKU_5_5"] = "1,5"
    report = analytics.build_report(events=events, users=users, projects=projects, jobs=jobs, days=7, now=NOW,
                                    server_started_at=NOW - timedelta(hours=1))
    o = report["overview"]
    assert (o["total_users"], o["new_users"], o["active_users"], o["projects_created"], o["exports_completed"], o["exports_failed"]) == (2, 1, 2, 1, 1, 1)
    assert report["realtime"]["active_now"] == 1
    assert report["realtime"]["screens"] == [("/project/:id/editor", 1)]
    assert [s["users"] for s in report["funnel"]] == [2, 1, 1, 1, 1, 1, 1]
    assert report["health"]["errors"]["total"] == 3
    perf = report["health"]["performance"]
    assert perf["app_load_p50_ms"] == 1200 and perf["export_p50_s"] == 120
    assert {row["task"]: row["fail_rate"] for row in perf["ai"]} == {"director": 0, "scan": 100}
    assert report["ai_usage"]["cost_usd"] == round(1000 / 1e6 * 1 + 50 / 1e6 * 5, 2)
    assert report["health"]["uptime"]["uptime_minutes"] == 60
    assert len(report["retention"]) == 6 and report["visitors"]["platforms"] == {"android": 1, "web": 1}


def test_unpriced_model_shows_tokens_only():
    assert analytics.model_price("some-unknown-model") is None


def test_traffic_sources_classify_ai_assistants():
    assert analytics.traffic_source({"referrer": "chatgpt.com"}) == ("ChatGPT", True)
    assert analytics.traffic_source({"utm_source": "perplexity"}) == ("Perplexity", True)
    assert analytics.traffic_source({"referrer": "www.google.co.in"}) == ("Google", False)
    assert analytics.traffic_source({"referrer": "l.instagram.com"}) == ("Instagram", False)
    assert analytics.traffic_source({}) == ("Direct / app", False)
    report = analytics.build_report(
        events=[ev("app_open", 5, props={"referrer": "chatgpt.com"}), ev("app_open", 6, session="s2", props={})],
        users=[{"id": "u1", "created_at": NOW.isoformat(), "plan": "pro"}, {"id": "u2", "created_at": NOW.isoformat()}],
        projects=[], jobs=[], days=7, now=NOW)
    assert report["traffic"]["ai_visits"] == 1 and report["traffic"]["ai_share"] == 50
    assert dict(report["revenue"]["plans"]) == {"pro": 1, "free": 1} and report["revenue"]["paid_users"] == 1


def test_alert_rules_and_quiet_period():
    import alerts

    def at(row, minutes):
        row["_at"] = NOW - timedelta(minutes=minutes)
        return row

    errors = [at(ev("api_error", 1), 1) for _ in range(alerts.ERROR_SPIKE)]
    ai = [at({"name": "ai_call", "platform": "server", "ok": i < 2, "props": {"task": "scan"}}, 2) for i in range(6)]
    unreachable = [at(ev("api_unreachable", 1, session=f"s{i}"), 1) for i in range(alerts.UNREACHABLE_SESSIONS)]
    found = alerts.evaluate(errors + ai + unreachable, [{"id": "j9", "error": "boom"}], NOW, [])
    kinds = {a["kind"] for a in found}
    assert {"error_spike", "ai_failing", "server_unreachable", "export_failed:j9"} <= kinds
    recent = [{"_at": NOW - timedelta(minutes=10), "props": {"kind": "error_spike"}},
              {"_at": NOW - timedelta(days=2), "props": {"kind": "export_failed:j9"}}]
    again = {a["kind"] for a in alerts.evaluate(errors, [{"id": "j9"}], NOW, recent)}
    assert "error_spike" not in again and "export_failed:j9" not in again
    assert alerts.evaluate([at(ev("screen", 1), 1)], [], NOW, []) == []
