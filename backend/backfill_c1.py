"""
Backfill C1 indicator for all stocks in the database.

C1 = True if any of the last 10 closes is >= the max close of the 50 prior closes
     (i.e., the 50 bars before the 10-candle window).

Run:
    python -m backend.backfill_c1           # fresh run
    python -m backend.backfill_c1 --resume  # resume from last checkpoint
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from datetime import datetime

import pandas as pd
from sqlalchemy import text
from backend.database import SessionLocal, engine
from backend.models import Stock, StockHistory, JobCheckpoint

LOOKBACK = 90   # 50 prior bars + 10 window bars + safety buffer
JOB_ID   = "backfill_c1"


# ── Checkpoint helpers (same pattern as update_prices.py) ─────────────────────

def _get_checkpoint(db) -> str | None:
    cp = db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).first()
    return cp.checkpoint if cp else None


def _save_checkpoint(db, ticker: str):
    cp = db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).first()
    if cp:
        cp.checkpoint   = ticker
        cp.completed_at = datetime.utcnow()
    else:
        db.add(JobCheckpoint(
            job_id       = JOB_ID,
            checkpoint   = ticker,
            completed_at = datetime.utcnow(),
        ))
    db.commit()


def _clear_checkpoint(db):
    db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).delete()
    db.commit()


# ── Schema migration ───────────────────────────────────────────────────────────

def _migrate_schema():
    with engine.begin() as conn:
        existing = [row[1] for row in conn.execute(text("PRAGMA table_info(stocks)"))]
        if "c1" not in existing:
            conn.execute(text("ALTER TABLE stocks ADD COLUMN c1 INTEGER"))
            print("  Column 'c1' added to stocks.")
        else:
            print("  Column 'c1' already exists, skipping migration.")


# ── Main backfill ──────────────────────────────────────────────────────────────

def backfill_c1(resume: bool = False):
    _migrate_schema()

    db = SessionLocal()
    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total  = len(stocks)

        # Determine start index based on resume flag
        if not resume:
            _clear_checkpoint(db)
            start_idx = 0
            print(f"\nBackfilling C1 for {total} tickers...\n")
        else:
            last_ticker  = _get_checkpoint(db)
            ticker_list  = [s.ticker for s in stocks]
            if last_ticker and last_ticker in ticker_list:
                start_idx = ticker_list.index(last_ticker) + 1
                print(f"\nResuming from after '{last_ticker}' ({start_idx}/{total} done).\n")
            else:
                start_idx = 0
                print(f"\nNo valid checkpoint found — starting fresh ({total} tickers).\n")

        for i, stock in enumerate(stocks[start_idx:], start=start_idx + 1):
            try:
                rows = (
                    db.query(StockHistory)
                    .filter(StockHistory.stock_id == stock.id)
                    .order_by(StockHistory.date.desc())
                    .limit(LOOKBACK)
                    .all()
                )
                rows = list(reversed(rows))

                if len(rows) < 50:
                    stock.c1 = None
                    print(f"  [{i}/{total}] {stock.ticker}: insufficient history ({len(rows)} bars)")
                else:
                    closes = pd.Series([r.close for r in rows])
                    # prior_50_max: max of the 50 bars before the last 10
                    prior_50_max = closes.shift(10).rolling(50).max()
                    # C1 is True if any of the last 10 closes >= prior_50_max
                    c1_series = (closes >= prior_50_max).rolling(10).max()
                    c1_val    = c1_series.iloc[-1]
                    c1        = bool(c1_val) if pd.notna(c1_val) else None
                    stock.c1  = c1
                    last_close = closes.iloc[-1]
                    max_val    = prior_50_max.iloc[-1]
                    max_str    = f"{max_val:.2f}" if pd.notna(max_val) else "N/A"
                    print(f"  [{i}/{total}] {stock.ticker}: C1={'TRUE' if c1 else 'false'} "
                          f"(close={last_close:.2f}, prior50max={max_str})")

            except Exception as e:
                print(f"  [{i}/{total}] {stock.ticker}: ERROR — {e}")

            # Commit + save checkpoint after every ticker
            db.commit()
            _save_checkpoint(db, stock.ticker)

        _clear_checkpoint(db)
        print(f"\nDone. C1 backfilled for {total} tickers.")

    finally:
        db.close()


if __name__ == "__main__":
    resume = "--resume" in sys.argv
    backfill_c1(resume=resume)
