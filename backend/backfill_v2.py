"""
Backfill vol_ratio and V2 for all stocks in the database.

vol_ratio = 100 * sma20v / sma50v  (stored per ticker)
V2        = True if vol_ratio >= 65th percentile across all tickers (top 35%)

Run: python -m backend.backfill_v2
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pandas as pd
from sqlalchemy import text
from backend.database import SessionLocal, engine
from backend.models import Stock


def _migrate_schema():
    with engine.begin() as conn:
        existing = [row[1] for row in conn.execute(text("PRAGMA table_info(stocks)"))]
        for col, typedef in [("vol_ratio", "REAL"), ("v2", "INTEGER")]:
            if col not in existing:
                conn.execute(text(f"ALTER TABLE stocks ADD COLUMN {col} {typedef}"))
                print(f"  Column '{col}' added to stocks.")
            else:
                print(f"  Column '{col}' already exists, skipping.")


def backfill_v2():
    _migrate_schema()

    db = SessionLocal()
    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total  = len(stocks)
        print(f"\nStep 1/2 — Computing vol_ratio for {total} tickers...")

        # Step 1: compute and store vol_ratio for each ticker
        for stock in stocks:
            if stock.sma20v is not None and stock.sma50v is not None and stock.sma50v != 0:
                stock.vol_ratio = 100 * stock.sma20v / stock.sma50v
            else:
                stock.vol_ratio = None

        db.commit()

        # Step 2: cross-sectional percentile → V2
        print("\nStep 2/2 — Computing V2 (cross-sectional 65th percentile)...")
        ratios = {s.id: s.vol_ratio for s in stocks if s.vol_ratio is not None}
        threshold = pd.Series(list(ratios.values())).quantile(0.65)
        print(f"  65th percentile threshold: {threshold:.2f}")

        true_count = 0
        for stock in stocks:
            if stock.id in ratios:
                stock.v2 = bool(ratios[stock.id] >= threshold)
                if stock.v2:
                    true_count += 1
            else:
                stock.v2 = None

        db.commit()
        print(f"\nDone. vol_ratio stored for {len(ratios)} tickers.")
        print(f"      V2=TRUE: {true_count} tickers (top 35%, threshold={threshold:.2f})")

    finally:
        db.close()


if __name__ == "__main__":
    backfill_v2()
