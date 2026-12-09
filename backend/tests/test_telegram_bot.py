import os
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import analytics  # noqa: E402
import telegram_bot  # noqa: E402

NOW = datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)


def _report(days):
    events = [
        {"at": (NOW - timedelta(minutes=2)).isoformat(), "name": "screen", "user_id": "u1", "session_id": "s1",
         "platform": "web", "props": {"path": "/project/abc/camera"}},
        {"at": (NOW - timedelta(minutes=30)).isoformat(), "name": "api_error", "user_id": "u1", "session_id": "s1",
         "platform": "web", "props": {"status": 502, "path": "/scan"}},
        {"at": (NOW - timedelta(minutes=20)).isoformat(), "name": "ai_call", "platform": "server", "session_id": "server",
         "ms": 1500, "ok": True, "props": {"task": "director", "model": "claude-haiku-5-5", "in": 900, "out": 40}},
    ]
    return analytics.build_report(events=events, users=[{"id": "u1", "created_at": NOW.isoformat()}], projects=[],
                                  jobs=[], days=days, now=NOW, server_started_at=NOW - timedelta(minutes=90))


def test_only_the_owner_is_answered(monkeypatch):
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:abc")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "42")
    assert telegram_bot.parse_update({"message": {"chat": {"id": 42}, "text": " /status "}}) == {"chat_id": "42", "text": "/status"}
    assert telegram_bot.parse_update({"message": {"chat": {"id": 7}, "text": "/status"}}) is None
    assert telegram_bot.parse_update({"edited_message": {}}) is None
    assert telegram_bot.command_of("/status@reel_bot now") == "status"
    assert telegram_bot.command_of("how many users?") is None
    assert telegram_bot.command_of("/nope") == "unknown"
    assert len(telegram_bot.webhook_secret()) == 48


def test_command_replies_use_the_report():
    day, week = _report(1), _report(7)
    status = telegram_bot.reply_for_command("status", day, week)
    assert "Server is up (for 1h 30m)" in status and "In the app now: 1" in status and "Errors in the last 24h: 1" in status
    assert "Active users: 1" in telegram_bot.reply_for_command("week", day, week)
    assert "/project/abc/camera" in telegram_bot.reply_for_command("live", day, week)
    assert "API 502 /scan" in telegram_bot.reply_for_command("errors", day, week)
    assert "director: 1 calls, typical 1.5s" in telegram_bot.reply_for_command("ai", day, week)
    assert "/status" in telegram_bot.reply_for_command("help", day, week)
    assert '"overview"' in telegram_bot.compact_report(week)
