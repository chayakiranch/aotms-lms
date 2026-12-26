"""Admin Dashboard analytics, reporting, pending actions, global search, and platform health APIs."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from threading import Lock
from time import monotonic
from typing import Literal
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from accounts import ACCOUNT_NAME
from courses import publication_data
from lesson_videos import video_directory
from payments import test_enabled

RangePreset = Literal["today", "7d", "30d", "custom"]
ActivityKind = Literal["all", "registration", "enrollment", "completion", "purchase", "certificate"]


@dataclass(frozen=True)
class DashboardPeriod:
    preset: RangePreset
    start_date: date
    end_date: date
    prev_start_date: date
    prev_end_date: date
    start_dt: datetime
    end_dt: datetime
    prev_start_dt: datetime
    prev_end_dt: datetime
    today_date: date
    today_dt: datetime
    tomorrow_dt: datetime
    yesterday_dt: datetime
    span_days: int
    granularity: Literal["hour", "day", "week", "month"]


def resolve_period(
    range_key: RangePreset = "30d",
    start: date | None = None,
    end: date | None = None,
    *,
    now_utc: datetime | None = None,
    tz_name: str = "UTC",
) -> DashboardPeriod:
    """Resolve preset or custom date filters into UTC bounds and previous equivalent period."""
    try:
        tz = ZoneInfo(tz_name) if tz_name and tz_name != "UTC" else timezone.utc
    except ZoneInfoNotFoundError:
        tz = timezone.utc
    now = (now_utc or datetime.now(timezone.utc)).astimezone(tz)
    today = now.date()

    if range_key == "today":
        start_date = end_date = today
    elif range_key == "7d":
        end_date = today
        start_date = today - timedelta(days=6)
    elif range_key == "30d":
        end_date = today
        start_date = today - timedelta(days=29)
    else:
        if start is None or end is None:
            raise HTTPException(422, "Select both start and end dates for a custom range.")
        if start > end:
            raise HTTPException(422, "Start date must be on or before end date.")
        if (end - start).days > 365:
            raise HTTPException(422, "Custom date range cannot exceed 366 days.")
        start_date, end_date = start, end

    span_days = (end_date - start_date).days + 1
    prev_end_date = start_date - timedelta(days=1)
    prev_start_date = start_date - timedelta(days=span_days)

    start_dt = datetime(start_date.year, start_date.month, start_date.day, tzinfo=tz).astimezone(timezone.utc)
    end_dt = (datetime(end_date.year, end_date.month, end_date.day, tzinfo=tz) + timedelta(days=1)).astimezone(timezone.utc)
    prev_start_dt = start_dt - timedelta(days=span_days)
    prev_end_dt = start_dt

    today_dt = datetime(today.year, today.month, today.day, tzinfo=tz).astimezone(timezone.utc)
    tomorrow_dt = today_dt + timedelta(days=1)
    yesterday_dt = today_dt - timedelta(days=1)

    if span_days == 1:
        granularity: Literal["hour", "day", "week", "month"] = "hour"
    elif span_days <= 45:
        granularity = "day"
    elif span_days <= 180:
        granularity = "week"
    else:
        granularity = "month"

    return DashboardPeriod(
        preset=range_key,
        start_date=start_date,
        end_date=end_date,
        prev_start_date=prev_start_date,
        prev_end_date=prev_end_date,
        start_dt=start_dt,
        end_dt=end_dt,
        prev_start_dt=prev_start_dt,
        prev_end_dt=prev_end_dt,
        today_date=today,
        today_dt=today_dt,
        tomorrow_dt=tomorrow_dt,
        yesterday_dt=yesterday_dt,
        span_days=span_days,
        granularity=granularity,
    )


def pct_change(current: int | float, previous: int | float) -> float | None:
    """Return percentage delta against previous period, or None when prior baseline is 0 with growth."""
    if previous == 0:
        return 0.0 if current == 0 else None
    return round(((current - previous) / previous) * 100.0, 1)


def rate_percent(numerator: int, denominator: int) -> float | None:
    """Return percentage rounded to 1 decimal place, or None when denominator is zero."""
    if denominator <= 0:
        return None
    return round((numerator / denominator) * 100.0, 1)


_SCHEMA_LOCK = Lock()
_SCHEMA_PRESENT: dict[str, float] = {}
_SCHEMA_TTL = 30.0
_SCHEMA_NAMES = ("lms.learner_events", "lms.test_orders", "lms.assessment_attempts", "lms.community_reports")


def _schema_known(name: str) -> bool:
    with _SCHEMA_LOCK:
        return monotonic() - _SCHEMA_PRESENT.get(name, float("-inf")) < _SCHEMA_TTL


def _remember_schema(names) -> None:
    with _SCHEMA_LOCK:
        now = monotonic()
        for name in names:
            _SCHEMA_PRESENT[name] = now


def _has_tables(cursor) -> tuple[bool, bool, bool, bool]:
    if all(_schema_known(name) for name in _SCHEMA_NAMES):
        return True, True, True, True
    cursor.execute(
        """select to_regclass('lms.learner_events') is not null,
                  to_regclass('lms.test_orders') is not null,
                  to_regclass('lms.assessment_attempts') is not null,
                  to_regclass('lms.community_reports') is not null"""
    )
    row = cursor.fetchone()
    if not row or len(row) < 4:
        val = bool(row and row[0])
        return val, val, val, val
    flags = tuple(bool(value) for value in row[:4])
    _remember_schema(name for name, present in zip(_SCHEMA_NAMES, flags) if present)
    return flags


def _has_table(cursor, qualified_name: str) -> bool:
    if _schema_known(qualified_name):
        return True
    cursor.execute("select to_regclass(%s) is not null", (qualified_name,))
    row = cursor.fetchone()
    present = bool(row and row[0])
    if present:
        _remember_schema((qualified_name,))
    return present


_CACHE_LOCK = Lock()
_DASHBOARD_CACHE: dict[tuple, tuple[float, dict]] = {}
DASHBOARD_CACHE_TTL = 30.0
HEALTH_CACHE_TTL = 15.0


def clear_dashboard_cache(admin_id: str | None = None) -> None:
    """Clear in-memory dashboard read cache for one admin or all admins."""
    if admin_id is None:
        with _SCHEMA_LOCK:
            _SCHEMA_PRESENT.clear()
    with _CACHE_LOCK:
        if admin_id is None:
            _DASHBOARD_CACHE.clear()
        else:
            for key in [k for k in _DASHBOARD_CACHE if k[0] == admin_id]:
                _DASHBOARD_CACHE.pop(key, None)


def _cached_read(cache_key: tuple, ttl: float, force_refresh: bool, loader):
    if not force_refresh:
        now = monotonic()
        with _CACHE_LOCK:
            entry = _DASHBOARD_CACHE.get(cache_key)
            if entry and (now - entry[0]) < ttl:
                return entry[1]
    value = loader()
    with _CACHE_LOCK:
        _DASHBOARD_CACHE[cache_key] = (monotonic(), value)
    return value


def _period_payload(period: DashboardPeriod) -> dict:
    return {
        "range": period.preset,
        "startDate": period.start_date.isoformat(),
        "endDate": period.end_date.isoformat(),
        "previousStartDate": period.prev_start_date.isoformat(),
        "previousEndDate": period.prev_end_date.isoformat(),
        "days": period.span_days,
        "granularity": period.granularity,
        "timezone": "UTC",
    }


def _bucket_label(dt: datetime, granularity: str) -> str:
    if granularity == "hour":
        return dt.strftime("%H:%M")
    if granularity == "day":
        return dt.strftime("%b %d")
    if granularity == "week":
        return f"Wk {dt.strftime('%b %d')}"
    return dt.strftime("%b %Y")


def _daily_chart_period(period: DashboardPeriod) -> DashboardPeriod:
    """Seven daily buckets ending on the selected range's final date."""
    return resolve_period("custom", period.end_date - timedelta(days=6), period.end_date)


