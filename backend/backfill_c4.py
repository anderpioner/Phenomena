"""
Backfill C4 for all stocks in the database.

C4 = True if, in any of the last 5 bars, ATR(14) > max ATR(14) of the prior 5 bars.
     (ATR is expanding — volatility breakout.)

Run: python -m backend.backfill_c4
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pandas as pd
from sqlalchemy import text
from backend.database import SessionLocal, engine
from backend.models import Stock, StockHistory

LOOKBACK = 30  # bars needed: 14 (ATR) + 5 (prior window) + 5 (check window) + buffer


def _migrate_schema():
    with engine.begin() as conn:
        existing = [row[1] for row in conn.execute(text("PRAGMA table_info(stocks)"))]
        if "c4" not in existing:
            conn.execute(text("ALTER TABLE stocks ADD COLUMN c4 INTEGER"))
            print("  Column 'c4' added to stocks.")
        else:
            print("  Column 'c4' already exists, skipping migration.")


def backfill_c4():
    _migrate_schema()

    db = SessionLocal()
    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total = len(stocks)
        print(f"\nBackfilling C4 for {total} tickers...\n")

        true_count = 0
        for i, stock in enumerate(stocks, 1):
            rows = (
                db.query(StockHistory)
                .filter(StockHistory.stock_id == stock.id)
                .order_by(StockHistory.date.desc())
                .limit(LOOKBACK)
                .all()
            )
            rows = list(reversed(rows))

            if len(rows) < 16:
                stock.c4 = None
            else:
                df = pd.DataFrame([{
                    'high': r.high, 'low': r.low, 'close': r.close,
                    'rate_ema8': r.rate_ema8,
                } for r in rows])
                df['tr'] = pd.concat([
                    df['high'] - df['low'],
                    (df['high'] - df['close'].shift(1)).abs(),
                    (df['low']  - df['close'].shift(1)).abs(),
                ], axis=1).max(axis=1)
                df['atr14'] = df['tr'].rolling(14).mean()
                prior_5_max = df['atr14'].shift(1).rolling(5).max()
                df['c4_bar'] = (
                    (df['atr14'] >= 1.10 * prior_5_max) &
                    (df['rate_ema8'] > 0)
                )
                c4_val = bool(df['c4_bar'].iloc[-5:].any())
                stock.c4 = c4_val
                if c4_val:
                    true_count += 1

            if i % 200 == 0:
                db.commit()
                print(f"  [{i}/{total}] ...")

        db.commit()
        print(f"\nDone. C4=TRUE: {true_count} / {total} tickers.")

    finally:
        db.close()


if __name__ == "__main__":
    backfill_c4()
