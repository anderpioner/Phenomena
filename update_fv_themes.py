import csv
import html
import os
import time
from datetime import datetime
from typing import List, Tuple

import requests
from bs4 import BeautifulSoup

START_URL = "https://finviz.com/screener.ashx?v=111&f=subtheme_agriculturecropinputs"
OUTPUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fv_themes_data")
REQUEST_DELAY_SECONDS = 1.0

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/122.0.0.0 Safari/537.36"
    )
}


def build_subtheme_url(subtheme_code: str, row_start: int = 1) -> str:
    base = f"https://finviz.com/screener.ashx?v=111&f=subtheme_{subtheme_code}"
    if row_start > 1:
        return f"{base}&r={row_start}"
    return base


def get_soup(session: requests.Session, url: str) -> BeautifulSoup:
    response = session.get(url, headers=HEADERS, timeout=30)
    response.raise_for_status()
    return BeautifulSoup(response.text, "html.parser")


def extract_subthemes(soup: BeautifulSoup) -> List[Tuple[str, str]]:
    select = soup.find("select", id="fs_subtheme")
    if select is None:
        raise RuntimeError("Subtheme selector '#fs_subtheme' was not found.")

    subthemes: List[Tuple[str, str]] = []
    for option in select.find_all("option"):
        code = (option.get("value") or "").strip()
        name = html.unescape(option.get_text(" ", strip=True))
        if not code or code == "modal":
            continue
        subthemes.append((code, name))

    if not subthemes:
        raise RuntimeError("No subthemes were found in the page HTML.")

    return subthemes


def extract_tickers_from_table(soup: BeautifulSoup) -> List[str]:
    table = soup.find("table", class_="screener_table")
    if table is None:
        return []

    tickers: List[str] = []
    seen = set()
    for cell in table.find_all("td", attrs={"data-boxover-ticker": True}):
        ticker = (cell.get("data-boxover-ticker") or "").strip().upper()
        if ticker and ticker not in seen:
            seen.add(ticker)
            tickers.append(ticker)

    return tickers


def has_next_page(soup: BeautifulSoup, current_row_start: int) -> bool:
    next_row_start = current_row_start + 20
    for link in soup.find_all("a", href=True):
        href = link["href"]
        if "screener.ashx" not in href:
            continue
        if f"r={next_row_start}" in href:
            return True
    return False


def scrape_subtheme_tickers(session: requests.Session, subtheme_code: str) -> List[str]:
    all_tickers: List[str] = []
    seen = set()
    row_start = 1
    page_number = 1

    while True:
        url = build_subtheme_url(subtheme_code, row_start=row_start)
        print(f"    Page {page_number} -> {url}", flush=True)
        soup = get_soup(session, url)

        page_tickers = extract_tickers_from_table(soup)
        for ticker in page_tickers:
            if ticker not in seen:
                seen.add(ticker)
                all_tickers.append(ticker)

        print(
            f"      {len(page_tickers)} on page, {len(all_tickers)} unique total",
            flush=True,
        )

        if not has_next_page(soup, row_start):
            break

        row_start += 20
        page_number += 1
        time.sleep(REQUEST_DELAY_SECONDS)

    return all_tickers


def main() -> None:
    session = requests.Session()
    started_at = time.time()

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    output_file = os.path.join(OUTPUT_DIR, f"fv_themes_{datetime.now().strftime('%Y-%m-%d')}.csv")

    print(f"Loading subthemes from Finviz...", flush=True)
    start_soup = get_soup(session, START_URL)
    subthemes = extract_subthemes(start_soup)
    total = len(subthemes)
    print(f"Found {total} subthemes", flush=True)
    print(f"Output: {output_file}", flush=True)

    with open(output_file, "w", newline="", encoding="utf-8") as csv_file:
        writer = csv.writer(csv_file)
        writer.writerow(["subtheme_code", "subtheme_name", "ticker_count", "tickers"])

        for index, (code, name) in enumerate(subthemes, start=1):
            print(f"STAGE:{name}", flush=True)
            print(f"PROGRESS:{index}/{total}", flush=True)
            subtheme_started = time.time()
            print(
                f"[{index}/{total}] {name} ({code})",
                flush=True,
            )

            try:
                tickers = scrape_subtheme_tickers(session, code)
                writer.writerow([code, name, len(tickers), " ".join(tickers)])
                csv_file.flush()
                elapsed = time.time() - subtheme_started
                print(
                    f"  -> {len(tickers)} tickers in {elapsed:.1f}s",
                    flush=True,
                )
            except Exception as exc:
                writer.writerow([code, name, 0, ""])
                csv_file.flush()
                print(f"  -> error: {exc}", flush=True)

            time.sleep(REQUEST_DELAY_SECONDS)

    total_elapsed = time.time() - started_at
    print(f"Done. {total} subthemes written to {output_file} in {total_elapsed:.1f}s", flush=True)


if __name__ == "__main__":
    main()
