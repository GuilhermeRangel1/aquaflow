"""Kiosk mode: short analysis windows must score a use exactly like a five-minute window."""

import asyncio
import sys
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest

ML = Path(__file__).resolve().parents[1]
if str(ML) not in sys.path:
    sys.path.insert(0, str(ML))

from inference_worker import _aggregate_window, analysis_window_seconds

BOUNDARY = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)


class _FakeConnection:
    def __init__(self, history: list[dict]) -> None:
        self.history = history

    async def fetch(self, *_args: object) -> list[dict]:
        return self.history


def _sample(offset_seconds: int, volume: str) -> dict:
    return {
        "recorded_at": BOUNDARY + timedelta(seconds=offset_seconds),
        "cumulative_volume_liters": Decimal(volume),
        "quality": "valid",
    }


def _features(window_seconds: int, jet_liters: str, jet_end: int) -> dict:
    """Readings every 5 s; one use of `jet_liters` ends at `jet_end` seconds."""
    def volume(offset: int) -> str:
        return str(Decimal("100") + (Decimal(jet_liters) if offset >= jet_end else 0))

    history = [_sample(offset, volume(offset)) for offset in range(-5, window_seconds - 5, 5)]
    last = _sample(window_seconds - 1, volume(window_seconds - 1))
    reading = {
        **last,
        "device_id": "device",
        "expected_interval_seconds": 5,
        "window_start": BOUNDARY,
        "timezone": "America/Sao_Paulo",
    }
    features, reason = asyncio.run(
        _aggregate_window(_FakeConnection(history), reading, window_seconds)
    )
    assert reason is None and features is not None
    return features


@pytest.mark.parametrize(
    ("jet_liters", "jet_end"),
    [("0", 0), ("0.4", 40), ("1.67", 60), ("5", 120), ("12.5", 145)],
)
def test_use_inside_a_kiosk_window_matches_the_regular_window(
    jet_liters: str, jet_end: int
) -> None:
    regular = _features(300, jet_liters, jet_end)
    kiosk = _features(150, jet_liters, jet_end)
    for name in ("volume_delta_liters", "elapsed_minutes", "flow_rate_liters_minute"):
        assert kiosk[name] == pytest.approx(regular[name], abs=1e-6), name


def test_regular_window_is_unchanged_by_kiosk_support() -> None:
    features = _features(300, "1.67", 60)
    assert features["volume_delta_liters"] == pytest.approx(1.67)
    assert features["elapsed_minutes"] == pytest.approx(304 / 60, abs=1e-6)


def test_window_setting_accepts_only_divisors_of_five_minutes() -> None:
    assert analysis_window_seconds("300") == 300
    assert analysis_window_seconds("150") == 150
    assert analysis_window_seconds("60") == 60
    for invalid in ("200", "30", "600", "0"):
        with pytest.raises(ValueError):
            analysis_window_seconds(invalid)
