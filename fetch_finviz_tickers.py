"""
Pulls the full USA stock universe (ex-ETFs/funds) from Finviz Elite export
and saves it as a tickers source file for seed_data.py.

Usage:
    python fetch_finviz_tickers.py
"""
import csv
import io
import json
import os
from datetime import date

import pandas as pd
import requests

PROJECT_ROOT = os.path.dirname(os.path.abspath(__file__))
SOURCES_DIR = os.path.join(PROJECT_ROOT, "tickers_sources")
EXPORT_URL = "https://elite.finviz.com/export.ashx?v=111&f=ind_stocksonly&auth={auth}"


def fetch_tickers() -> pd.DataFrame:
    with open(os.path.join(PROJECT_ROOT, "config.json")) as f:
        auth = json.load(f)["finviz_auth"].strip()
    if not auth:
        raise RuntimeError("finviz_auth not set in config.json")

    resp = requests.get(EXPORT_URL.format(auth=auth), timeout=60)
    resp.raise_for_status()
    rows = list(csv.reader(io.StringIO(resp.text)))
    header, data = rows[0], rows[1:]
    df = pd.DataFrame(data, columns=header)
    df = df[df["Ticker"].str.strip() != ""]
    return df


def main():
    df = fetch_tickers()
    os.makedirs(SOURCES_DIR, exist_ok=True)

    dated_path = os.path.join(SOURCES_DIR, f"tickers_{date.today().strftime('%Y%m%d')}.xlsx")
    df.to_excel(dated_path, index=False)

    root_path = os.path.join(PROJECT_ROOT, "tickers_usa.xlsx")
    df.to_excel(root_path, index=False)

    print(f"{len(df)} tickers fetched.")
    print(f"Saved: {dated_path}")
    print(f"Saved: {root_path} (used by seed_data.py)")


if __name__ == "__main__":
    main()
