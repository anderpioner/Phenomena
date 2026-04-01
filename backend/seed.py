"""
Single-phase seed: processes tickers alphabetically, one checkpoint (last completed ticker).

Run fresh:  python -u seed_data.py
Resume:     python -u seed_data.py --resume
"""
import sys
import time
import traceback
from datetime import datetime

import pandas as pd
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from backend.database import engine, Base, SessionLocal
from backend.models import Stock, StockHistory, JobCheckpoint
from backend.services import fetch_stock_data

SEED_JOB_ID = "seed_database"


# ── helpers ──────────────────────────────────────────────────────────────────

def _load_tickers(filepath: str) -> list[str]:
    df = pd.read_excel(filepath)
    col = next((c for c in df.columns if str(c).lower() in ["ticker", "symbol"]), df.columns[0])
    return sorted(df[col].dropna().astype(str).tolist())


def _reset_stock_tables(db):
    db.close()
    StockHistory.__table__.drop(bind=engine, checkfirst=True)
    Stock.__table__.drop(bind=engine, checkfirst=True)
    Base.metadata.create_all(bind=engine)
    return SessionLocal()


def _save_stock(db, ticker: str, params: dict, hist: pd.DataFrame):
    stmt = sqlite_insert(Stock).values(ticker=ticker, **params)
    stmt = stmt.on_conflict_do_update(index_elements=["ticker"], set_=params)
    db.execute(stmt)
    db.commit()
    stock = db.query(Stock).filter(Stock.ticker == ticker).first()

    def clean(v):
        return float(v) if pd.notna(v) else None

    db.query(StockHistory).filter(StockHistory.stock_id == stock.id).delete()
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


def _get_checkpoint(db) -> str | None:
    cp = db.query(JobCheckpoint).filter(JobCheckpoint.job_id == SEED_JOB_ID).first()
    return cp.checkpoint if cp else None


def _save_checkpoint(db, ticker: str):
    cp = db.query(JobCheckpoint).filter(JobCheckpoint.job_id == SEED_JOB_ID).first()
    if cp:
        cp.checkpoint = ticker
        cp.completed_at = datetime.utcnow()
    else:
        db.add(JobCheckpoint(job_id=SEED_JOB_ID, checkpoint=ticker, completed_at=datetime.utcnow()))
    db.commit()


# ── main entry ────────────────────────────────────────────────────────────────

def seed_data(filepath: str = "tickers_usa.xlsx", resume: bool = False):
    db = SessionLocal()
    try:
        tickers = _load_tickers(filepath)
        total   = len(tickers)

        if not resume:
            print("Fresh start — resetting stock tables and clearing checkpoints...")
            db.query(JobCheckpoint).filter(
                JobCheckpoint.job_id.in_(["seed_plan", SEED_JOB_ID])
            ).delete(synchronize_session=False)
            db.commit()
            db = _reset_stock_tables(db)
            start_idx = 0
        else:
            # Clear any leftover Phase-1 artifacts from the old two-phase seed
            db.query(JobCheckpoint).filter(
                JobCheckpoint.job_id == "seed_plan"
            ).delete(synchronize_session=False)
            db.commit()

            last_ticker = _get_checkpoint(db)
            if last_ticker and last_ticker in tickers:
                start_idx = tickers.index(last_ticker) + 1
                print(f"Resuming from after '{last_ticker}' ({start_idx}/{total} done).")
            else:
                start_idx = 0
                print("No checkpoint found — starting from beginning.")

        remaining = total - start_idx
        print(f"=== Seeding {remaining} tickers (alphabetical order) ===")
        print("STAGE:Seeding tickers")
        print(f"PROGRESS:{start_idx}/{total}")

        for i, ticker in enumerate(tickers[start_idx:], start=start_idx):
            params, hist = fetch_stock_data(ticker)
            if params and hist is not None:
                _save_stock(db, ticker, params, hist)
                price_str = f"${params['price']:.2f}" if params.get("price") else "N/A"
                chg_str   = f"{params['daily_change']:+.2f}%" if params.get("daily_change") is not None else ""
                print(f"  [{i+1}/{total}] {ticker}: {price_str}  {chg_str}")
            else:
                print(f"  [{i+1}/{total}] {ticker}: SKIP — no data")

            _save_checkpoint(db, ticker)
            print(f"PROGRESS:{i+1}/{total}")
            time.sleep(1)

        # All done — clear checkpoint
        db.query(JobCheckpoint).filter(
            JobCheckpoint.job_id.in_(["seed_plan", SEED_JOB_ID])
        ).delete(synchronize_session=False)
        db.commit()
        print(f"\nSeeding complete. {total} tickers processed.")

    except Exception:
        traceback.print_exc()
        sys.exit(1)
    finally:
        db.close()


if __name__ == "__main__":
    import os
    path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "tickers_usa.xlsx")
    if not os.path.exists(path):
        path = "tickers_usa.xlsx"
    resume = "--resume" in sys.argv
    seed_data(path, resume=resume)