def _bucket_bounds_sql(granularity: str, start_dt: datetime, end_dt: datetime) -> tuple[str, tuple]:
    if granularity == "hour":
        step = "1 hour"
        series_start = start_dt.replace(tzinfo=None)
        series_end = (end_dt - timedelta(hours=1)).replace(tzinfo=None)
    elif granularity == "day":
        step = "1 day"
        series_start = start_dt.replace(tzinfo=None)
        series_end = (end_dt - timedelta(days=1)).replace(tzinfo=None)
    elif granularity == "week":
        step = "1 week"
        s_day = start_dt.date() - timedelta(days=start_dt.date().weekday())
        e_day = (end_dt - timedelta(days=1)).date()
        e_week = e_day - timedelta(days=e_day.weekday())
        series_start = datetime(s_day.year, s_day.month, s_day.day)
        series_end = datetime(e_week.year, e_week.month, e_week.day)
    else:
        step = "1 month"
        e_day = (end_dt - timedelta(days=1)).date()
        series_start = datetime(start_dt.year, start_dt.month, 1)
        series_end = datetime(e_day.year, e_day.month, 1)
    return step, (series_start, series_end)


def fetch_overview_data(cursor, admin_id: str, period: DashboardPeriod) -> dict:
    # FIX: USER-ROLES — learner metrics exclude every privileged account.
    has_events, has_orders, _, _ = _has_tables(cursor)

    active_cte = (
        """active_stats as (
            select
                count(distinct user_id) filter (where happened_at >= %s and happened_at < %s) as active_today,
                count(distinct user_id) filter (where happened_at >= %s and happened_at < %s) as active_yesterday
            from lms.learner_events
            where user_id <> %s::uuid and user_id not in (select user_id from lms.user_roles)
        )"""
        if has_events
        else """active_stats as (
            select
                count(*) filter (where last_sign_in_at >= %s and last_sign_in_at < %s) as active_today,
                count(*) filter (where last_sign_in_at >= %s and last_sign_in_at < %s) as active_yesterday
            from auth.users
            where id <> %s::uuid and id not in (select user_id from lms.user_roles) and deleted_at is null and email is not null
        )"""
    )
    orders_cte = (
        """order_stats as (
            select
                coalesce(sum(amount_minor) filter (where status in ('paid','refunded')
                    and paid_at >= %s and paid_at < %s), 0) as gross_cur,
                coalesce(sum(amount_minor) filter (where status = 'refunded'
                    and closed_at >= %s and closed_at < %s), 0) as refund_cur,
                coalesce(sum(amount_minor) filter (where status in ('paid','refunded')
                    and paid_at >= %s and paid_at < %s), 0) as gross_prev,
                coalesce(sum(amount_minor) filter (where status = 'refunded'
                    and closed_at >= %s and closed_at < %s), 0) as refund_prev,
                coalesce(sum(amount_minor) filter (where status = 'paid'), 0) as all_time_net_paid,
                count(*) filter (where status = 'paid' and refund_request_status = 'pending') as pending_refunds,
                coalesce(sum(amount_minor) filter (where status = 'paid' and refund_request_status = 'pending'), 0) as pending_refund_minor
            from lms.test_orders
        )"""
        if has_orders
        else """order_stats as (
            select 0::bigint as gross_cur, 0::bigint as refund_cur, 0::bigint as gross_prev,
                   0::bigint as refund_prev, 0::bigint as all_time_net_paid,
                   0::bigint as pending_refunds, 0::bigint as pending_refund_minor
        )"""
    )
    order_args = (
        (
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.prev_start_dt, period.prev_end_dt,
            period.prev_start_dt, period.prev_end_dt,
        )
        if has_orders
        else ()
    )

    cursor.execute(
        f"""with admin_info as (
            select {ACCOUNT_NAME} as name, u.email
            from auth.users u left join lms.account_profiles p on p.user_id = u.id
            where u.id = %s::uuid
        ),
        user_stats as (
            select
                count(*) filter (where id <> %s::uuid and id not in (select user_id from lms.user_roles) and deleted_at is null and email is not null) as total_learners,
                count(*) filter (where id <> %s::uuid and id not in (select user_id from lms.user_roles) and deleted_at is null and email is not null
                                 and created_at >= %s and created_at < %s) as new_learners,
                count(*) filter (where id <> %s::uuid and id not in (select user_id from lms.user_roles) and deleted_at is null and email is not null
                                 and created_at >= %s and created_at < %s) as prev_new_learners
            from auth.users
        ),
        {active_cte},
        course_stats as (
            select
                count(*) as total_courses,
                count(*) filter (where published is not null and archived_at is null) as published_courses,
                count(*) filter (where published is null and archived_at is null) as draft_courses,
                count(*) filter (where archived_at is not null) as archived_courses,
                count(*) filter (where published is not null and archived_at is null
                                 and published_at >= %s and published_at < %s) as published_in_period,
                count(*) filter (where published is not null and archived_at is null
                                 and published_at >= %s and published_at < %s) as prev_published_in_period
            from lms.courses
        ),
        {orders_cte}
        select
            coalesce((select name from admin_info limit 1), 'Administrator'),
            coalesce((select email from admin_info limit 1), ''),
            u.total_learners, u.new_learners, u.prev_new_learners,
            a.active_today, a.active_yesterday,
            c.total_courses, c.published_courses, c.draft_courses, c.archived_courses,
            c.published_in_period, c.prev_published_in_period,
            o.gross_cur, o.refund_cur, o.gross_prev, o.refund_prev,
            o.all_time_net_paid, o.pending_refunds, o.pending_refund_minor
        from user_stats u, active_stats a, course_stats c, order_stats o""",
        (
            admin_id,
            admin_id,
            admin_id, period.start_dt, period.end_dt,
            admin_id, period.prev_start_dt, period.prev_end_dt,
            period.today_dt, period.tomorrow_dt, period.yesterday_dt, period.today_dt, admin_id,
            period.start_dt, period.end_dt, period.prev_start_dt, period.prev_end_dt,
            *order_args,
        ),
    )
    (
        raw_admin_name, admin_email,
        total_learners, new_learners, prev_new_learners,
        active_today, active_yesterday,
        total_courses, published_courses, draft_courses, archived_courses,
        published_in_period, prev_published_in_period,
        gross_cur, refund_cur, gross_prev, refund_prev,
        all_time_net_paid, pending_refunds, pending_refund_minor,
    ) = cursor.fetchone()
    admin_name = raw_admin_name if raw_admin_name and raw_admin_name != "Student" else "Administrator"

    net_cur = gross_cur - refund_cur
    net_prev = gross_prev - refund_prev

    return {
        "admin": {"name": admin_name, "email": admin_email},
        "serverTime": datetime.now(timezone.utc).isoformat(),
        "period": _period_payload(period),
        "currency": "INR",
        "kpis": {
            "totalLearners": {
                "value": total_learners,
                "newInPeriod": new_learners,
                "previousInPeriod": prev_new_learners,
                "changePercent": pct_change(new_learners, prev_new_learners),
            },
            "activeLearnersToday": {
                "value": active_today,
                "previousValue": active_yesterday,
                "changePercent": pct_change(active_today, active_yesterday),
            },
            "totalCourses": {
                "value": total_courses,
                "archived": archived_courses,
            },
            "publishedCourses": {
                "value": published_courses,
                "newInPeriod": published_in_period,
                "previousInPeriod": prev_published_in_period,
                "changePercent": pct_change(published_in_period, prev_published_in_period),
            },
            "draftCourses": {
                "value": draft_courses,
            },
            "totalRevenue": {
                "valueMinor": net_cur,
                "grossMinor": gross_cur,
                "refundMinor": refund_cur,
                "previousValueMinor": net_prev,
                "allTimePaidMinor": all_time_net_paid,
                "changePercent": pct_change(net_cur, net_prev),
            },
            "pendingRefunds": {
                "value": pending_refunds,
                "amountMinor": pending_refund_minor,
            },
        },
    }


