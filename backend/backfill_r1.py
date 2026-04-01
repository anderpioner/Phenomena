"""
Backfill R1 indicator for all stocks in the database.

R1 = True when:
  - stock.move > avg(SPY.move, QQQ.move)
  - stock.move > move of each of SPY, QQQ, IWM, MDY

Benchmark tickers are excluded from self-evaluation (set to NULL).

Run: python -m backend.backfill_r1
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import text
from backend.database import SessionLocal, engine
from backend.models import Stock
from backend.update_prices import R1_BENCHMARKS, _recalculate_r1


def _migrate_schema():
    with engine.begin() as conn:
        existing = [row[1] for row in conn.execute(text("PRAGMA table_info(stocks)"))]
        if "r1" not in existing:
            conn.execute(text("ALTER TABLE stocks ADD COLUMN r1 INTEGER"))
            print("  Column 'r1' added to stocks.")
        else:
            print("  Column 'r1' already exists, skipping migration.")


def backfill_r1():
    _migrate_schema()

    db = SessionLocal()
    try:
        benchmarks = {
            s.ticker: s.move
            for s in db.query(Stock).filter(Stock.ticker.in_(R1_BENCHMARKS)).all()
        }
        print("\nBenchmark moves:")
        for t, m in benchmarks.items():
            print(f"  {t}: move={m}")

        missing = [t for t in R1_BENCHMARKS if benchmarks.get(t) is None]
        if missing:
            print(f"\nERROR: missing move data for {missing}. Run update_prices first.")
            return

        _recalculate_r1(db)
        print("\nDone.")
    finally:
        db.close()


if __name__ == "__main__":
    backfill_r1()
