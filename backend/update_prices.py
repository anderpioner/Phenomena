"""
Updates prices, history, and indicators for all stocks.
Fetches only new bars since the last stored date per ticker.
Checkpoints by ticker — safe to interrupt and resume.
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import time
import math
from datetime import datetime, timedelta, date

import pandas as pd
import yfinance as yf
import ta

from backend.database import SessionLocal
from backend.models import Stock, StockHistory, JobCheckpoint

JOB_ID = "update_prices"
# Bars needed for the slowest indicator (SMA 50 + 10-bar C1 window) plus a safety buffer
INDICATOR_LOOKBACK = 80
# Tickers per yf.download() batch call
BATCH_SIZE = 100


def _get_checkpoint(db) -> str | None:
    cp = db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).first()
    return cp.checkpoint if cp else None


def _save_checkpoint(db, ticker: str):
    cp = db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).first()
    if cp:
        cp.checkpoint = ticker
        cp.completed_at = datetime.utcnow()
    else:
        db.add(JobCheckpoint(job_id=JOB_ID, checkpoint=ticker, completed_at=datetime.utcnow()))
    db.commit()


def _ema_sma_seed(series: pd.Series, window: int) -> pd.Series:
    """EMA seeded with SMA of first `window` bars — matches TC2000 XAVG behaviour.

    Standard pandas ewm(adjust=False) seeds with the first raw value.
    TC2000 seeds with the simple average of the first `window` bars, then
    applies the standard EMA smoothing formula from bar `window` onward.
    """
    alpha = 2.0 / (window + 1)
    out = [float('nan')] * len(series)
    if len(series) < window:
        return pd.Series(out, index=series.index, dtype=float)

    prev = series.iloc[:window].mean()   # SMA seed
    out[window - 1] = prev
    for i in range(window, len(series)):
        prev = alpha * series.iloc[i] + (1 - alpha) * prev
        out[i] = prev
    return pd.Series(out, index=series.index, dtype=float)


def _recalculate_indicators(rows: list) -> dict:
    """Recalculate all indicators from StockHistory rows (chronological order)."""
    df = pd.DataFrame([{
        'high': r.high, 'low': r.low, 'close': r.close, 'volume': r.volume,
    } for r in rows])

    if len(df) < 2:
        return {}

    df['ATR_14']   = (
        pd.concat([
            df['high'] - df['low'],
            (df['high'] - df['close'].shift(1)).abs(),
            (df['low']  - df['close'].shift(1)).abs(),
        ], axis=1).max(axis=1)
        .rolling(14).mean()
    )
    df['ADR_20']   = ((df['high'] / df['low']) - 1).rolling(20).mean() * 100
    df['SMA_10']   = ta.trend.sma_indicator(df['close'], window=10)
    df['SMA_20']   = ta.trend.sma_indicator(df['close'], window=20)
    df['SMA_50']   = ta.trend.sma_indicator(df['close'], window=50)
    df['ATR_Mult'] = (df['high'] - df['SMA_50']) / df['ATR_14']
    df['Move']     = df['close'].diff(1) / df['ATR_14']
    df['Chg']      = df['close'].pct_change() * 100
    df['EMA_8']    = _ema_sma_seed(df['close'], window=8)
    df['Rate_Ema8'] = (
        (df['EMA_8'] - df['EMA_8'].shift(2)) * 50
        / (df['ATR_14'] + df['ATR_14'].shift(2)).replace(0, pd.NA)
    )
    df['SMA10V']   = df['volume'].rolling(10).mean()
    df['SMA20V']   = df['volume'].rolling(20).mean()
    df['SMA50V']   = df['volume'].rolling(50).mean()

    # C1: any of the last 10 closes equals the max of the 50 prior closes
    # rolling(50).max() shifted by 10 gives the max of the 50 bars *before* the last 10.
    prior_50_max = df['close'].shift(10).rolling(50).max()
    # For each bar, check if its close >= prior_50_max; then rolling(10).max() is True
    # if any of the last 10 bars satisfied that condition.
    df['C1'] = (df['close'] >= prior_50_max).rolling(10).max().astype(bool)

    # C2: max of rate_ema8 over the last 5 bars >= 25
    df['C2'] = df['Rate_Ema8'].rolling(5).max() >= 25

    # C4: in any of the last 5 bars, ATR(14) >= 110% of max ATR(14) of prior 5 bars AND Rate_EMA8 > 0
    prior_5_atr_max = df['ATR_14'].shift(1).rolling(5).max()
    df['C4'] = (
        (df['ATR_14'] >= 1.10 * prior_5_atr_max) & (df['Rate_Ema8'] > 0)
    ).rolling(5).max().astype(bool)

    def safe(v):
        try:
            f = float(v)
            return f if pd.notna(v) and not math.isinf(f) else None
        except Exception:
            return None

    last = df.iloc[-1]
    return {
        "price":         safe(last['close']),
        "daily_change":  safe(last['Chg']),
        "atr_14":        safe(last['ATR_14']),
        "adr_20":        safe(last['ADR_20']),
        "sma_10":        safe(last['SMA_10']),
        "sma_20":        safe(last['SMA_20']),
        "sma_50":        safe(last['SMA_50']),
        "atr_multiples": safe(last['ATR_Mult']),
        "move":          safe(last['Move']),
        "ema8":          safe(last['EMA_8']),
        "rate_ema8":     safe(last['Rate_Ema8']),
        "sma10v":        safe(last['SMA10V']),
        "sma20v":        safe(last['SMA20V']),
        "sma50v":        safe(last['SMA50V']),
        "c1":            bool(last['C1']) if pd.notna(last['C1']) else None,
        "c2":            bool(last['C2']) if pd.notna(last['C2']) else None,
        "c3":            bool(last['ATR_Mult'] > 3) if pd.notna(last['ATR_Mult']) else None,
        "c4":            bool(last['C4']) if pd.notna(last['C4']) else None,
        "v1":            bool(last['SMA10V'] > last['SMA20V'] > last['SMA50V'])
                         if pd.notna(last['SMA10V']) and pd.notna(last['SMA20V']) and pd.notna(last['SMA50V'])
                         else None,
        "vol_ratio":     safe(100 * last['SMA20V'] / last['SMA50V'])
                         if pd.notna(last['SMA20V']) and pd.notna(last['SMA50V']) and last['SMA50V'] != 0
                         else None,
    }


R1_BENCHMARKS = ['SPY', 'QQQ', 'IWM', 'MDY']
R1_MIN_HITS   = 3   # bars out of last 5 that must satisfy the criterion
R1_LOOKBACK_DAYS = 60  # calendar days to fetch; covers 25+ trading days


def _compute_move_series(hist_rows) -> dict:
    """Return {date: move} for the given OHLCV rows (sorted chronologically)."""
    if len(hist_rows) < 16:
        return {}
    df = pd.DataFrame([{
        'date': r.date, 'high': r.high, 'low': r.low, 'close': r.close,
    } for r in hist_rows])
    df['tr'] = pd.concat([
        df['high'] - df['low'],
        (df['high'] - df['close'].shift(1)).abs(),
        (df['low']  - df['close'].shift(1)).abs(),
    ], axis=1).max(axis=1)
    df['atr14'] = df['tr'].rolling(14).mean()
    df['move']  = df['close'].diff(1) / df['atr14']
    valid = df.dropna(subset=['move'])
    return dict(zip(valid['date'], valid['move']))


def _recalculate_r1(db):
    """Cross-sectional R1: criterion met on ≥3 of the last 5 bars.
    Per-bar criterion: move > avg(SPY, QQQ) AND move > max(SPY, QQQ, IWM, MDY).
    """
    from collections import defaultdict

    cutoff = date.today() - timedelta(days=R1_LOOKBACK_DAYS)

    # Bulk-fetch recent OHLCV for all tickers in one query
    all_hist = (
        db.query(StockHistory.stock_id, StockHistory.date,
                 StockHistory.high, StockHistory.low, StockHistory.close)
        .filter(StockHistory.date >= cutoff)
        .order_by(StockHistory.stock_id, StockHistory.date)
        .all()
    )

    by_sid = defaultdict(list)
    for r in all_hist:
        by_sid[r.stock_id].append(r)

    stocks_meta = db.query(Stock.id, Stock.ticker).all()
    id_to_ticker = {s.id: s.ticker for s in stocks_meta}
    ticker_to_id = {s.ticker: s.id for s in stocks_meta}

    # Compute benchmark move series
    bench_moves = {}
    for ticker in R1_BENCHMARKS:
        sid = ticker_to_id.get(ticker)
        if sid is None or sid not in by_sid:
            print(f"  R1: no history found for benchmark {ticker}, skipping.")
            return
        bench_moves[ticker] = _compute_move_series(by_sid[sid])

    # Last 5 dates common to all 4 benchmarks
    common_dates = sorted(
        set(bench_moves['SPY']) & set(bench_moves['QQQ']) &
        set(bench_moves['IWM']) & set(bench_moves['MDY'])
    )[-5:]

    if len(common_dates) < R1_MIN_HITS:
        print(f"  R1: only {len(common_dates)} common benchmark dates, need ≥{R1_MIN_HITS}.")
        return

    # Per-date thresholds
    thresholds = {
        d: {
            'avg': (bench_moves['SPY'][d] + bench_moves['QQQ'][d]) / 2,
            'max': max(bench_moves[t][d] for t in R1_BENCHMARKS),
        }
        for d in common_dates
    }

    today = date.today()
    existing_r1_dates = {
        s.id: s.r1_date
        for s in db.query(Stock.id, Stock.r1_date).all()
    }

    # Evaluate each stock
    true_count = 0
    evaluated  = 0
    for stock_id, ticker in id_to_ticker.items():
        if ticker in R1_BENCHMARKS:
            db.query(Stock).filter(Stock.id == stock_id).update({"r1": None, "r1_date": None})
            continue

        move_series = _compute_move_series(by_sid.get(stock_id, []))
        if not move_series:
            db.query(Stock).filter(Stock.id == stock_id).update({"r1": None, "r1_date": None})
            continue

        hits = sum(
            1 for d in common_dates
            if d in move_series
            and move_series[d] > thresholds[d]['avg']
            and move_series[d] > thresholds[d]['max']
        )
        r1 = bool(hits >= R1_MIN_HITS)
        new_date = (existing_r1_dates.get(stock_id) or today) if r1 else None
        db.query(Stock).filter(Stock.id == stock_id).update({"r1": r1, "r1_date": new_date})
        if r1:
            true_count += 1
        evaluated += 1

    db.commit()
    print(f"  R1 updated: {true_count} TRUE out of {evaluated} tickers "
          f"(>={R1_MIN_HITS}/5 bars, dates {common_dates[0]} to {common_dates[-1]})")


def _recalculate_v2(db):
    """Cross-sectional V2: top 35th percentile of stored vol_ratio."""
    today = date.today()
    rows = db.query(Stock.id, Stock.vol_ratio, Stock.v2_date).all()
    ratios = {r.id: r.vol_ratio for r in rows if r.vol_ratio is not None}
    existing_dates = {r.id: r.v2_date for r in rows}

    if not ratios:
        return

    threshold = pd.Series(list(ratios.values())).quantile(0.65)
    for stock_id, ratio in ratios.items():
        is_true = bool(ratio >= threshold)
        new_date = (existing_dates.get(stock_id) or today) if is_true else None
        db.query(Stock).filter(Stock.id == stock_id).update({"v2": is_true, "v2_date": new_date})
    missing_ids = {r.id for r in rows} - set(ratios.keys())
    for stock_id in missing_ids:
        db.query(Stock).filter(Stock.id == stock_id).update({"v2": None, "v2_date": None})
    db.commit()
    true_count = sum(1 for v in ratios.values() if v >= threshold)
    print(f"  V2 updated: {true_count} TRUE out of {len(ratios)} tickers (threshold={threshold:.2f})")


def _insert_history_df(db, stock, df: pd.DataFrame):
    """Bulk-insert OHLCV rows from a pre-filtered DataFrame (Date column already a date object)."""
    def clean(v):
        return float(v) if pd.notna(v) else None

    db.bulk_save_objects([
        StockHistory(
            stock_id=stock.id,
            date=row["Date"],
            open=clean(row.get("Open")),
            high=clean(row.get("High")),
            low=clean(row.get("Low")),
            close=clean(row.get("Close")),
            volume=int(row["Volume"]) if pd.notna(row.get("Volume", float('nan'))) else 0,
        )
        for _, row in df.iterrows()
    ])


_BOOL_DATE_FIELDS = [
    ('c1', 'c1_date'),
    ('c2', 'c2_date'),
    ('c3', 'c3_date'),
    ('c4', 'c4_date'),
    ('v1', 'v1_date'),
]


def _update_trigger_dates(stock, params: dict, today: date):
    """Maintain trigger-date columns for boolean indicators.

    Rule:
      - Indicator just became True (or date was NULL): stamp today.
      - Indicator still True and date already set: keep the existing date
        (records when the current True-streak started).
      - Indicator is False/None: clear the date.
    """
    for flag, date_field in _BOOL_DATE_FIELDS:
        val = params.get(flag)
        if val:
            if getattr(stock, date_field) is None:
                setattr(stock, date_field, today)
            # else: already stamped — leave it unchanged
        else:
            setattr(stock, date_field, None)


def _refresh_indicators(db, stock) -> dict:
    """Load last INDICATOR_LOOKBACK rows, recompute all indicators, update the stock object."""
    rows = (
        db.query(StockHistory)
        .filter(StockHistory.stock_id == stock.id)
        .order_by(StockHistory.date.desc())
        .limit(INDICATOR_LOOKBACK)
        .all()
    )
    params = _recalculate_indicators(list(reversed(rows)))
    if params:
        for field, val in params.items():
            setattr(stock, field, val)
        _update_trigger_dates(stock, params, date.today())
    return params


def update_prices(resume: bool = False):
    from sqlalchemy import func as sqlfunc

    db = SessionLocal()
    try:
        stocks = db.query(Stock).order_by(Stock.ticker).all()
        if not stocks:
            print("No stocks in database.")
            return

        total = len(stocks)
        today = date.today()

        # ── Bulk-fetch latest stored date per ticker in one query ──────────────
        latest_date_by_id = dict(
            db.query(StockHistory.stock_id, sqlfunc.max(StockHistory.date))
            .group_by(StockHistory.stock_id)
            .all()
        )

        # ── Checkpoint / resume ────────────────────────────────────────────────
        if not resume:
            db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).delete()
            db.commit()
            start_idx = 0
        else:
            last_ticker = _get_checkpoint(db)
            ticker_list = [s.ticker for s in stocks]
            if last_ticker and last_ticker in ticker_list:
                start_idx = ticker_list.index(last_ticker) + 1
                print(f"Resuming from after '{last_ticker}' ({start_idx}/{total} done).")
            else:
                start_idx = 0

        pending = stocks[start_idx:]
        print(f"=== Updating {len(pending)} tickers ===")
        print("STAGE:Updating prices")
        print(f"PROGRESS:{start_idx}/{total}")

        # ── Classify pending tickers ───────────────────────────────────────────
        no_history   = [s for s in pending if s.id not in latest_date_by_id]
        needs_update = [s for s in pending if s.id in latest_date_by_id
                        and latest_date_by_id[s.id] < today]
        up_to_date   = [s for s in pending if s.id in latest_date_by_id
                        and latest_date_by_id[s.id] >= today]

        processed = start_idx + len(up_to_date)
        for s in up_to_date:
            print(f"  {s.ticker}: up to date")
        if up_to_date:
            _save_checkpoint(db, up_to_date[-1].ticker)
            print(f"PROGRESS:{processed}/{total}")

        # ── Full 2-year download for tickers with no history (rare) ───────────
        for stock in no_history:
            try:
                print(f"  {stock.ticker}: fetching full history…")
                raw = yf.Ticker(stock.ticker).history(period="2y")
                if not raw.empty:
                    df = raw.reset_index()
                    df['Date'] = pd.to_datetime(df['Date']).dt.date
                    _insert_history_df(db, stock, df)
                    db.commit()
                    params = _refresh_indicators(db, stock)
                    db.commit()
                    price_str = f"${params['price']:.2f}" if params.get("price") else "N/A"
                    print(f"  {stock.ticker}: +{len(df)} bars  {price_str}")
                else:
                    print(f"  {stock.ticker}: no data returned")
            except Exception as e:
                print(f"  {stock.ticker}: ERROR — {e}")
            processed += 1
            _save_checkpoint(db, stock.ticker)
            print(f"PROGRESS:{processed}/{total}")
            time.sleep(0.3)

        # ── Incremental batch download (the normal daily-update path) ──────────
        if needs_update:
            # Use the earliest missing date as the common start — most tickers
            # will share the same latest date so this downloads only new bars.
            min_latest  = min(latest_date_by_id[s.id] for s in needs_update)
            fetch_start = (min_latest + timedelta(days=1)).isoformat()
            fetch_end   = (today + timedelta(days=1)).isoformat()

            for batch_i in range(0, len(needs_update), BATCH_SIZE):
                batch   = needs_update[batch_i : batch_i + BATCH_SIZE]
                symbols = [s.ticker for s in batch]

                # ── Download batch ──
                try:
                    if len(symbols) == 1:
                        raw = yf.Ticker(symbols[0]).history(start=fetch_start, end=fetch_end)
                        if not raw.empty:
                            raw = raw.reset_index()
                            raw['Date'] = pd.to_datetime(raw['Date']).dt.date
                        ticker_dfs = {symbols[0]: raw if not raw.empty else pd.DataFrame()}
                    else:
                        raw = yf.download(
                            symbols,
                            start=fetch_start,
                            end=fetch_end,
                            group_by='ticker',
                            auto_adjust=True,
                            threads=True,
                            progress=False,
                        )
                        ticker_dfs = {}
                        for t in symbols:
                            try:
                                df = raw[t].dropna(how='all').reset_index()
                                df['Date'] = pd.to_datetime(df['Date']).dt.date
                                ticker_dfs[t] = df
                            except (KeyError, TypeError):
                                ticker_dfs[t] = pd.DataFrame()
                except Exception as e:
                    print(f"  Batch [{batch_i//BATCH_SIZE + 1}] download error: {e}")
                    ticker_dfs = {t: pd.DataFrame() for t in symbols}

                # ── Insert new bars ──
                inserted_any = False
                for stock in batch:
                    df = ticker_dfs.get(stock.ticker, pd.DataFrame())
                    if df.empty:
                        continue
                    cutoff = latest_date_by_id.get(stock.id)
                    if cutoff:
                        df = df[df['Date'] > cutoff]
                    if df.empty:
                        continue
                    try:
                        _insert_history_df(db, stock, df)
                        inserted_any = True
                    except Exception as e:
                        print(f"  {stock.ticker}: insert error — {e}")

                if inserted_any:
                    db.commit()

                # ── Recalculate indicators ──
                for stock in batch:
                    try:
                        params = _refresh_indicators(db, stock)
                        if params:
                            price_str = f"${params['price']:.2f}" if params.get("price") else "N/A"
                            chg_str   = (f"{params['daily_change']:+.2f}%"
                                         if params.get("daily_change") is not None else "")
                            df = ticker_dfs.get(stock.ticker, pd.DataFrame())
                            n  = len(df[df['Date'] > latest_date_by_id.get(stock.id, date.min)]) \
                                 if not df.empty else 0
                            print(f"  {stock.ticker}: +{n} bars  {price_str}  {chg_str}")
                    except Exception as e:
                        print(f"  {stock.ticker}: indicator error — {e}")

                db.commit()
                processed += len(batch)
                _save_checkpoint(db, batch[-1].ticker)
                print(f"PROGRESS:{processed}/{total}")
                time.sleep(0.5)   # one pause per batch instead of per ticker

        db.query(JobCheckpoint).filter(JobCheckpoint.job_id == JOB_ID).delete()
        db.commit()
        print(f"\nAll {total} tickers processed.")

        # V2: cross-sectional — top 35th percentile of 100*sma20v/sma50v
        print("\nRecalculating V2 (cross-sectional percentile)...")
        _recalculate_v2(db)

        # R1: cross-sectional — move > avg(SPY,QQQ) AND move > all benchmarks
        print("\nRecalculating R1 (benchmark relative strength)...")
        _recalculate_r1(db)

    except Exception as e:
        print(f"\nERROR: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
    finally:
        db.close()


if __name__ == "__main__":
    resume = "--resume" in sys.argv
    update_prices(resume=resume)