def fetch_learner_analytics(cursor, admin_id: str, period: DashboardPeriod) -> dict:
    has_events, _, has_attempts, _ = _has_tables(cursor)

    completions_cte = (
        """completion_events as (
            select
                count(*) filter (where happened_at >= %s and happened_at < %s) as comp_cur,
                count(*) filter (where happened_at >= %s and happened_at < %s) as comp_prev
            from lms.learner_events
            where user_id <> %s::uuid and user_id not in (select user_id from lms.user_roles) and action = 'Course completed'
        )"""
        if has_events
        else """completion_events as (
            select 0::bigint as comp_cur, 0::bigint as comp_prev
        )"""
    )
    comp_args = (
        (period.start_dt, period.end_dt, period.prev_start_dt, period.prev_end_dt, admin_id)
        if has_events
        else ()
    )

    attempts_cte = (
        """attempt_stats as (
            select
                count(*) filter (where state = 'Passed') as passed_attempts,
                count(*) as total_attempts,
                count(*) filter (where kind = 'quiz' and state = 'Passed') as quiz_passed,
                count(*) filter (where kind = 'quiz') as quiz_total,
                count(*) filter (where kind = 'exam' and state = 'Passed') as exam_passed,
                count(*) filter (where kind = 'exam') as exam_total
            from lms.assessment_attempts
            where user_id <> %s::uuid and user_id not in (select user_id from lms.user_roles)
              and state in ('Passed', 'Failed', 'Timed out')
              and coalesce(finished_at, deadline, started_at) >= %s
              and coalesce(finished_at, deadline, started_at) < %s
        )"""
        if has_attempts
        else """attempt_stats as (
            select 0::bigint as passed_attempts, 0::bigint as total_attempts,
                   0::bigint as quiz_passed, 0::bigint as quiz_total,
                   0::bigint as exam_passed, 0::bigint as exam_total
        )"""
    )
    att_args = (admin_id, period.start_dt, period.end_dt) if has_attempts else ()

    cursor.execute(
        f"""with reg_stats as (
            select
                count(*) filter (where created_at >= %s and created_at < %s) as new_reg,
                count(*) filter (where created_at >= %s and created_at < %s) as prev_reg
            from auth.users
            where id <> %s::uuid and id not in (select user_id from lms.user_roles) and deleted_at is null and email is not null
        ),
        enroll_stats as (
            select
                count(*) filter (where enrolled_at >= %s and enrolled_at < %s) as enr_cur,
                count(*) filter (where enrolled_at >= %s and enrolled_at < %s) as enr_prev
            from lms.enrollments
            where user_id <> %s::uuid and user_id not in (select user_id from lms.user_roles)
        ),
        published_lessons as (
            select c.id as course_id, lesson->>'id' as lesson_id
            from lms.courses c
            cross join lateral jsonb_array_elements(
                case when jsonb_typeof(c.published->'curriculum') = 'array'
                     then c.published->'curriculum' else '[]'::jsonb end
            ) m
            cross join lateral jsonb_array_elements(
                case when jsonb_typeof(m->'lessons') = 'array'
                     then m->'lessons' else '[]'::jsonb end
            ) lesson
            where c.published is not null and c.archived_at is null
        ),
        course_lesson_totals as (
            select course_id, count(*) as total_lessons
            from published_lessons
            group by course_id
        ),
        enrollment_progress as (
            select e.user_id, e.course_id, clt.total_lessons,
                   count(lp.lesson_id) filter (where lp.done) as done_lessons
            from lms.enrollments e
            join course_lesson_totals clt on clt.course_id = e.course_id
            left join published_lessons pl on pl.course_id = e.course_id
            left join lms.lesson_progress lp on lp.user_id = e.user_id
                and lp.course_id = e.course_id and lp.lesson_id = pl.lesson_id
            where e.user_id <> %s::uuid and e.user_id not in (select user_id from lms.user_roles)
            group by e.user_id, e.course_id, clt.total_lessons
        ),
        progress_totals as (
            select count(*) as total_eligible, count(*) filter (where done_lessons >= total_lessons) as completed
            from enrollment_progress
        ),
        {completions_cte},
        {attempts_cte},
        cert_stats as (
            select
                count(*) filter (where revoked_at is null and issued_on >= %s and issued_on <= %s) as certs_cur,
                count(*) filter (where revoked_at is null and issued_on >= %s and issued_on <= %s) as certs_prev,
                count(*) filter (where revoked_at is null) as total_active_certs
            from lms.issued_certificates
            where user_id <> %s::uuid and user_id not in (select user_id from lms.user_roles)
        )
        select r.new_reg, r.prev_reg, e.enr_cur, e.enr_prev,
               p.total_eligible, p.completed,
               ce.comp_cur, ce.comp_prev,
               a.passed_attempts, a.total_attempts, a.quiz_passed, a.quiz_total, a.exam_passed, a.exam_total,
               c.certs_cur, c.certs_prev, c.total_active_certs
        from reg_stats r, enroll_stats e, progress_totals p, completion_events ce, attempt_stats a, cert_stats c""",
        (
            period.start_dt, period.end_dt, period.prev_start_dt, period.prev_end_dt, admin_id,
            period.start_dt, period.end_dt, period.prev_start_dt, period.prev_end_dt, admin_id,
            admin_id,
            *comp_args,
            *att_args,
            period.start_date, period.end_date, period.prev_start_date, period.prev_end_date, admin_id,
        ),
    )
    (
        new_registrations, prev_registrations,
        enrollments_cur, enrollments_prev,
        total_eligible_enrollments, completed_enrollments,
        completions_cur, completions_prev,
        passed_attempts, total_attempts, quiz_passed, quiz_total, exam_passed, exam_total,
        certs_cur, certs_prev, total_active_certs,
    ) = cursor.fetchone()

    chart_period = _daily_chart_period(period) if period.granularity == "day" else period
    step, (cur_s, cur_e) = _bucket_bounds_sql(period.granularity, chart_period.start_dt, chart_period.end_dt)
    _, (prev_s, prev_e) = _bucket_bounds_sql(period.granularity, chart_period.prev_start_dt, chart_period.prev_end_dt)

    cursor.execute(
        f"""with cur_buckets as (
            select gs as bucket, row_number() over (order by gs) as idx
            from generate_series(%s::timestamp, %s::timestamp, %s::interval) gs
        ),
        prev_buckets as (
            select gs as bucket, row_number() over (order by gs) as idx
            from generate_series(%s::timestamp, %s::timestamp, %s::interval) gs
        ),
        cur_counts as (
            select date_trunc(%s, created_at at time zone 'UTC') as bucket, count(*) as total
            from auth.users
            where id <> %s::uuid and id not in (select user_id from lms.user_roles) and deleted_at is null and email is not null
              and created_at >= %s and created_at < %s
            group by 1
        ),
        prev_counts as (
            select date_trunc(%s, created_at at time zone 'UTC') as bucket, count(*) as total
            from auth.users
            where id <> %s::uuid and id not in (select user_id from lms.user_roles) and deleted_at is null and email is not null
              and created_at >= %s and created_at < %s
            group by 1
        )
        select cb.bucket, coalesce(cc.total, 0), coalesce(pc.total, 0), pb.bucket
        from cur_buckets cb
        full outer join prev_buckets pb on pb.idx = cb.idx
        left join cur_counts cc on cc.bucket = cb.bucket
        left join prev_counts pc on pc.bucket = pb.bucket
        order by coalesce(cb.idx,pb.idx)""",
        (
            cur_s, cur_e, step,
            prev_s, prev_e, step,
            period.granularity, admin_id, chart_period.start_dt, chart_period.end_dt,
            period.granularity, admin_id, chart_period.prev_start_dt, chart_period.prev_end_dt,
        ),
    )
    growth_series = [
        {
            "bucket": bucket.replace(tzinfo=timezone.utc).isoformat() if bucket else None,
            "label": _bucket_label(bucket, period.granularity) if bucket else "Prior only",
            "previousLabel": _bucket_label(previous_bucket, period.granularity) if previous_bucket else None,
            "registrations": int(cur_count),
            "previousRegistrations": int(prev_count),
        }
        for bucket, cur_count, prev_count, previous_bucket in cursor.fetchall()
    ]

    return {
        "period": _period_payload(period),
        "newRegistrations": {
            "value": new_registrations,
            "previousValue": prev_registrations,
            "changePercent": pct_change(new_registrations, prev_registrations),
        },
        "enrollments": {
            "value": enrollments_cur,
            "previousValue": enrollments_prev,
            "changePercent": pct_change(enrollments_cur, enrollments_prev),
        },
        "courseCompletion": {
            "ratePercent": rate_percent(completed_enrollments, total_eligible_enrollments),
            "completedEnrollments": completed_enrollments,
            "totalEnrollments": total_eligible_enrollments,
            "completionsInPeriod": completions_cur,
            "previousCompletionsInPeriod": completions_prev,
        },
        "assessmentPassRate": {
            "ratePercent": rate_percent(passed_attempts, total_attempts),
            "passed": passed_attempts,
            "total": total_attempts,
            "quizPassed": quiz_passed,
            "quizTotal": quiz_total,
            "examPassed": exam_passed,
            "examTotal": exam_total,
        },
        "certificatesIssued": {
            "value": certs_cur,
            "previousValue": certs_prev,
            "totalActive": total_active_certs,
            "changePercent": pct_change(certs_cur, certs_prev),
        },
        "growthSeries": growth_series,
        "chartPeriod": _period_payload(chart_period) if period.granularity == "day" else None,
    }


