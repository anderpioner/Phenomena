"""
Backfill the 'move' indicator = (Close - Close[1]) / ATR(14) for the full history.

Also runs schema migration (ALTER TABLE) if columns do not yet exist.

Run from scratch:  python -m backend.backfill_move
Resume from last:  python -m backend.backfill_move --resume
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pandas as pd
import ta
from sqlalchemy import text
from backend.database import SessionLocal, engine
from backend.models import Stock, StockHistory
from sqlalchemy.orm import Session

CHECKPOINT_FILE = os.path.join(os.path.dirname(__file__), ".backfill_move_checkpoint")


def _migrate_schema():
    """Add the 'move' column to both tables if it does not yet exist."""
    with engine.connect() as conn:
        for table, col in [("stocks", "move"), ("stock_history", "move")]:
            existing = [row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))]
            if col not in existing:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} REAL"))
                print(f"  Column '{col}' added to table '{table}'.")
            else:
                print(f"  Column '{col}' already exists in '{table}', skipping.")
        conn.commit()


def _read_checkpoint() -> str | None:
    if os.path.exists(CHECKPOINT_FILE):
        with open(CHECKPOINT_FILE, "r") as f:
            return f.read().strip() or None
    return None


def _save_checkpoint(ticker: str):
    with open(CHECKPOINT_FILE, "w") as f:
        f.write(ticker)


def _clear_checkpoint():
    if os.path.exists(CHECKPOINT_FILE):
        os.remove(CHECKPOINT_FILE)


def backfill_move(resume: bool = False):
    print("Running schema migration...")
    _migrate_schema()

    print("\nStarting Move backfill...")
    db: Session = SessionLocal()

    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total = len(stocks)

        if resume:
            last_ticker = _read_checkpoint()
            if last_ticker:
                ticker_list = [s.ticker for s in stocks]
                if last_ticker in ticker_list:
                    start_idx = ticker_list.index(last_ticker) + 1
                    print(f"Resuming after '{last_ticker}' ({start_idx}/{total} already done).\n")
                else:
                    start_idx = 0
                    print("Checkpoint ticker not found in list — starting from beginning.\n")
            else:
                start_idx = 0
                print("No checkpoint saved — starting from beginning.\n")
        else:
            _clear_checkpoint()
            start_idx = 0
            print(f"Processing {total} tickers...\n")

        for i, stock in enumerate(stocks[start_idx:], start=start_idx + 1):
            history_rows = (
                db.query(StockHistory)
                .filter(StockHistory.stock_id == stock.id)
                .order_by(StockHistory.date.asc())
                .all()
            )
            if not history_rows:
                print(f"  [{i}/{total}] {stock.ticker}: no history, skipping.")
                _save_checkpoint(stock.ticker)
                continue

            df = pd.DataFrame([{
                'id':    h.id,
                'high':  h.high,
                'low':   h.low,
                'close': h.close,
            } for h in history_rows])

            df['ATR_14'] = (
                pd.concat([
                    df['high'] - df['low'],
                    (df['high'] - df['close'].shift(1)).abs(),
                    (df['low']  - df['close'].shift(1)).abs(),
                ], axis=1).max(axis=1)
                .rolling(14).mean()
            )

            # Avoid division by zero: ATR(14)=0 yields NULL
            df['Move'] = df['close'].diff(1).where(df['ATR_14'].gt(0)) / df['ATR_14'].replace(0, pd.NA)

            for _, row in df.iterrows():
                val = float(row['Move']) if pd.notna(row['Move']) else None
                db.query(StockHistory).filter(StockHistory.id == int(row['id'])).update({"move": val})

            latest_val = float(df.iloc[-1]['Move']) if pd.notna(df.iloc[-1]['Move']) else None
            stock.move = latest_val

            db.commit()
            _save_checkpoint(stock.ticker)

            if latest_val is not None:
                print(f"  [{i}/{total}] {stock.ticker}: move={latest_val:.4f}")
            else:
                print(f"  [{i}/{total}] {stock.ticker}: move=NULL")

        _clear_checkpoint()
        print("\nMove backfill completed successfully!")

    except Exception as e:
        print(f"\nError during backfill: {e}")
        import traceback
        traceback.print_exc()
        db.rollback()
        print(f"\nUse '--resume' to continue from the last processed ticker.")
        sys.exit(1)
    finally:
        db.close()


if __name__ == "__main__":
    resume = "--resume" in sys.argv
    backfill_move(resume=resume)
