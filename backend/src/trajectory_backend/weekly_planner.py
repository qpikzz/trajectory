from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from itertools import pairwise

RULES = tuple(f"PLAN-H{number:02}" for number in range(1, 8))


@dataclass(frozen=True)
class Span:
    start: datetime
    end: datetime

    def overlaps(self, other: Span) -> bool:
        return self.start < other.end and other.start < self.end


@dataclass(frozen=True)
class Day:
    date: date
    daytime: Span
    rests: tuple[Span, ...]
    capacity: int


@dataclass(frozen=True)
class Work:
    id: str
    subject_id: str
    title: str
    minutes: int
    priority: float
    due: datetime | None = None


@dataclass(frozen=True)
class Block:
    work: Work
    day: date
    period: Span


def subtract(windows: list[Span], occupied: Span) -> list[Span]:
    result = []
    for window in windows:
        if not window.overlaps(occupied):
            result.append(window)
            continue
        if window.start < occupied.start:
            result.append(Span(window.start, occupied.start))
        if occupied.end < window.end:
            result.append(Span(occupied.end, window.end))
    return result


def build_week(
    days: list[Day], busy: list[Span], work: list[Work], break_minutes: int,
    pinned: tuple[Block, ...] = (),
) -> tuple[list[Block], list[Work]]:
    pause = timedelta(minutes=break_minutes)
    windows = {day.date: [day.daytime] for day in days}
    remaining = {day.date: day.capacity for day in days}
    for day in days:
        for occupied in (*busy, *day.rests):
            windows[day.date] = subtract(windows[day.date], occupied)
    for block in pinned:
        if block.day in windows:
            windows[block.day] = subtract(windows[block.day], Span(block.period.start - pause, block.period.end + pause))
            remaining[block.day] -= block.work.minutes

    placed = list(pinned)
    backlog = []
    pinned_ids = {block.work.id for block in pinned}
    candidates = sorted(work, key=lambda item: (-item.priority, item.due is None, item.due, item.id))
    for item in candidates:
        if item.id in pinned_ids:
            continue
        duration = timedelta(minutes=item.minutes)
        for day in days:
            if remaining[day.date] < item.minutes:
                continue
            start = next(
                (window.start for window in windows[day.date]
                 if window.start + duration <= window.end and (item.due is None or window.start + duration <= item.due)),
                None,
            )
            if start is None:
                continue
            period = Span(start, start + duration)
            placed.append(Block(item, day.date, period))
            remaining[day.date] -= item.minutes
            windows[day.date] = subtract(windows[day.date], Span(start - pause, period.end + pause))
            break
        else:
            backlog.append(item)
    return sorted(placed, key=lambda block: (block.period.start, block.work.id)), backlog


def validate_week(
    days: list[Day], busy: list[Span], blocks: list[Block], work: list[Work], break_minutes: int,
    light_day_max: int, pinned: tuple[Block, ...] = (),
) -> list[str]:
    failed = set()
    by_day = {day.date: day for day in days}
    daily: dict[date, list[Block]] = defaultdict(list)
    known = {item.id: item for item in work}
    ids = set()
    for block in blocks:
        period, item = block.period, block.work
        if period.start.utcoffset() is None or period.end.utcoffset() is None:
            failed.add("PLAN-H01")
            continue
        if item.minutes <= 0 or period.end - period.start != timedelta(minutes=item.minutes):
            failed.add("PLAN-H01")
        if item.id in ids or known.get(item.id) != item:
            failed.add("PLAN-H07")
        ids.add(item.id)
        day = by_day.get(block.day)
        if day is None or any(period.overlaps(span) for span in busy) or (item.due and period.end > item.due):
            failed.add("PLAN-H02")
        if day is None:
            continue
        if period.start < day.daytime.start or period.end > day.daytime.end or any(period.overlaps(span) for span in day.rests):
            failed.add("PLAN-H04")
        daily[block.day].append(block)

    if any(sum(block.work.minutes for block in daily[day.date]) > day.capacity for day in days):
        failed.add("PLAN-H03")
    pause = timedelta(minutes=break_minutes)
    if days and all(sum(block.work.minutes for block in daily[day.date]) > light_day_max for day in days):
        failed.add("PLAN-H05")
    for same_day in daily.values():
        ordered = sorted(same_day, key=lambda block: block.period.start)
        for first, second in pairwise(ordered):
            if first.period.overlaps(second.period):
                failed.add("PLAN-H02")
            if second.period.start - first.period.end < pause:
                failed.add("PLAN-H05")
    if any(block not in blocks for block in pinned):
        failed.add("PLAN-H06")
    return sorted(failed)