def fetch_revenue_analytics(
    cursor,
    period: DashboardPeriod,
    *,
    group_by: Literal["auto", "day", "week", "month"] = "auto",
) -> dict:
    has_orders = _has_table(cursor, "lms.test_orders")
    granularity = period.granularity if group_by == "auto" else group_by

    if not has_orders:
        return {
            "period": _period_payload(period),
            "granularity": granularity,
            "currency": "INR",
            "summary": {
                "grossMinor": 0,
                "refundMinor": 0,
                "netMinor": 0,
                "previousNetMinor": 0,
                "changePercent": 0.0,
                "successfulPurchases": 0,
                "refundedOrders": 0,
                "failedPayments": 0,
                "pendingOrders": 0,
                "dailyNetMinor": 0,
                "weeklyNetMinor": 0,
                "monthlyNetMinor": 0,
            },
            "series": [],
            "topSellingCourses": [],
        }

    week_start_dt = period.today_dt - timedelta(days=6)
    month_start_dt = period.today_dt - timedelta(days=29)

    chart_period = _daily_chart_period(period) if granularity == "day" else period
    step, (cur_s, cur_e) = _bucket_bounds_sql(granularity, chart_period.start_dt, chart_period.end_dt)
    cursor.execute(
        """with summary(gross_cur,refund_cur,gross_prev,refund_prev,successful_purchases,refunded_orders,failed_payments,pending_orders,daily_net,weekly_net,monthly_net) as (
select
            coalesce(sum(amount_minor) filter (where status in ('paid','refunded')
                and paid_at >= %s and paid_at < %s), 0),
            coalesce(sum(amount_minor) filter (where status = 'refunded'
                and closed_at >= %s and closed_at < %s), 0),
            coalesce(sum(amount_minor) filter (where status in ('paid','refunded')
                and paid_at >= %s and paid_at < %s), 0),
            coalesce(sum(amount_minor) filter (where status = 'refunded'
                and closed_at >= %s and closed_at < %s), 0),
            count(distinct id) filter (where status in ('paid','refunded')
                and paid_at >= %s and paid_at < %s),
            count(distinct id) filter (where status = 'refunded'
                and closed_at >= %s and closed_at < %s),
            count(distinct id) filter (where status = 'failed'
                and coalesce(closed_at, created_at) >= %s and coalesce(closed_at, created_at) < %s),
            count(distinct id) filter (where status = 'pending'),
            coalesce(sum(amount_minor) filter (where status in ('paid','refunded')
                and paid_at >= %s and paid_at < %s), 0)
              - coalesce(sum(amount_minor) filter (where status = 'refunded'
                and closed_at >= %s and closed_at < %s), 0),
            coalesce(sum(amount_minor) filter (where status in ('paid','refunded')
                and paid_at >= %s and paid_at < %s), 0)
              - coalesce(sum(amount_minor) filter (where status = 'refunded'
                and closed_at >= %s and closed_at < %s), 0),
            coalesce(sum(amount_minor) filter (where status in ('paid','refunded')
                and paid_at >= %s and paid_at < %s), 0)
              - coalesce(sum(amount_minor) filter (where status = 'refunded'
                and closed_at >= %s and closed_at < %s), 0)
        from lms.test_orders
), series(bucket,gross,refund,net,orders) as (
with buckets as (
            select gs as bucket
            from generate_series(%s::timestamp, %s::timestamp, %s::interval) gs
        ),
        gross as (
            select date_trunc(%s, paid_at at time zone 'UTC') as bucket,
                   coalesce(sum(amount_minor), 0) as amount,
                   count(distinct id) as orders
            from lms.test_orders
            where status in ('paid', 'refunded') and paid_at >= %s and paid_at < %s
            group by 1
        ),
        refunds as (
            select date_trunc(%s, closed_at at time zone 'UTC') as bucket,
                   coalesce(sum(amount_minor), 0) as amount
            from lms.test_orders
            where status = 'refunded' and closed_at >= %s and closed_at < %s
            group by 1
        )
        select b.bucket,
               coalesce(g.amount, 0),
               coalesce(r.amount, 0),
               coalesce(g.amount, 0) - coalesce(r.amount, 0),
               coalesce(g.orders, 0)
        from buckets b
        left join gross g on g.bucket = b.bucket
        left join refunds r on r.bucket = b.bucket
        order by b.bucket
), top_courses(course_id,title,purchases,refunds,gross_minor,refund_minor) as (
select o.course_id,
                  coalesce(c.published->>'title', c.draft->>'title', o.course_title, o.course_id) as title,
                  count(distinct o.id) filter (where o.status in ('paid','refunded')
                      and o.paid_at >= %s and o.paid_at < %s) as purchases,
                  count(distinct o.id) filter (where o.status = 'refunded'
                      and o.closed_at >= %s and o.closed_at < %s) as refunds,
                  coalesce(sum(o.amount_minor) filter (where o.status in ('paid','refunded')
                      and o.paid_at >= %s and o.paid_at < %s), 0) as gross_minor,
                  coalesce(sum(o.amount_minor) filter (where o.status = 'refunded'
                      and o.closed_at >= %s and o.closed_at < %s), 0) as refund_minor
        from lms.test_orders o
        left join lms.courses c on c.id = o.course_id
        where (o.status in ('paid','refunded') and o.paid_at >= %s and o.paid_at < %s)
           or (o.status = 'refunded' and o.closed_at >= %s and o.closed_at < %s)
        group by o.course_id, title
        order by (coalesce(sum(o.amount_minor) filter (where o.status in ('paid','refunded')
                      and o.paid_at >= %s and o.paid_at < %s), 0)
                  - coalesce(sum(o.amount_minor) filter (where o.status = 'refunded'
                      and o.closed_at >= %s and o.closed_at < %s), 0)) desc,
                 purchases desc, o.course_id
        limit 5
)
        select
          (select jsonb_build_array(gross_cur,refund_cur,gross_prev,refund_prev,successful_purchases,
              refunded_orders,failed_payments,pending_orders,daily_net,weekly_net,monthly_net) from summary),
          (select coalesce(jsonb_agg(jsonb_build_array(bucket,gross,refund,net,orders) order by bucket),'[]'::jsonb) from series),
          (select coalesce(jsonb_agg(jsonb_build_array(course_id,title,purchases,refunds,gross_minor,refund_minor)
              order by gross_minor-refund_minor desc,purchases desc,course_id),'[]'::jsonb) from top_courses)""",
        (*(
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.prev_start_dt, period.prev_end_dt,
            period.prev_start_dt, period.prev_end_dt,
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.today_dt, period.tomorrow_dt, period.today_dt, period.tomorrow_dt,
            week_start_dt, period.tomorrow_dt, week_start_dt, period.tomorrow_dt,
            month_start_dt, period.tomorrow_dt, month_start_dt, period.tomorrow_dt,
        ), *(
            cur_s, cur_e, step,
            granularity, chart_period.start_dt, chart_period.end_dt,
            granularity, chart_period.start_dt, chart_period.end_dt,
        ), *(
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
            period.start_dt, period.end_dt,
        )),
    )
    summary_row, series_rows, top_rows = cursor.fetchone()
    (
        gross_cur,
        refund_cur,
        gross_prev,
        refund_prev,
        successful_purchases,
        refunded_orders,
        failed_payments,
        pending_orders,
        daily_net,
        weekly_net,
        monthly_net,
    ) = summary_row
    net_cur = gross_cur - refund_cur
    net_prev = gross_prev - refund_prev

    series = [
        {
            "bucket": datetime.fromisoformat(bucket).replace(tzinfo=timezone.utc).isoformat(),
            "label": _bucket_label(datetime.fromisoformat(bucket), granularity),
            "grossMinor": int(gross),
            "refundMinor": int(refund),
            "netMinor": int(net),
            "orders": int(orders),
        }
        for bucket, gross, refund, net, orders in series_rows
    ]

    top_selling = [
        {
            "courseId": cid,
            "title": title,
            "purchases": purchases,
            "refunds": refunds,
            "grossMinor": int(gross_minor),
            "refundMinor": int(refund_minor),
            "netMinor": int(gross_minor - refund_minor),
        }
        for cid, title, purchases, refunds, gross_minor, refund_minor in top_rows
    ]

    return {
        "period": _period_payload(period),
        "granularity": granularity,
        "currency": "INR",
        "summary": {
            "grossMinor": int(gross_cur),
            "refundMinor": int(refund_cur),
            "netMinor": int(net_cur),
            "previousNetMinor": int(net_prev),
            "changePercent": pct_change(net_cur, net_prev),
            "successfulPurchases": successful_purchases,
            "refundedOrders": refunded_orders,
            "failedPayments": failed_payments,
            "pendingOrders": pending_orders,
            "dailyNetMinor": int(daily_net),
            "weeklyNetMinor": int(weekly_net),
            "monthlyNetMinor": int(monthly_net),
        },
        "series": series,
        "chartPeriod": _period_payload(chart_period) if granularity == "day" else None,
        "topSellingCourses": top_selling,
    }


