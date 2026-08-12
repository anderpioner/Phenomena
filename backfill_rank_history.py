"""
Backfill theme and subtheme rank history from existing stock_history data.

Derives daily % change per ticker from consecutive close prices, averages
them per theme/subtheme, ranks all themes/subthemes, and writes the results
to the theme_rank_history and subtheme_rank_history tables (last ~22 trading days).

Run once after seeding the database:
    python backfill_rank_history.py
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import csv
from collections import defaultdict

from backend.database import SessionLocal
from backend import models


def get_latest_themes_csv() -> str:
    project_root = os.path.dirname(os.path.abspath(__file__))
    themes_dir = os.path.join(project_root, "fv_themes_data")
    fallback = os.path.join(project_root, "finviz_subthemes_tickers.csv")
    if os.path.isdir(themes_dir):
        candidates = sorted(
            (f for f in os.listdir(themes_dir) if f.startswith("fv_themes_") and f.endswith(".csv")),
            reverse=True,
        )
        if candidates:
            return os.path.join(themes_dir, candidates[0])
    return fallback


def main():
    csv_path = get_latest_themes_csv()
    print(f"Using themes CSV: {csv_path}")

    # Load subtheme_code → tickers and theme_name → unique tickers
    subtheme_tickers: dict[str, list[str]] = {}
    theme_tickers: dict[str, set[str]] = {}
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            code = row['subtheme_code']
            tickers = row['tickers'].split()
            subtheme_tickers[code] = tickers
            theme_name = row['subtheme_name'].split(' - ', 1)[0].strip()
            theme_tickers.setdefault(theme_name, set()).update(tickers)

    all_tickers: set[str] = {t for tickers in subtheme_tickers.values() for t in tickers}
    print(f"Loaded {len(subtheme_tickers)} subthemes, {len(theme_tickers)} themes, {len(all_tickers)} unique tickers")

    db = SessionLocal()
    try:
        # ticker → stock_id
        stocks = db.query(models.Stock).filter(models.Stock.ticker.in_(all_tickers)).all()
        ticker_to_id = {s.ticker: s.id for s in stocks}
        id_to_ticker = {v: k for k, v in ticker_to_id.items()}
        print(f"Found {len(ticker_to_id)} matching stocks in DB")

        # Fetch history ordered by (stock_id, date)
        history_rows = (
            db.query(models.StockHistory)
            .filter(models.StockHistory.stock_id.in_(ticker_to_id.values()))
            .order_by(models.StockHistory.stock_id, models.StockHistory.date)
            .all()
        )
        print(f"Loaded {len(history_rows)} history rows")

        # Group by stock_id: [(date, close), ...]
        stock_closes: dict[int, list[tuple]] = defaultdict(list)
        for r in history_rows:
            if r.close is not None:
                stock_closes[r.stock_id].append((r.date, r.close))

        # Build {date: {ticker: daily_change%}} from consecutive closes
        changes_by_date: dict = defaultdict(dict)
        for stock_id, date_closes in stock_closes.items():
            ticker = id_to_ticker.get(stock_id)
            if not ticker:
                continue
            for i in range(1, len(date_closes)):
                dt = date_closes[i][0]
                close = date_closes[i][1]
                prev_close = date_closes[i - 1][1]
                if prev_close and prev_close != 0:
                    changes_by_date[dt][ticker] = (close - prev_close) / prev_close * 100

        all_dates = sorted(changes_by_date.keys())
        recent_dates = all_dates[-22:]  # last ~22 trading days
        print(f"Computing ranks for {len(recent_dates)} dates: {recent_dates[0]} to {recent_dates[-1]}")

        sub_ins = sub_upd = theme_ins = theme_upd = 0
        for dt in recent_dates:
            day_changes = changes_by_date[dt]

            # Subtheme ranks
            sub_avgs = []
            for code, tickers in subtheme_tickers.items():
                ch = [day_changes[t] for t in tickers if t in day_changes]
                if ch:
                    sub_avgs.append((code, sum(ch) / len(ch)))
            sub_avgs.sort(key=lambda x: x[1], reverse=True)
            for rank, (code, avg) in enumerate(sub_avgs, 1):
                existing = (
                    db.query(models.SubthemeRankHistory)
                    .filter(models.SubthemeRankHistory.date == dt, models.SubthemeRankHistory.subtheme_code == code)
                    .first()
                )
                if existing:
                    existing.rank = rank; existing.avg_change = round(avg, 4); sub_upd += 1
                else:
                    db.add(models.SubthemeRankHistory(date=dt, subtheme_code=code, rank=rank, avg_change=round(avg, 4)))
                    sub_ins += 1

            # Theme ranks
            theme_avgs = []
            for name, tickers in theme_tickers.items():
                ch = [day_changes[t] for t in tickers if t in day_changes]
                if ch:
                    theme_avgs.append((name, sum(ch) / len(ch)))
            theme_avgs.sort(key=lambda x: x[1], reverse=True)
            for rank, (name, avg) in enumerate(theme_avgs, 1):
                existing = (
                    db.query(models.ThemeRankHistory)
                    .filter(models.ThemeRankHistory.date == dt, models.ThemeRankHistory.theme_name == name)
                    .first()
                )
                if existing:
                    existing.rank = rank; existing.avg_change = round(avg, 4); theme_upd += 1
                else:
                    db.add(models.ThemeRankHistory(date=dt, theme_name=name, rank=rank, avg_change=round(avg, 4)))
                    theme_ins += 1

            db.commit()
            print(f"  {dt}: ranked {len(theme_avgs)} themes, {len(sub_avgs)} subthemes")

        print(f"\nDone. Themes: inserted {theme_ins}, updated {theme_upd}. Subthemes: inserted {sub_ins}, updated {sub_upd}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
