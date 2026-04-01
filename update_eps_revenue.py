"""
Fetches quarterly EPS and Revenue (actuals + next-quarter estimates) for all
stocks from Finvizfinance and Yahoo Finance. Stores results in the
stock_eps_revenue table. Checkpoints per ticker — safe to interrupt/resume.
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import time
from datetime import datetime
from dataclasses import dataclass, field
from typing import Optional, List, Tuple

import pandas as pd
import yfinance as yf
from finvizfinance.quote import Statements

from backend.database import SessionLocal
from backend.models import Stock, JobCheckpoint, StockEpsRevenue

JOB_ID = "update_eps_revenue"


# ── data types ───────────────────────────────────────────────────────────────

@dataclass
class QuarterRow:
    quarter_end: str
    eps: Optional[float]
    revenue_m: Optional[float]   # $ millions
    eps_yoy: Optional[float]     # decimal fraction, e.g. 0.15 = +15%
    revenue_yoy: Optional[float]
    is_estimate: bool = False


# ── fetch helpers ─────────────────────────────────────────────────────────────

def _safe_isna(x) -> bool:
    try:
        return pd.isna(x)
    except Exception:
        return x is None


def _parse_float(x) -> Optional[float]:
    if x is None or _safe_isna(x):
        return None
    s = str(x).strip().replace(",", "")
    if not s or s == "-" or s.lower() == "n/a":
        return None
    try:
        return float(s)
    except Exception:
        return None


def _parse_date(x) -> str:
    try:
        dt = pd.to_datetime(str(x), errors="coerce")
        if _safe_isna(dt):
            return str(x)
        return dt.date().isoformat()
    except Exception:
        return str(x)


def _pct_change(curr: Optional[float], prev: Optional[float]) -> Optional[float]:
    if curr is None or prev is None:
        return None
    try:
        prev_f = float(prev)
        if prev_f == 0:
            return None
        return (float(curr) - prev_f) / abs(prev_f)
    except Exception:
        return None


def _approx_equal(a, b, decimals: int = 1) -> bool:
    if a is None or b is None:
        return False
    try:
        return round(float(a), decimals) == round(float(b), decimals)
    except Exception:
        return False


def _yf_eps_est(ticker: str, period: str) -> Tuple[Optional[float], Optional[float]]:
    """Return (avg_estimate, yearAgoEps) for the given earnings_estimate period."""
    try:
        df = getattr(yf.Ticker(ticker), "earnings_estimate", None)
        if df is None or not isinstance(df, pd.DataFrame) or df.empty:
            return None, None
        if period not in df.index or "avg" not in df.columns or "yearAgoEps" not in df.columns:
            return None, None
        curr = df.loc[period, "avg"]
        prev = df.loc[period, "yearAgoEps"]
        return (
            None if curr is None or _safe_isna(curr) else float(curr),
            None if prev is None or _safe_isna(prev) else float(prev),
        )
    except Exception:
        return None, None


def _yf_rev_est_m(ticker: str, period: str) -> Tuple[Optional[float], Optional[float]]:
    """Return (avg_estimate_millions, yearAgoRevenue_millions) for the given period."""
    try:
        df = getattr(yf.Ticker(ticker), "revenue_estimate", None)
        if df is None or not isinstance(df, pd.DataFrame) or df.empty:
            return None, None
        if period not in df.index or "avg" not in df.columns or "yearAgoRevenue" not in df.columns:
            return None, None
        curr = df.loc[period, "avg"]
        prev = df.loc[period, "yearAgoRevenue"]
        return (
            None if curr is None or _safe_isna(curr) else float(curr) / 1e6,
            None if prev is None or _safe_isna(prev) else float(prev) / 1e6,
        )
    except Exception:
        return None, None


def _est_label(last_dt, offset_months: int, fallback: str) -> str:
    try:
        if last_dt is not None and not _safe_isna(last_dt):
            end = (last_dt + pd.DateOffset(months=offset_months)).date().isoformat()
            return f"{end} (Est)"
    except Exception:
        pass
    return fallback


# ── main fetch function ───────────────────────────────────────────────────────

def fetch_eps_revenue(ticker: str) -> List[QuarterRow]:
    """
    Returns all available quarterly rows (oldest → newest) plus up to two
    forward-estimate rows. Variable history length is handled gracefully.
    """
    # Fetch 0q and +1q estimates upfront (yfinance)
    eps0_est, eps0_prev = _yf_eps_est(ticker, "0q")
    eps1_est, eps1_prev = _yf_eps_est(ticker, "+1q")
    rev0_est, rev0_prev = _yf_rev_est_m(ticker, "0q")
    rev1_est, rev1_prev = _yf_rev_est_m(ticker, "+1q")

    # Historical actuals from finvizfinance (fetch up to 12 quarters for YoY headroom)
    statements = Statements()
    df = statements.get_statements(ticker=ticker, statement="I", timeframe="Q")

    if "Period End Date" not in df.index:
        raise RuntimeError("finviz missing row: Period End Date")

    # finviz returns newest first; take up to 12 quarters and reverse to chrono order
    cols_chrono = list(df.columns)[:12][::-1]

    quarter_ends = [_parse_date(df.loc["Period End Date", c]) for c in cols_chrono]
    eps_vals = (
        [_parse_float(df.loc["EPS (Diluted)", c]) for c in cols_chrono]
        if "EPS (Diluted)" in df.index else [None] * len(cols_chrono)
    )
    rev_vals = (
        [_parse_float(df.loc["Total Revenue", c]) for c in cols_chrono]
        if "Total Revenue" in df.index else [None] * len(cols_chrono)
    )

    # YoY: compare to the same quarter one year prior (4 positions back)
    eps_yoy = [None] * len(eps_vals)
    rev_yoy = [None] * len(rev_vals)
    for i in range(len(eps_vals)):
        if i >= 4:
            eps_yoy[i] = _pct_change(eps_vals[i], eps_vals[i - 4])
            rev_yoy[i] = _pct_change(rev_vals[i], rev_vals[i - 4])

    # Detect yfinance lag: does yfinance's latest quarter match finviz's latest
    # or finviz's previous quarter? This tells us whether 0q or +1q is the true
    # "next unreported quarter" for estimates.
    yfin_eps_latest: Optional[float] = None
    yfin_rev_latest_m: Optional[float] = None
    try:
        q_income = getattr(yf.Ticker(ticker), "quarterly_income_stmt", None)
        if isinstance(q_income, pd.DataFrame) and not q_income.empty:
            dated = [
                (c, pd.to_datetime(str(c), errors="coerce"))
                for c in q_income.columns
            ]
            dated = [(c, dt) for c, dt in dated if dt is not None and not _safe_isna(dt)]
            if dated:
                col_latest = sorted(dated, key=lambda x: x[1])[-1][0]
                if "Diluted EPS" in q_income.index:
                    v = q_income.loc["Diluted EPS", col_latest]
                    yfin_eps_latest = float(v) if v is not None and not _safe_isna(v) else None
                if "Total Revenue" in q_income.index:
                    v = q_income.loc["Total Revenue", col_latest]
                    yfin_rev_latest_m = float(v) / 1e6 if v is not None and not _safe_isna(v) else None
    except Exception:
        pass

    eps_latest = eps_vals[-1] if eps_vals else None
    eps_prev = eps_vals[-2] if len(eps_vals) >= 2 else None
    rev_latest = rev_vals[-1] if rev_vals else None
    rev_prev = rev_vals[-2] if len(rev_vals) >= 2 else None

    def _pick_plus1(yf_val, fv_latest, fv_prev) -> bool:
        if _approx_equal(yf_val, fv_latest):
            return False
        if _approx_equal(yf_val, fv_prev):
            return True
        # Fallback: pick whichever finviz value is closer
        try:
            if fv_prev is not None and yf_val is not None and fv_latest is not None:
                return abs(round(yf_val, 1) - round(fv_prev, 1)) < abs(round(yf_val, 1) - round(fv_latest, 1))
        except Exception:
            pass
        return False

    use_eps_plus1 = _pick_plus1(yfin_eps_latest, eps_latest, eps_prev)
    use_rev_plus1 = _pick_plus1(yfin_rev_latest_m, rev_latest, rev_prev)

    eps_nq = eps1_est if use_eps_plus1 and eps1_est is not None else eps0_est
    eps_nq_prev = eps1_prev if use_eps_plus1 and eps1_prev is not None else eps0_prev
    rev_nq = rev1_est if use_rev_plus1 and rev1_est is not None else rev0_est
    rev_nq_prev = rev1_prev if use_rev_plus1 and rev1_prev is not None else rev0_prev

    # Build result rows — all available historical quarters
    results: List[QuarterRow] = []
    for i in range(len(quarter_ends)):
        results.append(QuarterRow(
            quarter_end=quarter_ends[i],
            eps=eps_vals[i],
            revenue_m=rev_vals[i],
            eps_yoy=eps_yoy[i],
            revenue_yoy=rev_yoy[i],
            is_estimate=False,
        ))

    # Estimate label base
    last_dt = None
    try:
        if results:
            last_dt = pd.to_datetime(results[-1].quarter_end, errors="coerce")
            if _safe_isna(last_dt):
                last_dt = None
    except Exception:
        pass

    # Next quarter estimate
    if eps_nq is not None or rev_nq is not None:
        results.append(QuarterRow(
            quarter_end=_est_label(last_dt, 3, "Next Quarter (Est)"),
            eps=eps_nq,
            revenue_m=rev_nq,
            eps_yoy=_pct_change(eps_nq, eps_nq_prev),
            revenue_yoy=_pct_change(rev_nq, rev_nq_prev),
            is_estimate=True,
        ))

    # Second forward estimate (+1q beyond next) when 0q is being used for "next quarter"
    if (not use_eps_plus1) and (not use_rev_plus1):
        if eps1_est is not None or rev1_est is not None:
            results.append(QuarterRow(
                quarter_end=_est_label(last_dt, 6, "Next Next Quarter (Est)"),
                eps=eps1_est,
                revenue_m=rev1_est,
                eps_yoy=_pct_change(eps1_est, eps1_prev),
                revenue_yoy=_pct_change(rev1_est, rev1_prev),
                is_estimate=True,
            ))

    return results


# ── database upsert ───────────────────────────────────────────────────────────

def _upsert_rows(db, ticker: str, rows: List[QuarterRow], now: datetime) -> int:
    saved = 0
    for row in rows:
        existing = (
            db.query(StockEpsRevenue)
            .filter(
                StockEpsRevenue.ticker == ticker,
                StockEpsRevenue.quarter_end == row.quarter_end,
            )
            .first()
        )
        if existing:
            existing.eps = row.eps
            existing.revenue_m = row.revenue_m
            existing.eps_yoy = row.eps_yoy
            existing.revenue_yoy = row.revenue_yoy
            existing.is_estimate = row.is_estimate
            existing.updated_at = now
        else:
            db.add(StockEpsRevenue(
                ticker=ticker,
                quarter_end=row.quarter_end,
                is_estimate=row.is_estimate,
                eps=row.eps,
                revenue_m=row.revenue_m,
                eps_yoy=row.eps_yoy,
                revenue_yoy=row.revenue_yoy,
                updated_at=now,
            ))
        saved += 1
    db.commit()
    return saved


# ── retry wrapper ────────────────────────────────────────────────────────────

_RETRY_ATTEMPTS = 2
_RETRY_DELAY    = 12   # seconds; doubled each attempt


def _fetch_with_retry(ticker: str) -> List[QuarterRow]:
    """Call fetch_eps_revenue with retry on transient failures.

    RuntimeError means finviz genuinely has no data for the ticker — not
    retried. All other exceptions (SSL, KeyError 'data', connection errors)
    are transient and retried up to _RETRY_ATTEMPTS times.
    """
    delay = _RETRY_DELAY
    last_exc: Optional[Exception] = None
    for attempt in range(_RETRY_ATTEMPTS + 1):
        try:
            return fetch_eps_revenue(ticker)
        except RuntimeError:
            raise   # permanent — missing finviz data, propagate immediately
        except Exception as e:
            last_exc = e
            if attempt < _RETRY_ATTEMPTS:
                print(f"  {ticker}: transient error ({e}), retry {attempt + 1}/{_RETRY_ATTEMPTS} in {delay}s...")
                time.sleep(delay)
                delay *= 2
    raise last_exc  # type: ignore[misc]


# ── entry point ───────────────────────────────────────────────────────────────

def update_eps_revenue(resume: bool = False):
    db = SessionLocal()
    try:
        if not resume:
            db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).delete()
            db.commit()

        done = {
            cp.checkpoint
            for cp in db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).all()
        }

        tickers = [s.ticker for s in db.query(Stock).order_by(Stock.ticker).all()]
        if not tickers:
            print("No stocks in database.")
            return

        todo = [t for t in tickers if t not in done]
        total = len(tickers)
        done_count = len(done)

        if done:
            print(f"Resuming: {done_count}/{total} tickers already done.")
        print(f"Processing {len(todo)} tickers remaining out of {total} total.")
        print(f"PROGRESS:{done_count}/{total}")

        current = done_count
        now = datetime.utcnow()

        for ticker in todo:
            print(f"STAGE:{ticker}")
            checkpoint_ticker = True
            try:
                rows = _fetch_with_retry(ticker)
                if rows:
                    saved = _upsert_rows(db, ticker, rows, now)
                    print(f"  {ticker}: {saved} quarters saved")
                else:
                    print(f"  {ticker}: no data returned")
            except RuntimeError as e:
                # Permanent — finviz has no data for this ticker; skip on resume
                print(f"  {ticker}: skipped — {e}")
                db.rollback()
            except Exception as e:
                # Transient error exhausted retries — do NOT checkpoint so
                # a --resume run will retry this ticker
                print(f"  {ticker}: ERROR (will retry on resume) — {e}")
                db.rollback()
                checkpoint_ticker = False

            if checkpoint_ticker:
                cp = JobCheckpoint(job_id=JOB_ID, checkpoint=ticker, completed_at=now)
                db.add(cp)
                db.commit()

            current += 1
            print(f"PROGRESS:{current}/{total}")
            time.sleep(0.5)  # be polite to rate-limited APIs

    finally:
        db.close()


if __name__ == "__main__":
    update_eps_revenue(resume="--resume" in sys.argv)