def fetch_course_analytics(cursor, admin_id: str, period: DashboardPeriod, limit: int = 10) -> dict:
    has_orders = _has_table(cursor, "lms.test_orders")
    revenue_cte = (
        """course_revenue as (
            select course_id,
                   coalesce(sum(amount_minor) filter (where status = 'paid'), 0) as paid_minor,
                   coalesce(sum(amount_minor) filter (where status in ('paid','refunded')
                       and paid_at >= %s and paid_at < %s), 0)
                   - coalesce(sum(amount_minor) filter (where status = 'refunded'
                       and closed_at >= %s and closed_at < %s), 0) as period_net_minor
            from lms.test_orders
            group by course_id
        )"""
        if has_orders
        else """course_revenue as (
            select null::text as course_id, 0::bigint as paid_minor, 0::bigint as period_net_minor where false
        )"""
    )
    revenue_args = (
        (period.start_dt, period.end_dt, period.start_dt, period.end_dt) if has_orders else ()
    )

    cursor.execute(
        f"""with lesson_counts as (
            select c.id as course_id,
                   count(lesson->>'id') as total_lessons
            from lms.courses c
            left join lateral jsonb_array_elements(
                case when jsonb_typeof(coalesce(c.published, c.draft)->'curriculum') = 'array'
                     then coalesce(c.published, c.draft)->'curriculum' else '[]'::jsonb end
            ) m on true
            left join lateral jsonb_array_elements(
                case when jsonb_typeof(m->'lessons') = 'array'
                     then m->'lessons' else '[]'::jsonb end
            ) lesson on true
            group by c.id
        ),
        enrollment_stats as (
            select e.course_id,
                   count(*) filter (where e.expires_at is null or e.expires_at > now()) as active_learners,
                   count(*) as total_learners,
                   count(*) filter (where e.enrolled_at >= %s and e.enrolled_at < %s) as new_learners
            from lms.enrollments e
            where e.user_id <> %s::uuid and e.user_id not in (select user_id from lms.user_roles)
            group by e.course_id
        ),
        completion_counts as (
            select sub.course_id,
                   count(*) filter (where sub.done_lessons >= lc.total_lessons and lc.total_lessons > 0) as completed_learners
            from (
                select e.user_id, e.course_id,
                       count(lp.lesson_id) filter (where lp.done) as done_lessons
                from lms.enrollments e
                join lms.courses c on c.id = e.course_id
                left join lateral jsonb_array_elements(
                    case when jsonb_typeof(coalesce(c.published, c.draft)->'curriculum') = 'array'
                         then coalesce(c.published, c.draft)->'curriculum' else '[]'::jsonb end
                ) m on true
                left join lateral jsonb_array_elements(
                    case when jsonb_typeof(m->'lessons') = 'array'
                         then m->'lessons' else '[]'::jsonb end
                ) lesson on true
                left join lms.lesson_progress lp on lp.user_id = e.user_id
                    and lp.course_id = e.course_id and lp.lesson_id = lesson->>'id'
                where e.user_id <> %s::uuid and e.user_id not in (select user_id from lms.user_roles)
                group by e.user_id, e.course_id
            ) sub
            join lesson_counts lc on lc.course_id = sub.course_id
            group by sub.course_id
        ),
        {revenue_cte}
        select c.id,
               coalesce(nullif(c.published->>'title', ''), nullif(c.draft->>'title', ''), c.id) as title,
               case when c.archived_at is not null then 'Archived'
                    when c.published is not null then 'Published'
                    else 'Draft' end as status,
               coalesce(c.published->>'access', c.draft->>'access', 'free') as access,
               case when jsonb_typeof(coalesce(c.published, c.draft)->'price') = 'number'
                    then (coalesce(c.published, c.draft)->>'price')::numeric else 0 end as price,
               coalesce(es.active_learners, 0) as active_learners,
               coalesce(es.total_learners, 0) as total_learners,
               coalesce(es.new_learners, 0) as new_learners,
               coalesce(cc.completed_learners, 0) as completed_learners,
               coalesce(lc.total_lessons, 0) as total_lessons,
               coalesce(cr.paid_minor, 0) as total_revenue_minor,
               coalesce(cr.period_net_minor, 0) as period_revenue_minor,
               c.updated_at
        from lms.courses c
        left join lesson_counts lc on lc.course_id = c.id
        left join enrollment_stats es on es.course_id = c.id
        left join completion_counts cc on cc.course_id = c.id
        left join course_revenue cr on cr.course_id = c.id
        order by coalesce(es.active_learners, 0) desc,
                 coalesce(cr.paid_minor, 0) desc,
                 c.updated_at desc,
                 c.id
        limit %s""",
        (period.start_dt, period.end_dt, admin_id, admin_id, *revenue_args, limit),
    )

    courses = []
    for (
        cid,
        title,
        status,
        access,
        price,
        active_learners,
        total_learners,
        new_learners,
        completed_learners,
        total_lessons,
        total_rev,
        period_rev,
        updated_at,
    ) in cursor.fetchall():
        courses.append({
            "id": cid,
            "title": title,
            "status": status,
            "access": access,
            "price": float(price or 0),
            "enrolledLearners": active_learners,
            "totalEnrollments": total_learners,
            "newEnrollmentsInPeriod": new_learners,
            "completedLearners": completed_learners,
            "lessonCount": total_lessons,
            "completionRate": rate_percent(completed_learners, total_learners) if total_lessons > 0 else None,
            "revenueMinor": int(total_rev),
            "periodRevenueMinor": int(period_rev),
            "updatedAt": updated_at.isoformat() if hasattr(updated_at, "isoformat") else updated_at,
        })

    popular = sorted(
        [c for c in courses if c["status"] == "Published" or c["totalEnrollments"] > 0],
        key=lambda item: (item["enrolledLearners"], item["newEnrollmentsInPeriod"], item["revenueMinor"]),
        reverse=True,
    )[:limit]

    return {
        "period": _period_payload(period),
        "courses": courses,
        "popularCourses": popular,
    }


