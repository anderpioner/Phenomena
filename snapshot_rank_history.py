"""
Snapshot today's theme and subtheme rank positions from current daily_change values.

Run this after each price update:
    python snapshot_rank_history.py
"""
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import csv
from datetime import date as _date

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
    today = _date.today()
    csv_path = get_latest_themes_csv()
    print(f"Snapshotting ranks for {today} using {csv_path}")

    subtheme_tickers: dict[str, list[str]] = {}
    theme_tickers: dict[str, set[str]] = {}
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            code = row['subtheme_code']
            tickers = row['tickers'].split()
            subtheme_tickers[code] = tickers
            theme_name = row['subtheme_name'].split(' - ', 1)[0].strip()
            theme_tickers.setdefault(theme_name, set()).update(tickers)

    db = SessionLocal()
    try:
        stock_map = {s.ticker: s.daily_change for s in db.query(models.Stock).all()}

        # --- Subtheme ranks ---
        sub_avgs = []
        for code, tickers in subtheme_tickers.items():
            changes = [stock_map[t] for t in tickers if t in stock_map and stock_map[t] is not None]
            if changes:
                sub_avgs.append((code, sum(changes) / len(changes)))
        sub_avgs.sort(key=lambda x: x[1], reverse=True)
        sub_ins = sub_upd = 0
        for rank, (code, avg) in enumerate(sub_avgs, 1):
            existing = (
                db.query(models.SubthemeRankHistory)
                .filter(models.SubthemeRankHistory.date == today, models.SubthemeRankHistory.subtheme_code == code)
                .first()
            )
            if existing:
                existing.rank = rank; existing.avg_change = round(avg, 4); sub_upd += 1
            else:
                db.add(models.SubthemeRankHistory(date=today, subtheme_code=code, rank=rank, avg_change=round(avg, 4)))
                sub_ins += 1

        # --- Theme ranks ---
        theme_avgs = []
        for name, tickers in theme_tickers.items():
            changes = [stock_map[t] for t in tickers if t in stock_map and stock_map[t] is not None]
            if changes:
                theme_avgs.append((name, sum(changes) / len(changes)))
        theme_avgs.sort(key=lambda x: x[1], reverse=True)
        theme_ins = theme_upd = 0
        for rank, (name, avg) in enumerate(theme_avgs, 1):
            existing = (
                db.query(models.ThemeRankHistory)
                .filter(models.ThemeRankHistory.date == today, models.ThemeRankHistory.theme_name == name)
                .first()
            )
            if existing:
                existing.rank = rank; existing.avg_change = round(avg, 4); theme_upd += 1
            else:
                db.add(models.ThemeRankHistory(date=today, theme_name=name, rank=rank, avg_change=round(avg, 4)))
                theme_ins += 1

        db.commit()
        print(f"Themes:    ranked {len(theme_avgs)} — inserted {theme_ins}, updated {theme_upd}.")
        print(f"Subthemes: ranked {len(sub_avgs)} — inserted {sub_ins}, updated {sub_upd}.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
