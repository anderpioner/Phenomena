"""
Bulk-add tickers from a file list, with rate-limit retry and resume support.

Usage:
    python add_tickers_bulk.py tickers_to_add.txt
"""
import sys
import time
import math
from datetime import date

import pandas as pd
import yfinance as yf
from yfinance.exceptions import YFRateLimitError

from backend.database import SessionLocal
from backend.models import Stock, StockHistory
from backend.update_prices import _recalculate_indicators, _recalculate_v2

SLEEP_BETWEEN  = 2      # seconds between tickers
RATELIMIT_WAIT = 60    # seconds to wait after a rate-limit hit
MAX_RETRIES    = 3
FETCH_TIMEOUT  = 30    # seconds before giving up on a single yfinance call


class _Timeout(Exception):
    pass


def _fetch_hist(ticker: str) -> "pd.DataFrame | None":
    def _handler(signum, frame):
        raise _Timeout()

    # signal.alarm only works on Unix; on Windows use threading timeout
    import threading
    result = [None]
    exc    = [None]

    def _target():
        try:
            result[0] = yf.Ticker(ticker).history(period="2y")
        except Exception as e:
            exc[0] = e

    t = threading.Thread(target=_target, daemon=True)
    t.start()
    t.join(timeout=FETCH_TIMEOUT)
    if t.is_alive():
        return None   # timed out — thread is abandoned (daemon)
    if exc[0] is not None:
        raise exc[0]
    return result[0]


def fetch_with_retry(ticker: str):
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            hist = _fetch_hist(ticker)
            if hist is None:
                print(f"  [{ticker}] Timeout ({FETCH_TIMEOUT}s) — pulando.")
                return None
            return hist
        except YFRateLimitError:
            if attempt == MAX_RETRIES:
                return None
            wait = RATELIMIT_WAIT * attempt
            print(f"  [{ticker}] Rate limited — aguardando {wait}s (tentativa {attempt}/{MAX_RETRIES})...")
            time.sleep(wait)
        except Exception as e:
            print(f"  [{ticker}] Erro: {e}")
            return None
    return None


def add_tickers_bulk(filepath: str):
    with open(filepath) as f:
        tickers = [t.strip().upper() for t in f.read().split() if t.strip()]

    total = len(tickers)
    print(f"Total a processar: {total} tickers")

    db = SessionLocal()
    try:
        inserted = 0
        skipped  = 0
        no_data  = 0

        for i, ticker in enumerate(tickers, 1):
            existing = db.query(Stock).filter(Stock.ticker == ticker).first()
            if existing:
                print(f"  [{i}/{total}] {ticker}: ja existe, pulando.")
                skipped += 1
                continue

            hist = fetch_with_retry(ticker)

            if hist is None or hist.empty:
                print(f"  [{i}/{total}] {ticker}: sem dados — pulando.")
                no_data += 1
                time.sleep(SLEEP_BETWEEN)
                continue

            stock = Stock(ticker=ticker)
            db.add(stock)
            db.commit()
            db.refresh(stock)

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

            lookback_rows = (
                db.query(StockHistory)
                .filter(StockHistory.stock_id == stock.id)
                .order_by(StockHistory.date.desc())
                .limit(80)
                .all()
            )
            lookback_rows = list(reversed(lookback_rows))
            try:
                params = _recalculate_indicators(lookback_rows)
            except Exception as e:
                params = None
                print(f"  [{i}/{total}] {ticker}: aviso — indicadores falharam ({e})")
            if params:
                for field, val in params.items():
                    setattr(stock, field, val)
                db.commit()
                price_str = f"${params['price']:.2f}" if params.get("price") else "N/A"
                print(f"  [{i}/{total}] {ticker}: ok — {len(hist)} bars, preco={price_str}")
            else:
                print(f"  [{i}/{total}] {ticker}: ok — {len(hist)} bars, sem indicadores")

            inserted += 1
            time.sleep(SLEEP_BETWEEN)

        print(f"\nRecalculando V2 (percentil cross-sectional)...")
        _recalculate_v2(db)

        print(f"\n=== Concluido ===")
        print(f"  Inseridos:  {inserted}")
        print(f"  Ja existia: {skipped}")
        print(f"  Sem dados:  {no_data}")
        print(f"  Total banco: {db.query(Stock).count()}")

    finally:
        db.close()


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python add_tickers_bulk.py tickers_to_add.txt")
        sys.exit(1)
    add_tickers_bulk(sys.argv[1])