def fetch_recent_activities(
    cursor,
    admin_id: str,
    *,
    kind: ActivityKind = "all",
    limit: int = 10,
) -> dict:
    has_events = _has_table(cursor, "lms.learner_events")
    kind_filters = {
        "all": """(
            (e.category = 'Account' and e.action = 'Account created')
            or (e.category = 'Courses' and e.action in ('Enrolled', 'Course completed'))
            or (e.category = 'Orders' and e.action in ('Purchase paid', 'Order paid'))
            or (e.category = 'Certificates' and e.action = 'Certificate issued')
        )""",
        "registration": "(e.category = 'Account' and e.action = 'Account created')",
        "enrollment": "(e.category = 'Courses' and e.action = 'Enrolled')",
        "completion": "(e.category = 'Courses' and e.action = 'Course completed')",
        "purchase": "(e.category = 'Orders' and e.action in ('Purchase paid', 'Order paid'))",
        "certificate": "(e.category = 'Certificates' and e.action = 'Certificate issued')",
    }

    activities = []
    if has_events:
        cursor.execute(
            f"""select e.id, e.user_id, {ACCOUNT_NAME}, u.email, e.course_id,
                       coalesce(c.published->>'title', c.draft->>'title', e.course_id),
                       e.category, e.action, e.detail, e.happened_at
                from lms.learner_events e
                join auth.users u on u.id = e.user_id
                left join lms.account_profiles p on p.user_id = u.id
                left join lms.courses c on c.id = e.course_id
                where u.deleted_at is null and u.email is not null and u.id <> %s::uuid and u.id not in (select user_id from lms.user_roles)
                  and {kind_filters[kind]}
                order by e.happened_at desc, e.id desc
                limit %s""",
            (admin_id, limit),
        )
        for event_id, uid, name, email, cid, course_title, category, action, detail, happened_at in cursor.fetchall():
            activity_type = {
                "Account created": "Student registration",
                "Enrolled": "New enrollment",
                "Course completed": "Course completion",
                "Purchase paid": "Successful purchase",
                "Order paid": "Successful purchase",
                "Certificate issued": "Certificate issued",
            }.get(action, action)

            if category == "Certificates":
                href = "/admin/html/certificates.html"
            elif category == "Orders":
                href = "/admin/html/orders.html"
            elif cid:
                href = f"/admin/html/course.html?id={cid}"
            else:
                href = f"/admin/html/learners.html?id={uid}"

            activities.append({
                "id": str(event_id),
                "type": activity_type,
                "category": category,
                "learnerId": str(uid),
                "learnerName": name,
                "learnerEmail": email,
                "courseId": cid,
                "courseTitle": course_title,
                "detail": detail,
                "timestamp": happened_at.isoformat() if hasattr(happened_at, "isoformat") else happened_at,
                "href": href,
                "learnerHref": f"/admin/html/learners.html?id={uid}",
            })

    cursor.execute(
        """select e.id, e.actor, e.category, e.action, e.target, e.created_at
        from lms.admin_events e
        where e.actor_role = 'admin' and
          (e.actor_id = %s::uuid or lower(e.actor) =
            (select lower(email) from auth.users where id = %s::uuid))
        order by e.created_at desc, e.id desc
        limit %s""",
        (admin_id, admin_id, limit),
    )
    audit_events = [
        {
            "id": str(eid),
            "actor": actor,
            "category": cat,
            "action": act,
            "target": target,
            "timestamp": ts.isoformat() if hasattr(ts, "isoformat") else ts,
        }
        for eid, actor, cat, act, target, ts in cursor.fetchall()
    ]

    return {"activities": activities, "auditPreview": audit_events}


def fetch_pending_actions(cursor) -> dict:
    _, has_orders, _, has_reports = _has_tables(cursor)

    cursor.execute(
        """select id, draft
        from lms.courses
        where published is null and archived_at is null
        order by updated_at desc, id"""
    )
    ready_courses = []
    for cid, draft in cursor.fetchall():
        if not isinstance(draft, dict):
            continue
        try:
            publication_data(draft)
            ready_courses.append({"id": cid, "title": draft.get("title") or cid})
        except HTTPException:
            continue

    orders_cte = (
        """order_counts as (
            select
                count(*) filter (where o.status = 'paid' and o.refund_request_status = 'pending') as pending_refunds,
                count(*) filter (where o.status = 'failed') as failed_payments,
                count(*) filter (where o.status = 'paid' and not exists (
                    select 1 from lms.enrollments e where e.user_id = o.user_id and e.course_id = o.course_id
                )) as attention_orders
            from lms.test_orders o
        )"""
        if has_orders
        else "order_counts as (select 0::bigint as pending_refunds, 0::bigint as failed_payments, 0::bigint as attention_orders)"
    )
    reports_cte = (
        "report_counts as (select count(*) as reported_content from lms.community_reports where state = 'open')"
        if has_reports
        else "report_counts as (select 0::bigint as reported_content)"
    )
    cursor.execute(
        f"""with {orders_cte}, {reports_cte}
        select o.pending_refunds, o.failed_payments, o.attention_orders, r.reported_content
        from order_counts o, report_counts r"""
    )
    pending_refunds, failed_payments, attention_orders, reported_content = cursor.fetchone()

    items = [
        {
            "key": "ready_to_publish",
            "label": "Courses ready for publishing",
            "count": len(ready_courses),
            "description": (
                f"{len(ready_courses)} draft course(s) pass publish checks."
                if ready_courses
                else "No draft courses currently pass all publish checks."
            ),
            "href": (
                f"/admin/html/course.html?id={ready_courses[0]['id']}"
                if len(ready_courses) == 1
                else "/admin/html/courses.html?status=draft"
            ),
            "severity": "info" if ready_courses else "neutral",
            "courses": ready_courses[:5],
        },
        {
            "key": "pending_refunds",
            "label": "Pending refunds",
            "count": pending_refunds,
            "description": (
                f"{pending_refunds} refund request(s) awaiting review."
                if pending_refunds
                else "No refund requests awaiting review."
            ),
            "href": "/admin/html/orders.html",
            "severity": "warning" if pending_refunds else "neutral",
        },
        {
            "key": "reported_content",
            "label": "Reported content",
            "count": reported_content,
            "description": (
                f"{reported_content} open moderation report(s)."
                if reported_content
                else "No open community reports."
            ),
            "href": "/admin/html/moderation.html",
            "severity": "warning" if reported_content else "neutral",
        },
        {
            "key": "failed_payments",
            "label": "Failed payments",
            "count": failed_payments + attention_orders,
            "failedCount": failed_payments,
            "attentionCount": attention_orders,
            "description": (
                f"{failed_payments} failed payment(s)"
                + (f", {attention_orders} paid order(s) missing enrollment." if attention_orders else ".")
                if (failed_payments or attention_orders)
                else "No failed or stalled payment records."
            ),
            "href": "/admin/html/orders.html",
            "severity": "danger" if (failed_payments or attention_orders) else "neutral",
        },
    ]

    total_pending = sum(item["count"] for item in items)
    return {"totalPending": total_pending, "items": items}


