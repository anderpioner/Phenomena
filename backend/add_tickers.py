"""
Add one or more tickers directly to the database and fetch their history + indicators.

Usage:
    python -m backend.add_tickers SPY QQQ IWM MDY
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import time
import math
from datetime import date, timedelta

import pandas as pd
import yfinance as yf

from backend.database import SessionLocal
from backend.models import Stock, StockHistory
from backend.update_prices import _recalculate_indicators, _recalculate_v2


def add_tickers(tickers: list[str]):
    db = SessionLocal()
    try:
        today = date.today()

        for ticker in tickers:
            ticker = ticker.upper().strip()

            existing = db.query(Stock).filter(Stock.ticker == ticker).first()
            if existing:
                print(f"  {ticker}: already in database, skipping.")
                continue

            stock = Stock(ticker=ticker)
            db.add(stock)
            db.commit()
            db.refresh(stock)
            print(f"  {ticker}: inserted (id={stock.id})")

            # Fetch 2 years of history
            yf_ticker = yf.Ticker(ticker)
            hist = yf_ticker.history(period="2y")

            if hist.empty:
                print(f"  {ticker}: no history returned from yfinance.")
                continue

            hist = hist.reset_index()
            hist['Date'] = pd.to_datetime(hist['Date']).dt.date

            def clean(v):
                return float(v) if pd.notna(v) else None

            db.bulk_save_objects([
                StockHistory(
                    stock_id=stock.id,
                    date=row["Date"],
                    open=clean(row["Open"]),
                    high=clean(row["High"]),
                    low=clean(row["Low"]),
                    close=clean(row["Close"]),
                    volume=int(row["Volume"]) if pd.notna(row["Volume"]) else 0,
                )
                for _, row in hist.iterrows()
            ])
            db.commit()
            print(f"  {ticker}: {len(hist)} bars stored.")

            # Calculate indicators from last 80 bars
            lookback_rows = (
                db.query(StockHistory)
                .filter(StockHistory.stock_id == stock.id)
                .order_by(StockHistory.date.desc())
                .limit(80)
                .all()
            )
            lookback_rows = list(reversed(lookback_rows))

            params = _recalculate_indicators(lookback_rows)
            if params:
                for field, val in params.items():
                    setattr(stock, field, val)
                db.commit()
                price_str = f"${params['price']:.2f}" if params.get("price") else "N/A"
                print(f"  {ticker}: indicators updated. Price={price_str}")

            time.sleep(0.5)

        # Recalculate cross-sectional V2 across all tickers
        print("\nRecalculating V2 (cross-sectional percentile)...")
        _recalculate_v2(db)

        print("\nDone.")
    finally:
        db.close()


if __name__ == "__main__":
    tickers = sys.argv[1:]
    if not tickers:
        print("Usage: python -m backend.add_tickers TICKER1 TICKER2 ...")
        sys.exit(1)
    add_tickers(tickers)
