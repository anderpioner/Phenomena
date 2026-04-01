"""
Backfill V1 indicator for all stocks in the database.

V1 = True if sma10v > sma20v > sma50v (volume moving averages aligned bullishly).

Already stored in the stocks table — no history lookup needed.

Run:
    python -m backend.backfill_v1
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import text
from backend.database import SessionLocal, engine
from backend.models import Stock


def _migrate_schema():
    with engine.begin() as conn:
        existing = [row[1] for row in conn.execute(text("PRAGMA table_info(stocks)"))]
        if "v1" not in existing:
            conn.execute(text("ALTER TABLE stocks ADD COLUMN v1 INTEGER"))
            print("  Column 'v1' added to stocks.")
        else:
            print("  Column 'v1' already exists, skipping migration.")


def backfill_v1():
    _migrate_schema()

    db = SessionLocal()
    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total  = len(stocks)
        print(f"\nBackfilling V1 for {total} tickers...\n")

        for i, stock in enumerate(stocks, 1):
            s10, s20, s50 = stock.sma10v, stock.sma20v, stock.sma50v

            if s10 is None or s20 is None or s50 is None:
                stock.v1 = None
                status = "N/A (missing data)"
            else:
                stock.v1 = s10 > s20 > s50
                status = f"{'TRUE' if stock.v1 else 'false'} (sma10v={s10:.0f} sma20v={s20:.0f} sma50v={s50:.0f})"

            print(f"  [{i}/{total}] {stock.ticker}: V1={status}")

            if i % 100 == 0:
                db.commit()

        db.commit()
        print(f"\nDone. V1 backfilled for {total} tickers.")

    finally:
        db.close()


if __name__ == "__main__":
    backfill_v1()
