"""
Backfill C2 indicator for all stocks in the database.

C2 = True if the max of rate_ema8 over the last 5 bars >= 25.

Run:
    python -m backend.backfill_c2           # fresh run
    python -m backend.backfill_c2 --resume  # resume from last checkpoint
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from datetime import datetime

import pandas as pd
from sqlalchemy import text
from backend.database import SessionLocal, engine
from backend.models import Stock, StockHistory, JobCheckpoint


JOB_ID = "backfill_c2"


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


def _migrate_schema():
    with engine.begin() as conn:
        existing = [row[1] for row in conn.execute(text("PRAGMA table_info(stocks)"))]
        if "c2" not in existing:
            conn.execute(text("ALTER TABLE stocks ADD COLUMN c2 INTEGER"))
            print("  Column 'c2' added to stocks.")
        else:
            print("  Column 'c2' already exists, skipping migration.")


def backfill_c2(resume: bool = False):
    _migrate_schema()

    db = SessionLocal()
    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total  = len(stocks)

        if not resume:
            _clear_checkpoint(db)
            start_idx = 0
            print(f"\nBackfilling C2 for {total} tickers...\n")
        else:
            last_ticker = _get_checkpoint(db)
            ticker_list = [s.ticker for s in stocks]
            if last_ticker and last_ticker in ticker_list:
                start_idx = ticker_list.index(last_ticker) + 1
                print(f"\nResuming from after '{last_ticker}' ({start_idx}/{total} done).\n")
            else:
                start_idx = 0
                print(f"\nNo valid checkpoint — starting fresh ({total} tickers).\n")

        for i, stock in enumerate(stocks[start_idx:], start=start_idx + 1):
            try:
                rows = (
                    db.query(StockHistory.rate_ema8)
                    .filter(StockHistory.stock_id == stock.id)
                    .order_by(StockHistory.date.desc())
                    .limit(5)
                    .all()
                )

                if not rows:
                    stock.c2 = None
                    print(f"  [{i}/{total}] {stock.ticker}: no history")
                else:
                    rates = pd.Series([r.rate_ema8 for r in rows], dtype=float)
                    max_rate = rates.max()
                    c2 = bool(max_rate >= 25) if pd.notna(max_rate) else None
                    stock.c2 = c2
                    rate_str = f"{max_rate:.2f}" if pd.notna(max_rate) else "N/A"
                    print(f"  [{i}/{total}] {stock.ticker}: C2={'TRUE' if c2 else 'false'} "
                          f"(max_rate5={rate_str})")

            except Exception as e:
                print(f"  [{i}/{total}] {stock.ticker}: ERROR — {e}")

            db.commit()
            _save_checkpoint(db, stock.ticker)

        _clear_checkpoint(db)
        print(f"\nDone. C2 backfilled for {total} tickers.")

    finally:
        db.close()


if __name__ == "__main__":
    resume = "--resume" in sys.argv
    backfill_c2(resume=resume)