def check_platform_health(course_cursor) -> dict:
    """Verify live connectivity for core LMS services without exposing secrets."""
    from time import monotonic

    checks = [
        {"key": "api", "name": "Backend API", "status": "healthy", "label": "Operational", "detail": "FastAPI serving requests"}
    ]

    db_url = os.getenv("COURSE_DATABASE_URL") or os.getenv("RECOVERY_DATABASE_URL", "")
    test_courses = 0
    candidates = [item.strip() for item in os.getenv("PAYMENT_TEST_COURSES", "").split(",")]
    configured_test_courses = [item for item in candidates if item and test_enabled(item)]

    if not db_url.strip():
        checks.append({
            "key": "database",
            "name": "PostgreSQL",
            "status": "neutral",
            "label": "Not configured",
            "detail": "Database connection URL is not configured",
        })
    else:
        try:
            t0 = monotonic()
            with course_cursor() as cursor:
                cursor.execute("select 1, to_regclass('lms.courses') is not null")
                row = cursor.fetchone()
                db_ping = bool(row and row[0] == 1)
                schema_ok = bool(row and row[1])
                if db_ping and schema_ok and configured_test_courses:
                    cursor.execute(
                        """select count(*) from lms.courses
                        where id = any(%s::text[])
                          and published->>'access' = 'paid'
                          and published->>'enrollment' = 'open'""",
                        (configured_test_courses,),
                    )
                    test_row = cursor.fetchone()
                    test_courses = int(test_row[0]) if test_row else 0
            elapsed_ms = max(1, round((monotonic() - t0) * 1000))
            if db_ping and schema_ok:
                checks.append({
                    "key": "database",
                    "name": "PostgreSQL",
                    "status": "healthy",
                    "label": "Operational",
                    "detail": f"Connected ({elapsed_ms} ms)",
                })
            elif db_ping:
                checks.append({
                    "key": "database",
                    "name": "PostgreSQL",
                    "status": "degraded",
                    "label": "Degraded",
                    "detail": "Connected, but LMS schema tables are incomplete",
                })
            else:
                checks.append({
                    "key": "database",
                    "name": "PostgreSQL",
                    "status": "unknown",
                    "label": "Unknown",
                    "detail": "Unexpected database ping response",
                })
        except HTTPException:
            checks.append({
                "key": "database",
                "name": "PostgreSQL",
                "status": "down",
                "label": "Disconnected",
                "detail": "Database connection unavailable",
            })

    storage_writable = False
    try:
        storage_dir = video_directory()
        storage_ok = storage_dir.is_dir() and os.access(storage_dir, os.R_OK)
        storage_writable = storage_ok and os.access(storage_dir, os.W_OK)
    except (OSError, HTTPException):
        storage_ok = False

    if storage_ok and storage_writable:
        checks.append({
            "key": "storage",
            "name": "Storage service",
            "status": "healthy",
            "label": "Operational",
            "detail": "Private lesson media directory readable and writable",
        })
    elif storage_ok:
        checks.append({
            "key": "storage",
            "name": "Storage service",
            "status": "degraded",
            "label": "Degraded",
            "detail": "Media directory is read-only",
        })
    else:
        checks.append({
            "key": "storage",
            "name": "Storage service",
            "status": "down",
            "label": "Disconnected",
            "detail": "Media storage directory unavailable",
        })

    checks.append({
        "key": "video",
        "name": "Video delivery",
        "status": "healthy" if storage_ok else "degraded",
        "label": "Operational" if storage_ok else "Degraded",
        "detail": (
            "Local byte-range streaming ready; external transcoding not configured"
            if storage_ok
            else "Local media directory unavailable"
        ),
    })

    if test_courses > 0:
        pay_status, pay_label, pay_detail = (
            "warning",
            "Degraded",
            f"Test mode active ({test_courses} course(s)); live gateway not configured",
        )
    else:
        pay_status, pay_label, pay_detail = (
            "neutral",
            "Not configured",
            "Live payment gateway not configured",
        )
    checks.append({
        "key": "payments",
        "name": "Payment gateway",
        "status": pay_status,
        "label": pay_label,
        "detail": pay_detail,
    })

    judge_url = os.getenv("JUDGE0_URL", "").strip().rstrip("/")
    parsed = urlsplit(judge_url) if judge_url else None
    if not judge_url:
        checks.append({
            "key": "compiler",
            "name": "Compiler / Judge0",
            "status": "neutral",
            "label": "Not configured",
            "detail": "Code runner endpoint not configured",
        })
    elif not parsed or not parsed.hostname or parsed.scheme not in ("http", "https"):
        checks.append({
            "key": "compiler",
            "name": "Compiler / Judge0",
            "status": "degraded",
            "label": "Degraded",
            "detail": "Invalid runner URL configuration",
        })
    else:
        headers = {}
        if key := os.getenv("JUDGE0_API_KEY"):
            headers["X-RapidAPI-Key"] = key
            headers["X-RapidAPI-Host"] = parsed.hostname
        if token := os.getenv("JUDGE0_AUTH_TOKEN"):
            headers["X-Auth-Token"] = token
        try:
            with urlopen(Request(judge_url + "/languages", headers=headers), timeout=1.5) as res:
                raw = json.loads(res.read(65536))
            if isinstance(raw, list):
                checks.append({
                    "key": "compiler",
                    "name": "Compiler / Judge0",
                    "status": "healthy",
                    "label": "Operational",
                    "detail": f"Runner reachable ({len(raw)} languages)",
                })
            else:
                checks.append({
                    "key": "compiler",
                    "name": "Compiler / Judge0",
                    "status": "unknown",
                    "label": "Unknown",
                    "detail": "Unexpected runner response format",
                })
        except (HTTPError, URLError, TimeoutError, ValueError, OSError):
            checks.append({
                "key": "compiler",
                "name": "Compiler / Judge0",
                "status": "down",
                "label": "Disconnected",
                "detail": "Configured runner did not respond",
            })

    return {
        "checkedAt": datetime.now(timezone.utc).isoformat(),
        "services": checks,
    }


def _with_cursor(course_cursor, fn, *args):
    with course_cursor() as cursor:
        return fn(cursor, *args)


