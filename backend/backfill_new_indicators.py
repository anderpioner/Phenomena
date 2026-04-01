"""
Backfill new indicators for the full history:
  - ema8:      EMA(Close, 8)
  - rate_ema8: (EMA8 - EMA8[2]) * 100 / (ATR14 + ATR14[2])
  - sma10v:    SMA(Volume, 10)
  - sma20v:    SMA(Volume, 20)
  - sma50v:    SMA(Volume, 50)

Also runs schema migration (ALTER TABLE) if columns do not yet exist.

Run from scratch:  python -m backend.backfill_new_indicators
Resume from last:  python -m backend.backfill_new_indicators --resume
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

CHECKPOINT_FILE = os.path.join(os.path.dirname(__file__), ".backfill_new_indicators_checkpoint")

NEW_COLUMNS = ["ema8", "rate_ema8", "sma10v", "sma20v", "sma50v"]


def _migrate_schema():
    """Add new indicator columns to both tables if they do not yet exist."""
    with engine.connect() as conn:
        for table in ("stocks", "stock_history"):
            existing = [row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))]
            for col in NEW_COLUMNS:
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


def backfill_new_indicators(resume: bool = False):
    print("Running schema migration...")
    _migrate_schema()

    print("\nStarting new indicators backfill...")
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
                'id':     h.id,
                'high':   h.high,
                'low':    h.low,
                'close':  h.close,
                'volume': h.volume if h.volume is not None else 0,
            } for h in history_rows])

            df['ATR_14'] = (
                pd.concat([
                    df['high'] - df['low'],
                    (df['high'] - df['close'].shift(1)).abs(),
                    (df['low']  - df['close'].shift(1)).abs(),
                ], axis=1).max(axis=1)
                .rolling(14).mean()
            )

            def _ema_sma_seed(series, window):
                alpha = 2.0 / (window + 1)
                out = [float('nan')] * len(series)
                if len(series) < window:
                    return pd.Series(out, index=series.index, dtype=float)
                prev = series.iloc[:window].mean()
                out[window - 1] = prev
                for i in range(window, len(series)):
                    prev = alpha * series.iloc[i] + (1 - alpha) * prev
                    out[i] = prev
                return pd.Series(out, index=series.index, dtype=float)

            df['EMA_8'] = _ema_sma_seed(df['close'], window=8)

            # Avoid division by zero
            df['Rate_Ema8'] = (
                (df['EMA_8'] - df['EMA_8'].shift(2)) * 50
                / (df['ATR_14'] + df['ATR_14'].shift(2)).replace(0, pd.NA)
            )

            df['SMA10V'] = df['volume'].rolling(10).mean()
            df['SMA20V'] = df['volume'].rolling(20).mean()
            df['SMA50V'] = df['volume'].rolling(50).mean()

            col_map = {
                'EMA_8':     'ema8',
                'Rate_Ema8': 'rate_ema8',
                'SMA10V':    'sma10v',
                'SMA20V':    'sma20v',
                'SMA50V':    'sma50v',
            }

            for _, row in df.iterrows():
                updates = {
                    db_col: (float(row[df_col]) if pd.notna(row[df_col]) else None)
                    for df_col, db_col in col_map.items()
                }
                db.query(StockHistory).filter(StockHistory.id == int(row['id'])).update(updates)

            last = df.iloc[-1]
            for df_col, db_col in col_map.items():
                val = float(last[df_col]) if pd.notna(last[df_col]) else None
                setattr(stock, db_col, val)

            db.commit()
            _save_checkpoint(stock.ticker)

            latest_ema8 = float(last['EMA_8']) if pd.notna(last['EMA_8']) else None
            latest_rate = float(last['Rate_Ema8']) if pd.notna(last['Rate_Ema8']) else None
            ema_str  = f"{latest_ema8:.4f}" if latest_ema8 is not None else "NULL"
            rate_str = f"{latest_rate:.4f}" if latest_rate is not None else "NULL"
            print(f"  [{i}/{total}] {stock.ticker}: ema8={ema_str}  rate_ema8={rate_str}")

        _clear_checkpoint()
        print("\nNew indicators backfill completed successfully!")

    except Exception as e:
        print(f"\nError during backfill: {e}")
        import traceback
        traceback.print_exc()
        db.rollback()
        print("\nUse '--resume' to continue from the last processed ticker.")
        sys.exit(1)
    finally:
        db.close()


if __name__ == "__main__":
    resume = "--resume" in sys.argv
    backfill_new_indicators(resume=resume)
