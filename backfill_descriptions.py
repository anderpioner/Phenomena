"""
Fetches company name and description for all stocks from Yahoo Finance.
Checkpoints per ticker — safe to interrupt and resume with --resume.

Run:
    python backfill_descriptions.py           # fresh run
    python backfill_descriptions.py --resume  # continue from last checkpoint
"""
import sys
import time
from datetime import datetime

import yfinance as yf

from backend.database import SessionLocal
from backend.models import Stock, JobCheckpoint

JOB_ID = "backfill_descriptions"


def _get_done(db) -> set:
    return {
        cp.checkpoint
        for cp in db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).all()
    }


def _mark_done(db, ticker: str):
    cp = db.query(JobCheckpoint).filter(
        JobCheckpoint.job_id == JOB_ID,
        JobCheckpoint.checkpoint == ticker,
    ).first()
    if not cp:
        db.add(JobCheckpoint(
            job_id=JOB_ID,
            checkpoint=ticker,
            completed_at=datetime.utcnow(),
        ))
    db.commit()


def backfill_descriptions(resume: bool = False):
    db = SessionLocal()
    try:
        if not resume:
            db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).delete()
            db.commit()

        done = _get_done(db)

        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total = len(stocks)
        if total == 0:
            print("No stocks in database.")
            return

        todo = [s for s in stocks if s.ticker not in done]

        if done:
            print(f"Resuming: {len(done)}/{total} already done.")
        print(f"Fetching name + description for {len(todo)} tickers...\n")
        print(f"STAGE:Backfilling names & descriptions")
        print(f"PROGRESS:{len(done)}/{total}")

        for i, stock in enumerate(todo, 1):
            overall = len(done) + i
            print(f"STAGE:{stock.ticker}")
            try:
                info = yf.Ticker(stock.ticker).info
                name = info.get("shortName") or info.get("longName") or None
                desc = info.get("longBusinessSummary") or None

                stock.name = name
                stock.description = desc
                db.commit()

                name_str = f'"{name}"' if name else "no name"
                desc_str = "desc OK" if desc else "no desc"
                print(f"  [{overall}/{total}] {stock.ticker}: {name_str} | {desc_str}")

            except Exception as e:
                db.rollback()
                print(f"  [{overall}/{total}] {stock.ticker}: ERROR — {e}")

            _mark_done(db, stock.ticker)
            print(f"PROGRESS:{overall}/{total}")
            time.sleep(0.4)

        # Clear checkpoints on clean completion
        if not resume or len(done) + len(todo) >= total:
            db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).delete()
            db.commit()

        print("\nDone.")
    finally:
        db.close()


if __name__ == "__main__":
    backfill_descriptions(resume="--resume" in sys.argv)