def register_admin_dashboard(app, require_admin, course_cursor):
    router = APIRouter(prefix="/api/v1/admin/dashboard", dependencies=[Depends(require_admin)])

    def _analytics_prefs() -> tuple[str, str]:
        def load_prefs():
            try:
                with course_cursor() as cursor:
                    cursor.execute(
                        """select coalesce(settings->'analytics'->>'timezone', 'Asia/Kolkata'),
                                  coalesce(settings->'analytics'->>'defaultRange', '30d')
                           from lms.platform_settings where singleton"""
                    )
                    row = cursor.fetchone()
                    if row:
                        return str(row[0] or "Asia/Kolkata"), str(row[1] or "30d")
            except Exception:
                return "UTC", "30d"
            return "Asia/Kolkata", "30d"

        return _cached_read(("__system__", "analytics_prefs"), DASHBOARD_CACHE_TTL, False, load_prefs)

    @router.get("/bundle")
    def dashboard_bundle(
        response: Response,
        range_key: RangePreset = Query("30d", alias="range"),
        start: date | None = None,
        end: date | None = None,
        revenue_group: Literal["auto", "day", "week", "month"] = "auto",
        activity_kind: ActivityKind = "all",
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        tz_name, default_range = _analytics_prefs()
        period = resolve_period(range_key, start, end, tz_name=tz_name)
        key = (admin["id"], "bundle", range_key, str(start), str(end), revenue_group, activity_kind, tz_name)

        def load():
            with course_cursor() as cursor:
                return {
                    "overview": fetch_overview_data(cursor, admin["id"], period),
                    "learners": fetch_learner_analytics(cursor, admin["id"], period),
                    "revenue": fetch_revenue_analytics(cursor, period, group_by=revenue_group),
                    "courses": fetch_course_analytics(cursor, admin["id"], period),
                    "activities": fetch_recent_activities(cursor, admin["id"], kind=activity_kind),
                    "pendingActions": fetch_pending_actions(cursor),
                    "analyticsSettings": {"timezone": tz_name, "defaultRange": default_range},
                }

        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, load)

    @router.get("/overview")
    def dashboard_overview(
        response: Response,
        range_key: RangePreset = Query("30d", alias="range"),
        start: date | None = None,
        end: date | None = None,
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        tz_name, default_range = _analytics_prefs()
        period = resolve_period(range_key, start, end, tz_name=tz_name)
        key = (admin["id"], "overview", range_key, str(start), str(end), tz_name)

        def load():
            data = _with_cursor(course_cursor, fetch_overview_data, admin["id"], period)
            data["analyticsSettings"] = {"timezone": tz_name, "defaultRange": default_range}
            return data

        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, load)

    @router.get("/learner-analytics")
    def dashboard_learner_analytics(
        response: Response,
        range_key: RangePreset = Query("30d", alias="range"),
        start: date | None = None,
        end: date | None = None,
        group_by: Literal["auto", "day", "week", "month"] = "auto",
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        period = resolve_period(range_key, start, end)
        if group_by != "auto":
            period = replace(period, granularity=group_by)
        key = (admin["id"], "learner-analytics", range_key, str(start), str(end), group_by)
        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, lambda: _with_cursor(course_cursor, fetch_learner_analytics, admin["id"], period))

    @router.get("/revenue-analytics")
    def dashboard_revenue_analytics(
        response: Response,
        range_key: RangePreset = Query("30d", alias="range"),
        start: date | None = None,
        end: date | None = None,
        group_by: Literal["auto", "day", "week", "month"] = "auto",
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        period = resolve_period(range_key, start, end)
        key = (admin["id"], "revenue-analytics", range_key, str(start), str(end), group_by)
        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, lambda: _with_cursor(course_cursor, lambda cur, p: fetch_revenue_analytics(cur, p, group_by=group_by), period))

    @router.get("/course-analytics")
    def dashboard_course_analytics(
        response: Response,
        range_key: RangePreset = Query("30d", alias="range"),
        start: date | None = None,
        end: date | None = None,
        limit: int = Query(10, ge=1, le=50),
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        period = resolve_period(range_key, start, end)
        key = (admin["id"], "course-analytics", range_key, str(start), str(end), limit)
        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, lambda: _with_cursor(course_cursor, lambda cur, aid, p: fetch_course_analytics(cur, aid, p, limit=limit), admin["id"], period))

    @router.get("/top-courses")
    def dashboard_top_courses(
        response: Response,
        range_key: RangePreset = Query("30d", alias="range"),
        start: date | None = None,
        end: date | None = None,
        limit: int = Query(10, ge=1, le=50),
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        period = resolve_period(range_key, start, end)
        key = (admin["id"], "course-analytics", range_key, str(start), str(end), limit)
        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, lambda: _with_cursor(course_cursor, lambda cur, aid, p: fetch_course_analytics(cur, aid, p, limit=limit), admin["id"], period))

    @router.get("/enrollment-analytics")
    def dashboard_enrollment_analytics(
        response: Response,
        range_key: RangePreset = Query("30d", alias="range"),
        start: date | None = None,
        end: date | None = None,
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        period = resolve_period(range_key, start, end)
        key = (admin["id"], "enrollment-analytics", range_key, str(start), str(end))

        def load():
            with course_cursor() as cursor:
                learner_data = fetch_learner_analytics(cursor, admin["id"], period)
                course_data = fetch_course_analytics(cursor, admin["id"], period, limit=10)
                return {
                    "period": learner_data["period"],
                    "enrollments": learner_data["enrollments"],
                    "courseCompletion": learner_data["courseCompletion"],
                    "popularCourses": course_data["popularCourses"],
                }

        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, load)

    @router.get("/recent-activities")
    def dashboard_recent_activities(
        response: Response,
        kind: ActivityKind = "all",
        limit: int = Query(10, ge=1, le=50),
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        key = (admin["id"], "recent-activities", kind, limit)
        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, lambda: _with_cursor(course_cursor, lambda cur, aid: fetch_recent_activities(cur, aid, kind=kind, limit=limit), admin["id"]))

    @router.get("/pending-actions")
    def dashboard_pending_actions(
        response: Response,
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        key = (admin["id"], "pending-actions")
        return _cached_read(key, DASHBOARD_CACHE_TTL, refresh, lambda: _with_cursor(course_cursor, fetch_pending_actions))

    @router.get("/platform-health")
    def dashboard_platform_health(
        response: Response,
        refresh: bool = False,
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        key = (admin["id"], "platform-health")
        return _cached_read(key, HEALTH_CACHE_TTL, refresh, lambda: check_platform_health(course_cursor))

    @router.get("/search")
    def dashboard_global_search(
        response: Response,
        q: str = Query(..., min_length=1, max_length=100),
        admin=Depends(require_admin),
    ):
        response.headers["Cache-Control"] = "no-store"
        term = q.strip()
        if not term:
            return {"results": []}
        results = []
        with course_cursor() as cursor:
            cursor.execute(
                """select id, coalesce(nullif(draft->>'title',''), published->>'title', id),
                          case when archived_at is not null then 'Archived'
                               when published is not null then 'Published' else 'Draft' end
                   from lms.courses
                   where strpos(lower(concat_ws(' ', id, draft->>'title', published->>'title', draft->>'slug')), lower(%s)) > 0
                   order by updated_at desc limit 5""",
                (term,),
            )
            for cid, title, status in cursor.fetchall():
                results.append({
                    "type": "Course",
                    "title": title,
                    "subtitle": f"{status} · /{cid}",
                    "href": f"/admin/html/course.html?id={cid}",
                })
            cursor.execute(
                """select u.id, """ + ACCOUNT_NAME + """, u.email
                   from auth.users u left join lms.account_profiles p on p.user_id = u.id
                   where u.id <> %s::uuid and u.id not in (select user_id from lms.user_roles) and u.deleted_at is null and u.email is not null
                     and strpos(lower(concat_ws(' ', """ + ACCOUNT_NAME + """, u.email)), lower(%s)) > 0
                   order by u.last_sign_in_at desc nulls last, u.created_at desc limit 5""",
                (admin["id"], term),
            )
            for uid, name, email in cursor.fetchall():
                results.append({
                    "type": "Learner",
                    "title": name,
                    "subtitle": email,
                    "href": f"/admin/html/learners.html?id={uid}",
                })
            if _has_table(cursor, "lms.test_orders"):
                cursor.execute(
                    """select o.id, o.course_title, o.status, o.amount_minor
                       from lms.test_orders o
                       left join auth.users u on u.id = o.user_id
                       where strpos(lower(concat_ws(' ', o.id::text, o.course_title, coalesce(u.email,''))), lower(%s)) > 0
                       order by o.created_at desc limit 4""",
                    (term,),
                )
                for oid, course_title, status, amount in cursor.fetchall():
                    results.append({
                        "type": "Order",
                        "title": f"Order {str(oid)[:8].upper()} · {course_title}",
                        "subtitle": f"{status} · ₹{(amount or 0) / 100:,.2f}",
                        "href": "/admin/html/orders.html",
                    })
            cursor.execute(
                """select code, recipient, course_title
                   from lms.issued_certificates
                   where strpos(lower(concat_ws(' ', code, recipient, course_title)), lower(%s)) > 0
                   order by issued_on desc limit 4""",
                (term,),
            )
            for code, recipient, course_title in cursor.fetchall():
                results.append({
                    "type": "Certificate",
                    "title": f"{code} · {recipient}",
                    "subtitle": course_title,
                    "href": "/admin/html/certificates.html",
                })
            cursor.execute(
                """select name, slug from lms.course_categories
                   where strpos(lower(concat_ws(' ', name, slug)), lower(%s)) > 0
                   order by position limit 3""",
                (term,),
            )
            for name, cat_slug in cursor.fetchall():
                results.append({
                    "type": "Category",
                    "title": name,
                    "subtitle": f"Category · /{cat_slug}",
                    "href": "/admin/html/categories.html",
                })
        return {"results": results[:16]}

    app.include_router(router)

