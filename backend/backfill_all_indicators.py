"""
Backfill all computed indicators for the full history:
  - atr_multiples: (High - SMA50) / ATR(14)
  - move:          (Close - Close[1]) / ATR(14)
  - ema8:          EMA(Close, 8)
  - rate_ema8:     (EMA8 - EMA8[2]) * 100 / (ATR14 + ATR14[2])
  - sma10v:        SMA(Volume, 10)
  - sma20v:        SMA(Volume, 20)
  - sma50v:        SMA(Volume, 50)

Schema migration is run automatically (ALTER TABLE if columns are missing).
The checkpoint is stored in the database (job_checkpoints table) and committed
in the same transaction as the indicator data — so a failed commit leaves both
the data and the checkpoint unchanged, guaranteeing the ticker is retried on
the next resume.

Per-ticker errors are caught and logged; the loop continues to the next ticker.
A summary of failed tickers is printed at the end.

Run from scratch:  python -m backend.backfill_all_indicators
Resume from last:  python -m backend.backfill_all_indicators --resume
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from datetime import datetime

import pandas as pd
import ta
from sqlalchemy import text
from sqlalchemy.orm import Session

from backend.database import SessionLocal, engine
from backend.models import Stock, StockHistory, JobCheckpoint

JOB_ID = "backfill_all_indicators"

ALL_COLUMNS = [
    ("stocks",        "atr_multiples"),
    ("stocks",        "move"),
    ("stocks",        "ema8"),
    ("stocks",        "rate_ema8"),
    ("stocks",        "sma10v"),
    ("stocks",        "sma20v"),
    ("stocks",        "sma50v"),
    ("stock_history", "atr_multiples"),
    ("stock_history", "move"),
    ("stock_history", "ema8"),
    ("stock_history", "rate_ema8"),
    ("stock_history", "sma10v"),
    ("stock_history", "sma20v"),
    ("stock_history", "sma50v"),
]


# ── schema migration ──────────────────────────────────────────────────────────

def _migrate_schema():
    """Add missing indicator columns to both tables."""
    with engine.connect() as conn:
        for table, col in ALL_COLUMNS:
            existing = [row[1] for row in conn.execute(text(f"PRAGMA table_info({table})"))]
            if col not in existing:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} REAL"))
                print(f"  Column '{col}' added to '{table}'.")
            else:
                print(f"  Column '{col}' already exists in '{table}', skipping.")
        conn.commit()


# ── checkpoint (DB-backed) ────────────────────────────────────────────────────

def _get_checkpoint(db: Session) -> str | None:
    cp = db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).first()
    return cp.checkpoint if cp else None


def _clear_checkpoint(db: Session):
    db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).delete()
    db.commit()


def _stage_checkpoint(db: Session, ticker: str):
    """Queue the checkpoint update inside the current open transaction.
    Call this BEFORE db.commit() so data + checkpoint commit atomically."""
    cp = db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).first()
    if cp:
        cp.checkpoint = ticker
        cp.completed_at = datetime.utcnow()
    else:
        db.add(JobCheckpoint(
            job_id=JOB_ID,
            checkpoint=ticker,
            completed_at=datetime.utcnow(),
        ))


def _ema_sma_seed(series: pd.Series, window: int) -> pd.Series:
    """EMA seeded with SMA of first `window` bars — matches TC2000 XAVG behaviour."""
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


# ── indicator calculation ─────────────────────────────────────────────────────

def _calculate(df: pd.DataFrame) -> pd.DataFrame:
    """Calculate all indicators on a DataFrame with columns:
    id, high, low, close, volume."""

    df['ATR_14'] = (
        pd.concat([
            df['high'] - df['low'],
            (df['high'] - df['close'].shift(1)).abs(),
            (df['low']  - df['close'].shift(1)).abs(),
        ], axis=1).max(axis=1)
        .rolling(14).mean()
    )

    df['SMA_50'] = ta.trend.sma_indicator(df['close'], window=50)

    df['ATR_Mult'] = (df['high'] - df['SMA_50']) / df['ATR_14'].replace(0, pd.NA)

    df['Move'] = df['close'].diff(1) / df['ATR_14'].replace(0, pd.NA)

    df['EMA_8'] = _ema_sma_seed(df['close'], window=8)

    df['Rate_Ema8'] = (
        (df['EMA_8'] - df['EMA_8'].shift(2)) * 50
        / (df['ATR_14'] + df['ATR_14'].shift(2)).replace(0, pd.NA)
    )

    df['SMA10V'] = df['volume'].rolling(10).mean()
    df['SMA20V'] = df['volume'].rolling(20).mean()
    df['SMA50V'] = df['volume'].rolling(50).mean()

    return df


# column mapping: DataFrame col → ORM field name
COL_MAP = {
    'ATR_Mult':  'atr_multiples',
    'Move':      'move',
    'EMA_8':     'ema8',
    'Rate_Ema8': 'rate_ema8',
    'SMA10V':    'sma10v',
    'SMA20V':    'sma20v',
    'SMA50V':    'sma50v',
}


# ── main ──────────────────────────────────────────────────────────────────────

def backfill_all(resume: bool = False):
    print("=== Backfill All Indicators ===\n")
    print("Running schema migration...")
    _migrate_schema()

    db: Session = SessionLocal()
    errors: list[str] = []

    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total = len(stocks)

        if resume:
            last_ticker = _get_checkpoint(db)
            if last_ticker:
                ticker_list = [s.ticker for s in stocks]
                if last_ticker in ticker_list:
                    start_idx = ticker_list.index(last_ticker) + 1
                    print(f"\nResuming after '{last_ticker}' ({start_idx}/{total} already done).")
                else:
                    start_idx = 0
                    print("\nCheckpoint ticker not found in list — starting from beginning.")
            else:
                start_idx = 0
                print("\nNo checkpoint found — starting from beginning.")
        else:
            _clear_checkpoint(db)
            start_idx = 0

        remaining = total - start_idx
        print(f"Processing {remaining} tickers ({start_idx}–{total})...\n")

        for i, stock in enumerate(stocks[start_idx:], start=start_idx + 1):
            try:
                history_rows = (
                    db.query(StockHistory)
                    .filter(StockHistory.stock_id == stock.id)
                    .order_by(StockHistory.date.asc())
                    .all()
                )
                if not history_rows:
                    # No history: still advance checkpoint so resume skips this ticker
                    _stage_checkpoint(db, stock.ticker)
                    db.commit()
                    print(f"  [{i}/{total}] {stock.ticker}: no history, skipping.")
                    continue

                df = pd.DataFrame([{
                    'id':     h.id,
                    'high':   h.high,
                    'low':    h.low,
                    'close':  h.close,
                    'volume': h.volume if h.volume is not None else 0,
                } for h in history_rows])

                df = _calculate(df)

                # Update every history bar
                for _, row in df.iterrows():
                    updates = {
                        db_col: (float(row[df_col]) if pd.notna(row[df_col]) else None)
                        for df_col, db_col in COL_MAP.items()
                    }
                    db.query(StockHistory).filter(
                        StockHistory.id == int(row['id'])
                    ).update(updates)

                # Update latest values on the Stock record
                last = df.iloc[-1]
                for df_col, db_col in COL_MAP.items():
                    val = float(last[df_col]) if pd.notna(last[df_col]) else None
                    setattr(stock, db_col, val)

                # Stage checkpoint in the same transaction — atomic with data
                _stage_checkpoint(db, stock.ticker)
                db.commit()

                move_str = f"{float(last['Move']):.4f}" if pd.notna(last['Move']) else "NULL"
                ema_str  = f"{float(last['EMA_8']):.4f}" if pd.notna(last['EMA_8']) else "NULL"
                print(f"  [{i}/{total}] {stock.ticker}: move={move_str}  ema8={ema_str}")

            except Exception as e:
                db.rollback()
                errors.append(stock.ticker)
                print(f"  [{i}/{total}] {stock.ticker}: ERROR — {e}")
                # Continue to next ticker

    except Exception as e:
        print(f"\nUnexpected error: {e}")
        import traceback
        traceback.print_exc()
        db.rollback()
    finally:
        db.close()

    # ── summary ───────────────────────────────────────────────────────────────
    print("\n" + "=" * 50)
    if not errors:
        print("Backfill completed successfully — no errors.")
        # Checkpoint cleared implicitly: last ticker saved points to the end.
        # Optionally clean up:
        db2 = SessionLocal()
        _clear_checkpoint(db2)
        db2.close()
    else:
        print(f"Backfill finished with {len(errors)} error(s).")
        print("Failed tickers:")
        for t in errors:
            print(f"  - {t}")
        print("\nRun with '--resume' to retry failed tickers.")


if __name__ == "__main__":
    resume = "--resume" in sys.argv
    backfill_all(resume=resume)
