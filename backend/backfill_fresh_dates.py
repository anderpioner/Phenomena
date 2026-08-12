"""
One-time backfill: compute trigger dates for each CVR boolean indicator.

For each stock, recomputes the full indicator time series from stored history
and records the most recent date when each indicator transitioned False→True.
This is the "last trigger date" used for the FRESH score.

Cross-sectional indicators (V2, R1) cannot be accurately backfilled from
history; stocks where those are currently True receive the most recent history
date as their trigger date.
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import math
import numpy as np
import pandas as pd
import ta
from datetime import date

from backend.database import SessionLocal
from backend.models import Stock, StockHistory
from backend.update_prices import _ema_sma_seed


def _compute_indicator_series(rows) -> pd.DataFrame:
    """Return a DataFrame (date index) with boolean columns for each CVR indicator."""
    if len(rows) < 15:
        return pd.DataFrame()

    df = pd.DataFrame([{
        'date': r.date,
        'high': r.high, 'low': r.low, 'close': r.close, 'volume': r.volume,
    } for r in rows]).set_index('date').sort_index()

    df['ATR_14'] = (
        pd.concat([
            df['high'] - df['low'],
            (df['high'] - df['close'].shift(1)).abs(),
            (df['low']  - df['close'].shift(1)).abs(),
        ], axis=1).max(axis=1)
        .rolling(14).mean()
    )
    df['SMA_50']    = ta.trend.sma_indicator(df['close'], window=50)
    df['ATR_Mult']  = (df['high'] - df['SMA_50']) / df['ATR_14']
    df['EMA_8']     = _ema_sma_seed(df['close'], window=8)
    df['Rate_Ema8'] = (
        (df['EMA_8'] - df['EMA_8'].shift(2)) * 50
        / (df['ATR_14'] + df['ATR_14'].shift(2)).replace(0, pd.NA)
    )
    df['SMA10V'] = df['volume'].rolling(10).mean()
    df['SMA20V'] = df['volume'].rolling(20).mean()
    df['SMA50V'] = df['volume'].rolling(50).mean()

    prior_50_max = df['close'].shift(10).rolling(50).max()
    c1_raw = (df['close'] >= prior_50_max)
    df['C1'] = c1_raw.rolling(10).max() == 1

    df['C2'] = df['Rate_Ema8'].rolling(5).max() >= 25

    df['C3'] = df['ATR_Mult'] > 3

    prior_5_atr_max = df['ATR_14'].shift(1).rolling(5).max()
    c4_raw = (df['ATR_14'] >= 1.10 * prior_5_atr_max) & (df['Rate_Ema8'] > 0)
    df['C4'] = c4_raw.rolling(5).max() == 1

    df['V1'] = (df['SMA10V'] > df['SMA20V']) & (df['SMA20V'] > df['SMA50V'])

    return df


def _last_trigger_date(series: pd.Series) -> "date | None":
    """Find the start of the most recent True streak (False→True transition date).

    Returns None if the indicator is currently False or has no data.
    """
    # Drop leading NaNs
    series = series.dropna()
    if series.empty:
        return None
    # Must be currently True
    if not bool(series.iloc[-1]):
        return None

    arr = list(series.values)
    dates = list(series.index)
    # Walk backwards from the end to find where the True streak began
    i = len(arr) - 1
    while i > 0 and bool(arr[i - 1]):
        i -= 1
    return dates[i]


def backfill():
    db = SessionLocal()
    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        total = len(stocks)
        print(f"Backfilling fresh dates for {total} tickers...")

        from sqlalchemy import func as sqlfunc
        latest_history_date = db.query(sqlfunc.max(StockHistory.date)).scalar()

        updated = 0
        for i, stock in enumerate(stocks, 1):
            rows = (
                db.query(StockHistory)
                .filter(StockHistory.stock_id == stock.id)
                .order_by(StockHistory.date.asc())
                .all()
            )

            changes = False

            if len(rows) >= 60:
                try:
                    df = _compute_indicator_series(rows)
                except Exception as e:
                    print(f"  {stock.ticker}: indicator series error — {e}")
                    df = pd.DataFrame()

                if not df.empty:
                    for col, attr in [
                        ('C1', 'c1_date'), ('C2', 'c2_date'),
                        ('C3', 'c3_date'), ('C4', 'c4_date'),
                        ('V1', 'v1_date'),
                    ]:
                        if col in df.columns:
                            new_date = _last_trigger_date(df[col])
                            if getattr(stock, attr) != new_date:
                                setattr(stock, attr, new_date)
                                changes = True

            # Cross-sectional indicators: use latest history date if currently True
            for flag, attr in [('v2', 'v2_date'), ('r1', 'r1_date')]:
                new_date = latest_history_date if getattr(stock, flag) else None
                if getattr(stock, attr) != new_date:
                    setattr(stock, attr, new_date)
                    changes = True

            if changes:
                updated += 1

            if i % 50 == 0 or i == total:
                db.commit()
                print(f"  {i}/{total} processed  ({updated} updated)")

        db.commit()
        print(f"Backfill complete. {updated} tickers updated.")
    finally:
        db.close()


if __name__ == "__main__":
    backfill()
