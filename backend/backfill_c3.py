"""
Backfill C3 indicator for all stocks in the database.

C3 = True if atr_multiples > 3.

Already stored in the stocks table — no history lookup needed.

Run: python -m backend.backfill_c3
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
        if "c3" not in existing:
            conn.execute(text("ALTER TABLE stocks ADD COLUMN c3 INTEGER"))
            print("  Column 'c3' added to stocks.")
        else:
            print("  Column 'c3' already exists, skipping migration.")


def backfill_c3():
    _migrate_schema()

    db = SessionLocal()
    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total  = len(stocks)
        print(f"\nBackfilling C3 for {total} tickers...\n")

        for i, stock in enumerate(stocks, 1):
            if stock.atr_multiples is None:
                stock.c3 = None
                status = "N/A (missing data)"
            else:
                stock.c3 = stock.atr_multiples > 3
                status = f"{'TRUE' if stock.c3 else 'false'} (atr_mult={stock.atr_multiples:.2f})"

            print(f"  [{i}/{total}] {stock.ticker}: C3={status}")

            if i % 100 == 0:
                db.commit()

        db.commit()
        true_count = sum(1 for s in stocks if s.c3)
        print(f"\nDone. C3=TRUE: {true_count} / {total} tickers.")

    finally:
        db.close()


if __name__ == "__main__":
    backfill_c3()
