from fastapi import FastAPI, Depends, HTTPException, BackgroundTasks, Request
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from sqlalchemy import desc
from typing import List
from datetime import datetime, timezone, timedelta
import asyncio
import subprocess
import os
import csv
import sys
import io
import json
import time as _time
import urllib.request

from backend import models, schemas, database

app = FastAPI(title="Stock Watchlist API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Create tables
models.Base.metadata.create_all(bind=database.engine)

# Add columns if they don't exist (for existing databases)
from sqlalchemy import text
with database.engine.connect() as conn:
    for col_def in [
        "ALTER TABLE stocks ADD COLUMN description TEXT",
        "ALTER TABLE stocks ADD COLUMN c1 INTEGER",
        "ALTER TABLE stocks ADD COLUMN c2 INTEGER",
        "ALTER TABLE stocks ADD COLUMN c3 INTEGER",
        "ALTER TABLE stocks ADD COLUMN v1 INTEGER",
        "ALTER TABLE stocks ADD COLUMN vol_ratio REAL",
        "ALTER TABLE stocks ADD COLUMN v2 INTEGER",
        "ALTER TABLE stocks ADD COLUMN r1 INTEGER",
        "ALTER TABLE stocks ADD COLUMN c4 INTEGER",
        "ALTER TABLE stocks ADD COLUMN name TEXT",
        "ALTER TABLE stocks ADD COLUMN c1_date TEXT",
        "ALTER TABLE stocks ADD COLUMN c2_date TEXT",
        "ALTER TABLE stocks ADD COLUMN c3_date TEXT",
        "ALTER TABLE stocks ADD COLUMN c4_date TEXT",
        "ALTER TABLE stocks ADD COLUMN v1_date TEXT",
        "ALTER TABLE stocks ADD COLUMN v2_date TEXT",
        "ALTER TABLE stocks ADD COLUMN r1_date TEXT",
        "CREATE TABLE IF NOT EXISTS bulklist (id INTEGER PRIMARY KEY AUTOINCREMENT, ticker TEXT UNIQUE NOT NULL)",
        "CREATE TABLE IF NOT EXISTS news_items (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT UNIQUE NOT NULL, ticker TEXT NOT NULL, source TEXT, pub_dt TEXT NOT NULL, title TEXT NOT NULL, fetched_at TEXT)",
        "CREATE INDEX IF NOT EXISTS ix_news_items_pub_dt ON news_items (pub_dt)",
        "CREATE INDEX IF NOT EXISTS ix_news_items_ticker ON news_items (ticker)",
        "CREATE TABLE IF NOT EXISTS theme_rank_history (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, theme_name TEXT NOT NULL, rank INTEGER NOT NULL, avg_change REAL NOT NULL, UNIQUE(date, theme_name))",
        "CREATE INDEX IF NOT EXISTS ix_trh_date ON theme_rank_history (date)",
        "CREATE INDEX IF NOT EXISTS ix_trh_name ON theme_rank_history (theme_name)",
        "CREATE TABLE IF NOT EXISTS subtheme_rank_history (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, subtheme_code TEXT NOT NULL, rank INTEGER NOT NULL, avg_change REAL NOT NULL, UNIQUE(date, subtheme_code))",
        "CREATE INDEX IF NOT EXISTS ix_srh_date ON subtheme_rank_history (date)",
        "CREATE INDEX IF NOT EXISTS ix_srh_code ON subtheme_rank_history (subtheme_code)",
    ]:
        try:
            conn.execute(text(col_def))
            conn.commit()
        except Exception:
            pass  # Column already exists

# Static files for the frontend
frontend_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "frontend")
if os.path.exists(frontend_dir):
    app.mount("/ui", StaticFiles(directory=frontend_dir), name="ui")

# --- Config (config.json in project root) ---

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_CONFIG_PATH = os.path.join(PROJECT_ROOT, "config.json")


def _read_config() -> dict:
    try:
        with open(_CONFIG_PATH) as f:
            return json.load(f)
    except Exception:
        return {}


def _write_config(updates: dict):
    cfg = _read_config()
    cfg.update(updates)
    with open(_CONFIG_PATH, "w") as f:
        json.dump(cfg, f, indent=2)


# --- Eastern timezone (handles DST via zoneinfo; falls back to UTC-4/EDT on Windows without tzdata) ---

try:
    from zoneinfo import ZoneInfo
    _EASTERN = ZoneInfo("America/New_York")
except Exception:
    _EASTERN = timezone(timedelta(hours=-4))  # EDT fallback


def _now_eastern() -> datetime:
    return datetime.now(_EASTERN)


def _localize_eastern(dt_naive: datetime) -> datetime:
    return dt_naive.replace(tzinfo=_EASTERN)


# --- FV Themes CSV Resolution ---
_FV_THEMES_DIR = os.path.join(PROJECT_ROOT, "fv_themes_data")
_FV_THEMES_FALLBACK = os.path.join(PROJECT_ROOT, "finviz_subthemes_tickers.csv")


def get_latest_themes_csv() -> str:
    """Return the most recently dated fv_themes_YYYY-MM-DD.csv, or the legacy fallback."""
    if os.path.isdir(_FV_THEMES_DIR):
        candidates = sorted(
            (f for f in os.listdir(_FV_THEMES_DIR) if f.startswith("fv_themes_") and f.endswith(".csv")),
            reverse=True,
        )
        if candidates:
            return os.path.join(_FV_THEMES_DIR, candidates[0])
    return _FV_THEMES_FALLBACK


# --- Job Management ---

job_registry = {
    "update_prices": {
        "id": "update_prices",
        "name": "Update Prices & Indicators",
        "description": "Fetches latest prices and indicators for all stocks from Yahoo Finance, grouped by industry. Resumes from last completed industry if interrupted.",
        "command": [sys.executable, "-u", "backend/update_prices.py"],
        "warning": None,
        "status": "idle",
        "output": None,
        "progress": None,
    },
    "backfill_descriptions": {
        "id": "backfill_descriptions",
        "name": "Backfill Descriptions",
        "description": "Fetches and overwrites company descriptions from Yahoo Finance for all stocks.",
        "command": [sys.executable, "-u", "backfill_descriptions.py"],
        "warning": None,
        "status": "idle",
        "output": None,
        "progress": None,
    },
    "seed_database": {
        "id": "seed_database",
        "name": "Seed Database",
        "description": "Repopulates the database from the tickers file with 2 years of history. Tickers are processed alphabetically. Use the Resume button to continue from the last completed ticker if interrupted.",
        "command": [sys.executable, "-u", "seed_data.py"],
        "warning": "Destructive — resets stock tables on a fresh run.",
        "status": "idle",
        "output": None,
        "progress": None,
    },
    "update_fv_themes": {
        "id": "update_fv_themes",
        "name": "Update FV Themes",
        "description": "Re-scrapes Finviz and saves a dated snapshot to fv_themes_data/. The app automatically uses the most recent file.",
        "command": [sys.executable, "-u", "update_fv_themes.py"],
        "warning": None,
        "status": "idle",
        "output": None,
        "progress": None,
    },
    "update_eps_revenue": {
        "id": "update_eps_revenue",
        "name": "Update EPS & Revenue",
        "description": "Fetches quarterly EPS and Revenue (actuals + next-quarter estimates) for all stocks from Finvizfinance and Yahoo Finance. Resumes from last completed ticker if interrupted.",
        "command": [sys.executable, "-u", "update_eps_revenue.py"],
        "warning": None,
        "status": "idle",
        "output": None,
        "progress": None,
    },
    "backfill_rank_history": {
        "id": "backfill_rank_history",
        "name": "Backfill Theme Rank History",
        "description": "Derives historical subtheme rank positions from stock_history data (last ~22 trading days). Run once after seeding, then use 'Snapshot Theme Ranks' daily.",
        "command": [sys.executable, "-u", "backfill_rank_history.py"],
        "warning": None,
        "status": "idle",
        "output": None,
        "progress": None,
    },
    "snapshot_rank_history": {
        "id": "snapshot_rank_history",
        "name": "Snapshot Theme Ranks",
        "description": "Records today's subtheme rank positions from current daily_change values. Run this after each price update.",
        "command": [sys.executable, "-u", "snapshot_rank_history.py"],
        "warning": None,
        "status": "idle",
        "output": None,
        "progress": None,
    },
}


def _load_job_runs(db: Session) -> dict:
    return {r.job_id: r for r in db.query(models.JobRun).all()}


def _has_checkpoints(job_id: str, db: Session) -> bool:
    return db.query(models.JobCheckpoint).filter(
        models.JobCheckpoint.job_id == job_id
    ).first() is not None


def _job_response(job: dict, run: "models.JobRun | None", has_checkpoints: bool = False) -> dict:
    j = dict(job)
    j["last_run"] = run.last_run.isoformat() if run and run.last_run else None
    j["last_status"] = run.last_status if run else None
    j["duration_s"] = run.duration_s if run else None
    j["progress"] = job.get("progress")
    j["has_checkpoints"] = has_checkpoints
    return j


async def _run_job(job_id: str, command: list = None):
    job = job_registry[job_id]
    cmd = command if command is not None else job["command"]
    started = datetime.now(timezone.utc)
    job["output"] = ""
    job["progress"] = None
    try:
        loop = asyncio.get_event_loop()

        def run_subprocess():
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                cwd=PROJECT_ROOT,
            )
            for raw_line in iter(proc.stdout.readline, b""):
                line = raw_line.decode("utf-8", errors="replace")
                if line.startswith("PROGRESS:"):
                    try:
                        parts = line.strip().split(":")[1].split("/")
                        current, total = int(parts[0]), int(parts[1])
                        pct = round(current / total * 100, 1) if total else 0
                        prev = job["progress"] or {}
                        job["progress"] = {
                            "current": current,
                            "total": total,
                            "pct": pct,
                            "stage": prev.get("stage", ""),
                        }
                    except Exception:
                        pass
                elif line.startswith("STAGE:"):
                    stage = line.strip().split(":", 1)[1]
                    prev = job["progress"] or {}
                    job["progress"] = {
                        "current": prev.get("current", 0),
                        "total": prev.get("total", 0),
                        "pct": prev.get("pct", 0),
                        "stage": stage,
                    }
                else:
                    job["output"] += line
                    if len(job["output"]) > 10000:
                        job["output"] = job["output"][-10000:]
            proc.stdout.close()
            proc.wait()
            return proc.returncode

        returncode = await loop.run_in_executor(None, run_subprocess)
        job["status"] = "success" if returncode == 0 else "error"
    except Exception as e:
        job["status"] = "error"
        job["output"] += f"\nException: {e}"
    finally:
        elapsed = round((datetime.now(timezone.utc) - started).total_seconds(), 1)
        db = database.SessionLocal()
        try:
            run = db.query(models.JobRun).filter(models.JobRun.job_id == job_id).first()
            if run is None:
                run = models.JobRun(job_id=job_id)
                db.add(run)
            run.last_run = started
            run.last_status = job["status"]
            run.duration_s = elapsed
            db.commit()
        except Exception:
            db.rollback()
        finally:
            db.close()


@app.get("/api/jobs")
def list_jobs(db: Session = Depends(database.get_db)):
    runs = _load_job_runs(db)
    return [
        _job_response(job, runs.get(job["id"]), _has_checkpoints(job["id"], db))
        for job in job_registry.values()
    ]


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str, db: Session = Depends(database.get_db)):
    if job_id not in job_registry:
        raise HTTPException(status_code=404, detail="Job not found")
    run = db.query(models.JobRun).filter(models.JobRun.job_id == job_id).first()
    return _job_response(job_registry[job_id], run, _has_checkpoints(job_id, db))


@app.post("/api/jobs/{job_id}/run", status_code=202)
async def run_job(job_id: str, background_tasks: BackgroundTasks, resume: bool = False):
    if job_id not in job_registry:
        raise HTTPException(status_code=404, detail="Job not found")
    job = job_registry[job_id]
    if job["status"] == "running":
        raise HTTPException(status_code=409, detail="Job already running")
    job["status"] = "running"
    job["output"] = None
    cmd = list(job["command"])
    if resume:
        cmd.append("--resume")
    background_tasks.add_task(_run_job, job_id, cmd)
    return {"status": "accepted", "job_id": job_id}

@app.get("/api/stocks/count")
def count_stocks(db: Session = Depends(database.get_db)):
    return {"total": db.query(models.Stock).count()}


def _attach_revenue_growth(stocks: list, db: Session) -> list:
    tickers = [stock.ticker for stock in stocks]
    if not tickers:
        return stocks

    rows = (
        db.query(models.StockEpsRevenue)
        .filter(
            models.StockEpsRevenue.ticker.in_(tickers),
            models.StockEpsRevenue.is_estimate.is_(False),
        )
        .order_by(models.StockEpsRevenue.ticker, desc(models.StockEpsRevenue.quarter_end))
        .all()
    )

    growth_by_ticker = {}
    eps_by_ticker = {}
    for row in rows:
        rev_values = growth_by_ticker.setdefault(row.ticker, [])
        if len(rev_values) < 4:
            rev_values.append(row.revenue_yoy)
        eps_values = eps_by_ticker.setdefault(row.ticker, [])
        if len(eps_values) < 4:
            eps_values.append(row.eps_yoy)

    for stock in stocks:
        ordered_growth = list(reversed(growth_by_ticker.get(stock.ticker, [])))
        padded_growth = [None] * (4 - len(ordered_growth)) + ordered_growth
        stock.rev_growth_q1 = padded_growth[0]
        stock.rev_growth_q2 = padded_growth[1]
        stock.rev_growth_q3 = padded_growth[2]
        stock.rev_growth_q4 = padded_growth[3]

        ordered_eps = list(reversed(eps_by_ticker.get(stock.ticker, [])))
        padded_eps = [None] * (4 - len(ordered_eps)) + ordered_eps
        stock.eps_growth_q1 = padded_eps[0]
        stock.eps_growth_q2 = padded_eps[1]
        stock.eps_growth_q3 = padded_eps[2]
        stock.eps_growth_q4 = padded_eps[3]

    return stocks


@app.get("/api/stocks", response_model=List[schemas.StockList])
def read_stocks(skip: int = 0, limit: int = 100, db: Session = Depends(database.get_db)):
    stocks = db.query(models.Stock).offset(skip).limit(limit).all()
    return _attach_revenue_growth(stocks, db)


class TickerListBody(BaseModel):
    tickers: List[str]

@app.post("/api/stocks/by-tickers", response_model=List[schemas.StockList])
def stocks_by_tickers(body: TickerListBody, db: Session = Depends(database.get_db)):
    tickers = [t.strip().upper() for t in body.tickers if t.strip()]
    if not tickers:
        return []
    stocks = db.query(models.Stock).filter(models.Stock.ticker.in_(tickers)).all()
    return _attach_revenue_growth(stocks, db)

@app.get("/api/stocks/{stock_id}", response_model=schemas.Stock)
def read_stock(stock_id: int, db: Session = Depends(database.get_db)):
    stock = db.query(models.Stock).filter(models.Stock.id == stock_id).first()
    if stock is None:
        raise HTTPException(status_code=404, detail="Stock not found")
    return stock

@app.get("/api/stocks/{stock_id}/history", response_model=List[schemas.StockHistory])
def read_stock_history(stock_id: int, skip: int = 0, limit: int = 100, db: Session = Depends(database.get_db)):
    history = db.query(models.StockHistory).filter(models.StockHistory.stock_id == stock_id).order_by(models.StockHistory.date.desc()).offset(skip).limit(limit).all()
    return history

@app.get("/api/themes/performance")
def get_themes_performance(db: Session = Depends(database.get_db)):
    csv_path = get_latest_themes_csv()

    # Build theme -> unique tickers mapping
    theme_tickers: dict = {}
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            theme_name = row['subtheme_name'].split(' - ', 1)[0].strip()
            if theme_name not in theme_tickers:
                theme_tickers[theme_name] = set()
            theme_tickers[theme_name].update(row['tickers'].split())

    # Fetch all stocks once
    stock_map = {s.ticker: s for s in db.query(models.Stock).all()}

    result = []
    for theme_name, tickers in theme_tickers.items():
        matched = [(t, stock_map[t]) for t in tickers if t in stock_map]
        if not matched:
            continue

        changes = [(t, s.daily_change) for t, s in matched if s.daily_change is not None]
        if not changes:
            continue

        avg_change = sum(c for _, c in changes) / len(changes)
        gainers = sorted([(t, c) for t, c in changes if c > 0], key=lambda x: x[1], reverse=True)[:5]
        losers = sorted([(t, c) for t, c in changes if c < 0], key=lambda x: x[1])[:5]

        result.append({
            "name": theme_name,
            "avg_change": round(avg_change, 2),
            "stock_count": len(matched),
            "gainers": [{"ticker": t, "change": round(c, 2)} for t, c in gainers],
            "losers": [{"ticker": t, "change": round(c, 2)} for t, c in losers],
        })

    result.sort(key=lambda x: x["avg_change"], reverse=True)
    return result

# --- User Themes ---

@app.get("/api/user-themes", response_model=List[schemas.UserThemeOut])
def get_user_themes(db: Session = Depends(database.get_db)):
    return db.query(models.UserTheme).all()

@app.post("/api/user-themes", response_model=schemas.UserThemeOut, status_code=201)
def create_user_theme(body: schemas.UserThemeCreate, db: Session = Depends(database.get_db)):
    if db.query(models.UserTheme).filter(models.UserTheme.name == body.name).first():
        raise HTTPException(status_code=409, detail="Theme name already exists")
    theme = models.UserTheme(name=body.name)
    db.add(theme)
    db.commit()
    db.refresh(theme)
    return theme

@app.put("/api/user-themes/{theme_id}", response_model=schemas.UserThemeOut)
def rename_user_theme(theme_id: int, body: schemas.RenameRequest, db: Session = Depends(database.get_db)):
    theme = db.query(models.UserTheme).filter(models.UserTheme.id == theme_id).first()
    if not theme:
        raise HTTPException(status_code=404, detail="Theme not found")
    theme.name = body.name
    db.commit()
    db.refresh(theme)
    return theme

@app.delete("/api/user-themes/{theme_id}", status_code=204)
def delete_user_theme(theme_id: int, db: Session = Depends(database.get_db)):
    theme = db.query(models.UserTheme).filter(models.UserTheme.id == theme_id).first()
    if not theme:
        raise HTTPException(status_code=404, detail="Theme not found")
    db.delete(theme)
    db.commit()

@app.post("/api/user-themes/{theme_id}/subthemes", response_model=schemas.UserSubthemeOut, status_code=201)
def add_user_subtheme(theme_id: int, body: schemas.UserSubthemeCreate, db: Session = Depends(database.get_db)):
    if not db.query(models.UserTheme).filter(models.UserTheme.id == theme_id).first():
        raise HTTPException(status_code=404, detail="Theme not found")
    sub = models.UserSubtheme(theme_id=theme_id, name=body.name)
    db.add(sub)
    db.commit()
    db.refresh(sub)
    return sub

@app.put("/api/user-themes/{theme_id}/subthemes/{sub_id}", response_model=schemas.UserSubthemeOut)
def rename_user_subtheme(theme_id: int, sub_id: int, body: schemas.RenameRequest, db: Session = Depends(database.get_db)):
    sub = db.query(models.UserSubtheme).filter(models.UserSubtheme.id == sub_id, models.UserSubtheme.theme_id == theme_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subtheme not found")
    sub.name = body.name
    db.commit()
    db.refresh(sub)
    return sub

@app.delete("/api/user-themes/{theme_id}/subthemes/{sub_id}", status_code=204)
def delete_user_subtheme(theme_id: int, sub_id: int, db: Session = Depends(database.get_db)):
    sub = db.query(models.UserSubtheme).filter(models.UserSubtheme.id == sub_id, models.UserSubtheme.theme_id == theme_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subtheme not found")
    db.delete(sub)
    db.commit()

@app.post("/api/user-themes/{theme_id}/subthemes/{sub_id}/tickers", response_model=schemas.UserSubthemeTickerOut, status_code=201)
def add_ticker_to_subtheme(theme_id: int, sub_id: int, body: schemas.UserTickerAdd, db: Session = Depends(database.get_db)):
    sub = db.query(models.UserSubtheme).filter(models.UserSubtheme.id == sub_id, models.UserSubtheme.theme_id == theme_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subtheme not found")
    ticker = body.ticker.upper().strip()
    existing = db.query(models.UserSubthemeTicker).filter(
        models.UserSubthemeTicker.subtheme_id == sub_id,
        models.UserSubthemeTicker.ticker == ticker
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail="Ticker already in subtheme")
    entry = models.UserSubthemeTicker(subtheme_id=sub_id, ticker=ticker)
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry

@app.post("/api/user-themes/{theme_id}/subthemes/{sub_id}/tickers/bulk", response_model=schemas.BulkTickerResult)
def bulk_add_tickers_to_subtheme(theme_id: int, sub_id: int, body: schemas.BulkTickerAdd, db: Session = Depends(database.get_db)):
    sub = db.query(models.UserSubtheme).filter(models.UserSubtheme.id == sub_id, models.UserSubtheme.theme_id == theme_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subtheme not found")
    existing = {r.ticker for r in db.query(models.UserSubthemeTicker).filter(models.UserSubthemeTicker.subtheme_id == sub_id).all()}
    added, skipped, tickers_added = 0, 0, []
    for raw in body.tickers:
        ticker = raw.upper().strip()
        if not ticker or ticker in existing:
            skipped += 1
            continue
        db.add(models.UserSubthemeTicker(subtheme_id=sub_id, ticker=ticker))
        existing.add(ticker)
        tickers_added.append(ticker)
        added += 1
    db.commit()
    return {"added": added, "skipped": skipped, "tickers_added": tickers_added}

@app.delete("/api/user-themes/{theme_id}/subthemes/{sub_id}/tickers/{ticker}", status_code=204)
def remove_ticker_from_subtheme(theme_id: int, sub_id: int, ticker: str, db: Session = Depends(database.get_db)):
    entry = db.query(models.UserSubthemeTicker).join(models.UserSubtheme).filter(
        models.UserSubthemeTicker.subtheme_id == sub_id,
        models.UserSubtheme.theme_id == theme_id,
        models.UserSubthemeTicker.ticker == ticker.upper()
    ).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Ticker not found in subtheme")
    db.delete(entry)
    db.commit()

@app.post("/api/user-themes/{theme_id}/tickers", response_model=schemas.UserThemeTickerOut, status_code=201)
def add_ticker_to_theme(theme_id: int, body: schemas.UserTickerAdd, db: Session = Depends(database.get_db)):
    if not db.query(models.UserTheme).filter(models.UserTheme.id == theme_id).first():
        raise HTTPException(status_code=404, detail="Theme not found")
    ticker = body.ticker.upper().strip()
    existing = db.query(models.UserThemeTicker).filter(
        models.UserThemeTicker.theme_id == theme_id,
        models.UserThemeTicker.ticker == ticker
    ).first()
    if existing:
        raise HTTPException(status_code=409, detail="Ticker already in theme")
    entry = models.UserThemeTicker(theme_id=theme_id, ticker=ticker)
    db.add(entry)
    db.commit()
    db.refresh(entry)
    return entry

@app.post("/api/user-themes/{theme_id}/tickers/bulk", response_model=schemas.BulkTickerResult)
def bulk_add_tickers_to_theme(theme_id: int, body: schemas.BulkTickerAdd, db: Session = Depends(database.get_db)):
    if not db.query(models.UserTheme).filter(models.UserTheme.id == theme_id).first():
        raise HTTPException(status_code=404, detail="Theme not found")
    existing = {r.ticker for r in db.query(models.UserThemeTicker).filter(models.UserThemeTicker.theme_id == theme_id).all()}
    added, skipped, tickers_added = 0, 0, []
    for raw in body.tickers:
        ticker = raw.upper().strip()
        if not ticker or ticker in existing:
            skipped += 1
            continue
        db.add(models.UserThemeTicker(theme_id=theme_id, ticker=ticker))
        existing.add(ticker)
        tickers_added.append(ticker)
        added += 1
    db.commit()
    return {"added": added, "skipped": skipped, "tickers_added": tickers_added}

@app.delete("/api/user-themes/{theme_id}/tickers/{ticker}", status_code=204)
def remove_ticker_from_theme(theme_id: int, ticker: str, db: Session = Depends(database.get_db)):
    entry = db.query(models.UserThemeTicker).filter(
        models.UserThemeTicker.theme_id == theme_id,
        models.UserThemeTicker.ticker == ticker.upper()
    ).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Ticker not found in theme")
    db.delete(entry)
    db.commit()

@app.get("/api/user-themes/performance")
def get_user_themes_performance(db: Session = Depends(database.get_db)):
    user_themes = db.query(models.UserTheme).all()
    stock_map = {s.ticker: s for s in db.query(models.Stock).all()}
    result = []
    for theme in user_themes:
        # Collect all unique tickers: theme-level + all subthemes
        tickers = set(t.ticker for t in theme.tickers)
        for sub in theme.subthemes:
            tickers.update(t.ticker for t in sub.tickers)
        matched = [(tk, stock_map[tk]) for tk in tickers if tk in stock_map]
        if not matched:
            continue
        changes = [(tk, s.daily_change) for tk, s in matched if s.daily_change is not None]
        if not changes:
            continue
        avg_change = sum(c for _, c in changes) / len(changes)
        gainers = sorted([(t, c) for t, c in changes if c > 0], key=lambda x: x[1], reverse=True)[:5]
        losers = sorted([(t, c) for t, c in changes if c < 0], key=lambda x: x[1])[:5]
        result.append({
            "name": theme.name,
            "avg_change": round(avg_change, 2),
            "stock_count": len(matched),
            "gainers": [{"ticker": t, "change": round(c, 2)} for t, c in gainers],
            "losers": [{"ticker": t, "change": round(c, 2)} for t, c in losers],
        })
    result.sort(key=lambda x: x["avg_change"], reverse=True)
    return result

@app.get("/api/themes/treemap")
def get_themes_treemap(db: Session = Depends(database.get_db)):
    csv_path = get_latest_themes_csv()

    # Build theme → subtheme → tickers structure
    themes: dict = {}
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            parts = row['subtheme_name'].split(' - ', 1)
            theme_name   = parts[0].strip()
            subtheme_name = parts[1].strip() if len(parts) > 1 else row['subtheme_name']
            tickers = [t for t in row['tickers'].split() if t]
            if theme_name not in themes:
                themes[theme_name] = {}
            themes[theme_name][subtheme_name] = tickers

    # Fetch all stocks' move and daily_change once
    stock_map = {s.ticker: (s.move, s.daily_change) for s in db.query(models.Stock).all()}

    all_sub_moves: list[float] = []
    all_stock_moves: list[float] = []
    theme_nodes = []

    for theme_name, subthemes in themes.items():
        # Collect all unique tickers for the theme
        all_theme_tickers = {t for tickers in subthemes.values() for t in tickers}
        theme_moves = [stock_map[t][0] for t in all_theme_tickers
                       if t in stock_map and stock_map[t][0] is not None]
        if not theme_moves:
            continue
        theme_avg = sum(theme_moves) / len(theme_moves)

        children = []
        n_subs = len(subthemes)
        for sub_name, tickers in subthemes.items():
            sub_moves = [stock_map[t][0] for t in tickers
                         if t in stock_map and stock_map[t][0] is not None]
            if not sub_moves:
                continue
            sub_avg = sum(sub_moves) / len(sub_moves)
            all_sub_moves.append(sub_avg)

            ticker_list = sorted([
                {
                    "ticker":       t,
                    "move":         round(stock_map[t][0], 4),
                    "daily_change": round(stock_map[t][1], 2) if stock_map[t][1] is not None else None,
                }
                for t in tickers if t in stock_map and stock_map[t][0] is not None
            ], key=lambda x: abs(x["move"]), reverse=True)

            all_stock_moves.extend(x["move"] for x in ticker_list)

            # value splits theme area equally among subthemes so that
            # sum(children.value) = abs(theme_avg)  →  theme area ∝ theme avg_move
            value = abs(theme_avg) / n_subs if n_subs else abs(theme_avg)
            children.append({
                "name":         sub_name,
                "value":        round(value, 6),
                "avg_move":     round(sub_avg, 4),
                "ticker_count": len(sub_moves),
                "tickers":      ticker_list,
            })

        if not children:
            continue

        theme_nodes.append({
            "name":     theme_name,
            "avg_move": round(theme_avg, 4),
            "children": children,
        })

    min_move = round(min(all_sub_moves), 4) if all_sub_moves else -1.0
    max_move = round(max(all_sub_moves), 4) if all_sub_moves else  1.0
    stock_min = round(min(all_stock_moves), 4) if all_stock_moves else -1.0
    stock_max = round(max(all_stock_moves), 4) if all_stock_moves else  1.0

    # Sort themes by abs avg_move descending so largest blocks appear first
    theme_nodes.sort(key=lambda t: abs(t["avg_move"]), reverse=True)

    return {
        "min_move": min_move, "max_move": max_move,
        "stock_min": stock_min, "stock_max": stock_max,
        "data": theme_nodes,
    }


def _fresh_cutoff(db) -> "date | None":
    """Return the earliest of the 3 most recent trading dates in stock_history."""
    from sqlalchemy import distinct as sa_distinct
    from datetime import date as _date
    rows = (
        db.query(models.StockHistory.date)
        .distinct()
        .order_by(models.StockHistory.date.desc())
        .limit(3)
        .all()
    )
    if len(rows) < 3:
        return None
    return min(r[0] for r in rows)


def _fresh_score(s, cutoff) -> "int | None":
    """Count how many CVR indicator trigger-dates fall within the last 3 trading days."""
    if cutoff is None:
        return None
    dates = [s.c1_date, s.c2_date, s.c3_date, s.c4_date, s.v1_date, s.v2_date, s.r1_date]
    score = sum(1 for d in dates if d is not None and d >= cutoff)
    return score or None


@app.get("/api/cvr")
def get_cvr(db: Session = Depends(database.get_db)):
    cutoff = _fresh_cutoff(db)
    stocks = db.query(models.Stock).order_by(models.Stock.ticker).all()
    result = []
    for s in stocks:
        c1, c2, c3, c4, c5 = s.c1, s.c2, s.c3, s.c4, None
        v1, v2, v3, v4     = s.v1, s.v2, None, None
        r1, r2, r3         = s.r1, None, None

        c = sum(1 for x in [c1, c2, c3, c4, c5] if x)
        v = sum(1 for x in [v1, v2, v3, v4]     if x)
        r = sum(1 for x in [r1, r2, r3]          if x)

        raw_count = c + v + r

        result.append({
            "ticker":    s.ticker,
            "cvr_int":   None,
            "raw_count": raw_count or None,
            "hi_conf":   None,
            "fresh":     _fresh_score(s, cutoff),
            "c":         c or None,
            "v":         v or None,
            "r":         r or None,
            "C1": c1, "C2": c2, "C3": c3, "C4": c4, "C5": c5,
            "V1": v1, "V2": v2, "V3": v3, "V4": v4,
            "R1": r1, "R2": r2, "R3": r3,
        })
    return result

@app.get("/api/bulklist", response_model=List[schemas.BulkListOut])
def get_bulklist(db: Session = Depends(database.get_db)):
    return db.query(models.BulkList).order_by(models.BulkList.ticker).all()


@app.post("/api/bulklist/import", status_code=200)
def import_bulklist(body: schemas.BulkListImport, db: Session = Depends(database.get_db)):
    added = 0
    for raw in body.tickers:
        ticker = raw.strip().upper()
        if not ticker:
            continue
        if not db.query(models.BulkList).filter(models.BulkList.ticker == ticker).first():
            db.add(models.BulkList(ticker=ticker))
            added += 1
    db.commit()
    total = db.query(models.BulkList).count()
    return {"added": added, "total": total}


@app.delete("/api/bulklist/{ticker}", status_code=204)
def remove_from_bulklist(ticker: str, db: Session = Depends(database.get_db)):
    entry = db.query(models.BulkList).filter(models.BulkList.ticker == ticker.upper()).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Ticker not in bulklist")
    db.delete(entry)
    db.commit()


@app.delete("/api/bulklist", status_code=200)
def clear_bulklist(db: Session = Depends(database.get_db)):
    deleted = db.query(models.BulkList).delete()
    db.commit()
    return {"deleted": deleted}


@app.get("/api/bulklist/cvr")
def get_bulklist_cvr(db: Session = Depends(database.get_db)):
    cutoff = _fresh_cutoff(db)
    bulk_tickers = {row.ticker for row in db.query(models.BulkList).all()}
    stocks = db.query(models.Stock).filter(models.Stock.ticker.in_(bulk_tickers)).order_by(models.Stock.ticker).all()
    result = []
    for s in stocks:
        c1, c2, c3, c4, c5 = s.c1, s.c2, s.c3, s.c4, None
        v1, v2, v3, v4     = s.v1, s.v2, None, None
        r1, r2, r3         = s.r1, None, None

        c = sum(1 for x in [c1, c2, c3, c4, c5] if x)
        v = sum(1 for x in [v1, v2, v3, v4]     if x)
        r = sum(1 for x in [r1, r2, r3]          if x)

        result.append({
            "ticker":    s.ticker,
            "cvr_int":   None,
            "raw_count": (c + v + r) or None,
            "hi_conf":   None,
            "fresh":     _fresh_score(s, cutoff),
            "c":         c or None,
            "v":         v or None,
            "r":         r or None,
            "C1": c1, "C2": c2, "C3": c3, "C4": c4, "C5": c5,
            "V1": v1, "V2": v2, "V3": v3, "V4": v4,
            "R1": r1, "R2": r2, "R3": r3,
        })
    # include bulklist tickers not in stocks DB (show with nulls)
    found_tickers = {r["ticker"] for r in result}
    for t in sorted(bulk_tickers - found_tickers):
        result.append({
            "ticker": t, "cvr_int": None, "raw_count": None, "hi_conf": None,
            "fresh": None, "c": None, "v": None, "r": None,
            "C1": None, "C2": None, "C3": None, "C4": None, "C5": None,
            "V1": None, "V2": None, "V3": None, "V4": None,
            "R1": None, "R2": None, "R3": None,
        })
    return result


@app.get("/api/bulklist/news")
def get_bulklist_news(db: Session = Depends(database.get_db)):
    cfg = _read_config()
    auth = cfg.get("finviz_auth", "").strip()
    if not auth:
        raise HTTPException(status_code=400, detail="finviz_auth_not_set")

    bulk_tickers = [row.ticker for row in db.query(models.BulkList).all()]
    if not bulk_tickers:
        return []

    # Finviz t= supports comma-separated tickers; batch to keep URL reasonable
    BATCH = 80
    all_rows: list = []
    seen_urls: set = set()

    for i in range(0, len(bulk_tickers), BATCH):
        tstr = ",".join(bulk_tickers[i:i + BATCH])
        try:
            rows = _finviz_fetch_raw(auth, f"&t={tstr}")
            for row in rows:
                keys = {k.lower().strip(): v.strip() for k, v in row.items() if k}
                url = keys.get("url", "") or keys.get("link", "")
                if url and url not in seen_urls:
                    seen_urls.add(url)
                    all_rows.append(row)
        except Exception:
            pass  # skip failed batch

    result = []
    for row in all_rows:
        keys = {k.lower().strip(): v.strip() for k, v in row.items() if k}
        ticker   = keys.get("ticker", "")
        source   = keys.get("source", "")
        headline = keys.get("title", "") or keys.get("headline", "")
        url      = keys.get("url", "") or keys.get("link", "")
        dt       = _parse_news_dt(keys.get("date", ""))
        if not ticker or not dt:
            continue
        result.append({
            "ticker":   ticker,
            "source":   source,
            "date":     dt.strftime("%b %d"),
            "time":     dt.strftime("%H:%M"),
            "sort_key": dt.isoformat(),
            "title":    headline,
            "url":      url,
        })

    result.sort(key=lambda x: x["sort_key"], reverse=True)
    return result


@app.get("/api/themes")
def get_themes(db: Session = Depends(database.get_db)):
    csv_path = get_latest_themes_csv()
    themes: dict = {}
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            parts = row['subtheme_name'].split(' - ', 1)
            theme_name = parts[0].strip()
            subtheme_name = parts[1].strip() if len(parts) > 1 else row['subtheme_name']
            subtheme = {
                'code': row['subtheme_code'],
                'name': subtheme_name,
                'tickers': row['tickers'].split(),
            }
            if theme_name not in themes:
                themes[theme_name] = {'name': theme_name, 'subthemes': []}
            themes[theme_name]['subthemes'].append(subtheme)

    stock_map = {s.ticker: (s.daily_change, s.move) for s in db.query(models.Stock).all()}
    for theme in themes.values():
        for sub in theme['subthemes']:
            changes = [stock_map[t][0] for t in sub['tickers'] if t in stock_map and stock_map[t][0] is not None]
            moves   = [stock_map[t][1] for t in sub['tickers'] if t in stock_map and stock_map[t][1] is not None]
            sub['avg_change'] = round(sum(changes) / len(changes), 2) if changes else None
            sub['avg_move']   = round(sum(moves)   / len(moves),   4) if moves   else None

    return list(themes.values())


# --- Theme Rank History ---

def _load_subtheme_tickers_from_csv() -> dict:
    """Return {subtheme_code: [ticker, ...]} from the latest FV themes CSV."""
    csv_path = get_latest_themes_csv()
    result = {}
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            result[row['subtheme_code']] = row['tickers'].split()
    return result


@app.get("/api/themes/theme-rank-history")
def get_theme_rank_history(db: Session = Depends(database.get_db)):
    """Return last 20 daily rank snapshots for every theme (for the rank chart)."""
    rows = (
        db.query(models.ThemeRankHistory)
        .order_by(models.ThemeRankHistory.date)
        .all()
    )
    result: dict = {}
    for r in rows:
        result.setdefault(r.theme_name, []).append({
            "date": r.date.isoformat() if hasattr(r.date, 'isoformat') else str(r.date),
            "rank": r.rank,
            "avg_change": r.avg_change,
        })
    for name in result:
        result[name] = result[name][-20:]
    return result


@app.get("/api/themes/accumulated-returns")
def get_theme_accumulated_returns(db: Session = Depends(database.get_db)):
    """Compute 3/5/10/20-day accumulated returns per theme from stock_history close prices."""
    from sqlalchemy import text as sa_text

    # theme → unique tickers
    csv_path = get_latest_themes_csv()
    theme_tickers: dict = {}
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            theme_name = row['subtheme_name'].split(' - ', 1)[0].strip()
            theme_tickers.setdefault(theme_name, set()).update(row['tickers'].split())
    all_tickers = set(t for ts in theme_tickers.values() for t in ts)

    # Last 22 distinct trading dates (ascending)
    date_rows = db.execute(
        sa_text("SELECT DISTINCT date FROM stock_history ORDER BY date DESC LIMIT 22")
    ).fetchall()
    dates = sorted(str(r[0]) for r in date_rows)
    if len(dates) < 3:
        return []

    # stock_id → ticker
    stocks = db.query(models.Stock.id, models.Stock.ticker).filter(models.Stock.ticker.in_(all_tickers)).all()
    id_to_ticker = {s.id: s.ticker for s in stocks}

    # Fetch close prices for the relevant dates and tickers
    history = (
        db.query(models.StockHistory.stock_id, models.StockHistory.date, models.StockHistory.close)
        .filter(
            models.StockHistory.stock_id.in_(id_to_ticker.keys()),
            models.StockHistory.date.in_(dates),
        )
        .all()
    )

    # {ticker: {date_str: close}}
    closes: dict = {}
    for stock_id, date, close in history:
        ticker = id_to_ticker.get(stock_id)
        if ticker and close:
            closes.setdefault(ticker, {})[str(date)] = close

    PERIODS = [3, 5, 10, 20]
    result = []
    for theme_name, tickers in theme_tickers.items():
        row = {"name": theme_name}
        for p in PERIODS:
            if len(dates) < p + 1:
                row[f"d{p}"] = None
                continue
            end_date = dates[-1]
            start_date = dates[-(p + 1)]
            returns = []
            for ticker in tickers:
                tc = closes.get(ticker, {})
                c_end = tc.get(end_date)
                c_start = tc.get(start_date)
                if c_end and c_start and c_start != 0:
                    returns.append((c_end - c_start) / c_start * 100)
            row[f"d{p}"] = round(sum(returns) / len(returns), 2) if returns else None
        result.append(row)

    result.sort(key=lambda x: x.get("d5") or 0, reverse=True)
    return result


@app.get("/api/themes/{theme_name}/subtheme-rank-histories")
def get_subtheme_rank_histories(theme_name: str, db: Session = Depends(database.get_db)):
    """Return last 20 daily rank snapshots for every subtheme in a given theme."""
    csv_path = get_latest_themes_csv()
    codes_in_theme = []
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            tn = row['subtheme_name'].split(' - ', 1)[0].strip()
            if tn == theme_name:
                codes_in_theme.append(row['subtheme_code'])
    if not codes_in_theme:
        return {}
    rows = (
        db.query(models.SubthemeRankHistory)
        .filter(models.SubthemeRankHistory.subtheme_code.in_(codes_in_theme))
        .order_by(models.SubthemeRankHistory.date)
        .all()
    )
    result: dict = {}
    for r in rows:
        result.setdefault(r.subtheme_code, []).append({
            "date": r.date.isoformat() if hasattr(r.date, 'isoformat') else str(r.date),
            "rank": r.rank,
            "avg_change": r.avg_change,
        })
    # Keep only the most recent 20 per subtheme
    for code in result:
        result[code] = result[code][-20:]
    return result


@app.post("/api/themes/snapshot-ranks")
def snapshot_ranks_today(db: Session = Depends(database.get_db)):
    """Record today's theme and subtheme rank positions from current daily_change values."""
    from datetime import date as _date
    today = _date.today()
    csv_path = get_latest_themes_csv()
    stock_map = {s.ticker: s.daily_change for s in db.query(models.Stock).all()}

    # --- Subtheme ranks ---
    subtheme_tickers = _load_subtheme_tickers_from_csv()
    sub_avgs = []
    for code, tickers in subtheme_tickers.items():
        changes = [stock_map[t] for t in tickers if t in stock_map and stock_map[t] is not None]
        if changes:
            sub_avgs.append((code, sum(changes) / len(changes)))
    sub_avgs.sort(key=lambda x: x[1], reverse=True)
    for rank, (code, avg) in enumerate(sub_avgs, 1):
        existing = (
            db.query(models.SubthemeRankHistory)
            .filter(models.SubthemeRankHistory.date == today, models.SubthemeRankHistory.subtheme_code == code)
            .first()
        )
        if existing:
            existing.rank = rank
            existing.avg_change = round(avg, 4)
        else:
            db.add(models.SubthemeRankHistory(date=today, subtheme_code=code, rank=rank, avg_change=round(avg, 4)))

    # --- Theme ranks (unique tickers per theme) ---
    theme_tickers: dict = {}
    with open(csv_path, newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            theme_name = row['subtheme_name'].split(' - ', 1)[0].strip()
            theme_tickers.setdefault(theme_name, set()).update(row['tickers'].split())
    theme_avgs = []
    for name, tickers in theme_tickers.items():
        changes = [stock_map[t] for t in tickers if t in stock_map and stock_map[t] is not None]
        if changes:
            theme_avgs.append((name, sum(changes) / len(changes)))
    theme_avgs.sort(key=lambda x: x[1], reverse=True)
    for rank, (name, avg) in enumerate(theme_avgs, 1):
        existing = (
            db.query(models.ThemeRankHistory)
            .filter(models.ThemeRankHistory.date == today, models.ThemeRankHistory.theme_name == name)
            .first()
        )
        if existing:
            existing.rank = rank
            existing.avg_change = round(avg, 4)
        else:
            db.add(models.ThemeRankHistory(date=today, theme_name=name, rank=rank, avg_change=round(avg, 4)))

    db.commit()
    return {"status": "ok", "date": today.isoformat(), "themes_ranked": len(theme_avgs), "subthemes_ranked": len(sub_avgs)}


# --- Settings endpoints ---

@app.get("/api/settings")
def get_settings():
    cfg = _read_config()
    token = cfg.get("finviz_auth", "")
    return {"finviz_auth": token, "finviz_auth_set": bool(token.strip())}


@app.post("/api/settings")
def update_settings(body: dict):
    allowed = {"finviz_auth"}
    updates = {k: v for k, v in body.items() if k in allowed}
    _write_config(updates)
    return {"ok": True}


# --- Pre-Market News ---

_news_cache: dict = {}
_NEWS_TTL = 300  # seconds

_news_poll_status: dict = {
    "last_polled": None,   # ISO string Eastern
    "last_added":  0,
    "total_stored": 0,
    "error": None,
}


def _premarket_window(target_date: str = None):
    """Returns (start, end) as aware datetimes in Eastern time.

    Window: previous trading day 16:00 ET → target_date 09:00 ET.
    target_date: ISO string "YYYY-MM-DD" (defaults to today Eastern).
    """
    if target_date:
        from datetime import date as _date
        try:
            today = datetime.strptime(target_date, "%Y-%m-%d").date()
        except ValueError:
            today = _now_eastern().date()
    else:
        today = _now_eastern().date()
    prev = today - timedelta(days=1)
    while prev.weekday() >= 5:
        prev -= timedelta(days=1)
    start = _localize_eastern(datetime(prev.year, prev.month, prev.day, 16, 0, 0))
    end   = _localize_eastern(datetime(today.year, today.month, today.day, 9, 0, 0))
    return start, end


_DATE_FMTS = ["%b-%d-%y", "%B-%d-%y", "%Y-%m-%d", "%m/%d/%Y", "%m-%d-%Y"]
_TIME_FMTS = ["%I:%M%p", "%I:%M %p", "%H:%M:%S", "%H:%M"]


def _parse_news_dt(date_str: str, time_str: str = ""):
    s = date_str.strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            return _localize_eastern(datetime.strptime(s, fmt))
        except ValueError:
            pass
    d = None
    for fmt in _DATE_FMTS:
        try:
            d = datetime.strptime(s, fmt).date()
            break
        except ValueError:
            pass
    if d is None:
        return None
    t = None
    for fmt in _TIME_FMTS:
        try:
            t = datetime.strptime(time_str.strip().upper(), fmt).time()
            break
        except ValueError:
            pass
    if t is None:
        return None
    return _localize_eastern(datetime(d.year, d.month, d.day, t.hour, t.minute, t.second))


def _finviz_fetch_raw(auth: str, extra_params: str = "") -> list:
    """Fetch one request to Finviz news export; returns list of raw row dicts.

    Retries up to 3 times with exponential backoff on HTTP 429 (rate-limit).
    """
    import urllib.error
    url = f"https://elite.finviz.com/news_export.ashx?v=3&auth={auth}{extra_params}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    wait = 5  # seconds; doubles each retry
    for attempt in range(4):   # 1 try + 3 retries
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
            return list(csv.DictReader(io.StringIO(raw)))
        except urllib.error.HTTPError as exc:
            if exc.code == 429 and attempt < 3:
                _time.sleep(wait)
                wait *= 2
                continue
            raise
    return []  # unreachable, but satisfies type checkers


def _oldest_dt(rows: list):
    """Return the oldest datetime found in a list of raw Finviz rows, or None."""
    oldest = None
    for row in rows:
        keys = {k.lower().strip(): v.strip() for k, v in row.items() if k}
        dt = _parse_news_dt(keys.get("date", ""))
        if dt and (oldest is None or dt < oldest):
            oldest = dt
    return oldest


def _rows_first_key(rows: list) -> str:
    """Return the Date value of the first row (used to detect duplicate pages)."""
    if not rows:
        return ""
    return list(rows[0].values())[2] if len(rows[0]) > 2 else ""


# Pagination offset strategies to probe — (label, param_fn)
_OFFSET_STRATEGIES = [
    ("n=",      lambda o: f"&n={o}"),          # request N total rows
    ("o=",      lambda o: f"&o={o}"),          # SQL-style offset
    ("r=",      lambda o: f"&r={o+1}"),        # 1-based row start (screener style)
    ("start=",  lambda o: f"&start={o}"),
    ("offset=", lambda o: f"&offset={o}"),
    ("p=",      lambda o: f"&p={o//100+1}"),   # page number
]


def _fetch_news_covering_window(auth: str, window_start: datetime) -> tuple[list, dict]:
    """
    Multi-strategy fetch: keep requesting more pages until the oldest article
    predates window_start, or we've exhausted all strategies.
    Returns (raw_rows_list, debug_info).
    """
    debug = {"strategies_tried": [], "pages_fetched": 1, "working_strategy": None}

    # Page 1 — baseline
    base_rows = _finviz_fetch_raw(auth)
    all_rows = list(base_rows)
    base_first = _rows_first_key(base_rows)

    if _oldest_dt(all_rows) and _oldest_dt(all_rows) < window_start:
        return all_rows, debug  # already enough

    # Strategy probe: try each offset strategy for offset=100 and see which
    # returns a *different* first article (i.e., actually paginates).
    working_fn = None

    for label, param_fn in _OFFSET_STRATEGIES:
        try:
            probe = _finviz_fetch_raw(auth, param_fn(100))
            first = _rows_first_key(probe)
            debug["strategies_tried"].append({"param": label, "rows": len(probe), "different": first != base_first})
            if probe and first != base_first:
                # This strategy returns different content — it works!
                working_fn = param_fn
                all_rows.extend(probe)
                debug["working_strategy"] = label
                debug["pages_fetched"] += 1
                break
        except Exception as e:
            debug["strategies_tried"].append({"param": label, "error": str(e)})

    if working_fn is None:
        # No pagination possible; return what we have
        return all_rows, debug

    # Keep fetching pages until we cover the window or hit page limit
    for page in range(2, 8):   # up to 7 additional pages = ~800 articles max
        if _oldest_dt(all_rows) and _oldest_dt(all_rows) < window_start:
            break
        try:
            offset = page * 100
            rows = _finviz_fetch_raw(auth, working_fn(offset))
            if not rows or _rows_first_key(rows) == _rows_first_key(all_rows[-100:]):
                break  # No new data — end of feed
            all_rows.extend(rows)
            debug["pages_fetched"] += 1
        except Exception:
            break

    return all_rows, debug


def _parse_rows_to_items(raw_rows: list, window_start, window_end, show_all: bool) -> list:
    """Convert raw Finviz CSV rows into result dicts, deduplicating and applying window filter."""
    seen = set()
    result = []
    for row in raw_rows:
        keys = {k.lower().strip(): v.strip() for k, v in row.items() if k}
        ticker   = keys.get("ticker", "")
        date_str = keys.get("date", "")
        source   = keys.get("source", "")
        headline = keys.get("title", "") or keys.get("headline", "")
        link     = keys.get("url", "") or keys.get("link", "")

        if not ticker:
            continue
        dt = _parse_news_dt(date_str)
        if dt is None:
            continue
        if not show_all and window_start and window_end and not (window_start <= dt <= window_end):
            continue

        dedup_key = (ticker, headline, dt.isoformat())
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        result.append({
            "ticker":   ticker,
            "source":   source,
            "date":     dt.strftime("%b %d"),
            "time":     dt.strftime("%H:%M"),
            "sort_key": dt.isoformat(),
            "title":    headline,
            "url":      link,
        })
    result.sort(key=lambda x: x["sort_key"], reverse=True)
    return result


_NEWS_DB_LIMIT = 5_000   # maximum rows kept in news_items


def _poll_and_store_news() -> int:
    """Fetch latest Finviz news (general + bulklist) and persist new items to DB.

    Strategy:
    - Always fetch the general Finviz feed (top ~100 articles).
    - Also fetch a bulklist-specific feed so those tickers are guaranteed to
      appear in the DB even when they're not in the general top-100.
    - Dedup by URL before inserting (ON CONFLICT DO NOTHING).
    - After each poll, trim the table to _NEWS_DB_LIMIT rows keeping the newest.
    Returns: count of newly added rows.
    """
    from sqlalchemy.dialects.sqlite import insert as _sqlite_insert

    cfg = _read_config()
    auth = cfg.get("finviz_auth", "").strip()
    if not auth:
        return 0

    # ── 1. Fetch general feed ────────────────────────────────────────────────
    try:
        raw_rows = _finviz_fetch_raw(auth)
    except Exception as e:
        _news_poll_status["error"] = str(e)
        return 0

    # ── 2. Merge bulklist-specific feed ─────────────────────────────────────
    try:
        db_bl = database.SessionLocal()
        bl_tickers = [r.ticker for r in db_bl.query(models.BulkList).all()]
        db_bl.close()
    except Exception:
        bl_tickers = []

    if bl_tickers:
        seen_urls = {
            (row.get("Url") or row.get("url") or "")
            for row in raw_rows
        }
        BATCH = 80
        for i in range(0, len(bl_tickers), BATCH):
            if i > 0:
                _time.sleep(2)  # polite delay between batches to avoid 429
            tstr = ",".join(bl_tickers[i : i + BATCH])
            try:
                extra_rows = _finviz_fetch_raw(auth, f"&t={tstr}")
                for row in extra_rows:
                    url = row.get("Url") or row.get("url") or ""
                    if url and url not in seen_urls:
                        seen_urls.add(url)
                        raw_rows.append(row)
            except Exception:
                pass   # skip failed batch silently

    # ── 3. Persist to DB ─────────────────────────────────────────────────────
    db = database.SessionLocal()
    added = 0
    try:
        fetched_at = _now_eastern().strftime("%Y-%m-%d %H:%M:%S")
        for row in raw_rows:
            keys = {k.lower().strip(): v.strip() for k, v in row.items() if k}
            ticker = keys.get("ticker", "")
            url    = keys.get("url", "") or keys.get("link", "")
            source = keys.get("source", "")
            title  = keys.get("title", "") or keys.get("headline", "")
            dt     = _parse_news_dt(keys.get("date", ""))
            if not ticker or not url or not dt:
                continue
            pub_dt_str = dt.strftime("%Y-%m-%d %H:%M:%S")
            stmt = (
                _sqlite_insert(models.NewsItem)
                .values(url=url, ticker=ticker, source=source,
                        pub_dt=pub_dt_str, title=title, fetched_at=fetched_at)
                .on_conflict_do_nothing(index_elements=["url"])
            )
            result = db.execute(stmt)
            added += result.rowcount
        db.commit()

        # ── 4. Trim to DB limit (keep newest by pub_dt) ──────────────────────
        total = db.query(models.NewsItem).count()
        if total > _NEWS_DB_LIMIT:
            overflow = total - _NEWS_DB_LIMIT
            oldest_ids = (
                db.query(models.NewsItem.id)
                .order_by(models.NewsItem.pub_dt.asc())
                .limit(overflow)
                .subquery()
            )
            db.query(models.NewsItem).filter(
                models.NewsItem.id.in_(oldest_ids)
            ).delete(synchronize_session=False)
            db.commit()
            total = _NEWS_DB_LIMIT

        _news_poll_status.update({
            "last_polled":  _now_eastern().strftime("%Y-%m-%d %H:%M:%S"),
            "last_added":   added,
            "total_stored": total,
            "error": None,
        })
    except Exception as e:
        db.rollback()
        _news_poll_status["error"] = str(e)
    finally:
        db.close()
    return added


async def _run_news_scheduler():
    """Background coroutine: immediately poll, then repeat every 20 minutes."""
    loop = asyncio.get_event_loop()
    while True:
        await loop.run_in_executor(None, _poll_and_store_news)
        await asyncio.sleep(1200)  # 20 minutes


@app.on_event("startup")
async def start_news_scheduler():
    asyncio.create_task(_run_news_scheduler())


@app.get("/api/news-poll-status")
def news_poll_status():
    return _news_poll_status


@app.post("/api/news-poll-now", status_code=202)
async def poll_news_now(background_tasks: BackgroundTasks):
    """Trigger an immediate poll (non-blocking)."""
    background_tasks.add_task(_poll_and_store_news)
    return {"status": "accepted"}


@app.get("/api/news")
def get_news(
    period:  str  = "full",      # "full" | "premarket"
    context: str  = "all",       # "all"  | "bulklist"
    date:    str  = None,        # "YYYY-MM-DD" — which session's close date (premarket only)
    refresh: bool = False,
    db: Session = Depends(database.get_db),
):
    """
    period=full      → live Finviz API (latest 100), no time filter
    period=premarket → accumulated DB, filtered to prev-day 16:00–date 09:00 ET
    context=all      → all tickers
    context=bulklist → only bulklist tickers
    date             → ISO date string for the session close day (defaults to today)
    """
    cfg = _read_config()
    auth = cfg.get("finviz_auth", "").strip()
    if not auth:
        raise HTTPException(status_code=400, detail="finviz_auth_not_set")

    bulklist_tickers: list[str] = []
    if context == "bulklist":
        bulklist_tickers = [r.ticker for r in db.query(models.BulkList).all()]

    # ── FULL FEED (live API) ──────────────────────────────────────────────────
    if period == "full":
        cache_key = f"full:{context}"
        now_ts = _time.time()
        cached = _news_cache.get(cache_key)
        if not refresh and cached and now_ts - cached["ts"] < _NEWS_TTL:
            return cached["data"]

        try:
            if context == "all":
                raw_rows = _finviz_fetch_raw(auth, "")
                # Also fetch bulklist-specific feed and merge so bulklist tickers always appear
                bl_tickers = [r.ticker for r in db.query(models.BulkList).all()]
                if bl_tickers:
                    bulk_rows = _finviz_fetch_raw(auth, f"&t={','.join(bl_tickers)}")
                    seen_urls = {r.get("Url", "") for r in raw_rows}
                    raw_rows += [r for r in bulk_rows if r.get("Url", "") not in seen_urls]
            else:
                extra = f"&t={','.join(bulklist_tickers)}" if bulklist_tickers else ""
                raw_rows = _finviz_fetch_raw(auth, extra)
        except Exception as e:
            raise HTTPException(status_code=502, detail=str(e))

        result = _parse_rows_to_items(raw_rows, None, None, show_all=True)
        _news_cache[cache_key] = {"data": result, "ts": now_ts}
        return result

    # ── PRE-MARKET WINDOW (DB) ────────────────────────────────────────────────
    window_start, window_end = _premarket_window(date)
    ws = window_start.strftime("%Y-%m-%d %H:%M:%S")
    we = window_end.strftime("%Y-%m-%d %H:%M:%S")

    if refresh:
        _poll_and_store_news()

    q = db.query(models.NewsItem).filter(
        models.NewsItem.pub_dt >= ws,
        models.NewsItem.pub_dt <= we,
    )
    if bulklist_tickers:
        q = q.filter(models.NewsItem.ticker.in_(bulklist_tickers))

    items = q.order_by(models.NewsItem.pub_dt.desc()).all()

    return [
        {
            "ticker":   item.ticker,
            "source":   item.source or "",
            "date":     item.pub_dt[5:7].lstrip("0") + "/" + item.pub_dt[8:10],
            "time":     item.pub_dt[11:16],
            "sort_key": item.pub_dt,
            "title":    item.title,
            "url":      item.url,
        }
        for item in items
    ]


@app.get("/api/premarket-news/debug")
def debug_premarket_news():
    """Pagination probe + parse diagnostics — no time-window filtering."""
    cfg = _read_config()
    auth = cfg.get("finviz_auth", "").strip()
    if not auth:
        raise HTTPException(status_code=400, detail="finviz_auth_not_set")

    window_start, window_end = _premarket_window()

    try:
        raw_rows, pagination_debug = _fetch_news_covering_window(auth, window_start)
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))

    diagnostics = []
    for row in raw_rows[:20]:
        keys = {k.lower().strip(): v.strip() for k, v in row.items() if k}
        dt = _parse_news_dt(keys.get("date", ""))
        in_window = (window_start <= dt <= window_end) if dt else None
        diagnostics.append({
            "raw_date": keys.get("date", ""),
            "ticker": keys.get("ticker", ""),
            "parsed_dt": dt.isoformat() if dt else None,
            "in_window": in_window,
        })

    in_window_count = sum(
        1 for r in raw_rows
        if (lambda dt: dt and window_start <= dt <= window_end)(
            _parse_news_dt({k.lower().strip(): v.strip() for k, v in r.items()}.get("date", ""))
        )
    )

    return {
        "total_rows_fetched": len(raw_rows),
        "in_window_count": in_window_count,
        "window_start": window_start.isoformat(),
        "window_end": window_end.isoformat(),
        "oldest_dt": (_oldest_dt(raw_rows) or datetime.min).isoformat(),
        "pagination": pagination_debug,
        "first_20_diagnostics": diagnostics,
    }


# -- Assessed News Files ------------------------------------------------------

_NEWS_FILES_DIR = os.path.join(PROJECT_ROOT, "news_files")
_PROMPTS_DIR    = os.path.join(_NEWS_FILES_DIR, "Prompts")
_SUPPORTED_NEWS_EXTS = (".xlsx", ".csv", ".json")


def _is_date_folder(name: str) -> bool:
    """True if folder name looks like YYYYMMDD."""
    return len(name) == 8 and name.isdigit()


@app.get("/api/news-files")
def list_news_files():
    """List all .xlsx, .csv and .json files inside YYYYMMDD sub-folders of news_files/.

    Returns items with {"filename": "YYYYMMDD/file.xlsx"} (relative path).
    """
    if not os.path.isdir(_NEWS_FILES_DIR):
        return []

    entries = []
    for folder in sorted(os.listdir(_NEWS_FILES_DIR)):
        if not _is_date_folder(folder):
            continue
        folder_path = os.path.join(_NEWS_FILES_DIR, folder)
        if not os.path.isdir(folder_path):
            continue
        for fname in sorted(os.listdir(folder_path)):
            if fname.lower().endswith(_SUPPORTED_NEWS_EXTS):
                entries.append({"filename": f"{folder}/{fname}"})

    return entries


@app.post("/api/news-files/export-titles", status_code=201)
async def export_news_titles(request: Request, date: str = None):
    """
    Save exported news titles (plain text) into the YYYYMMDD sub-folder of
    news_files/, creating the folder if it doesn't exist yet.
    Send the text content as the raw request body.
    """
    import re as _re
    from datetime import date as _date

    date_folder = None
    if date:
        m = _re.search(r'(\d{4})[\-/](\d{2})[\-/](\d{2})', date)
        date_folder = (m.group(1) + m.group(2) + m.group(3)) if m else None
    if not date_folder:
        date_folder = _date.today().strftime("%Y%m%d")

    contents = await request.body()
    if not contents:
        raise HTTPException(status_code=400, detail="Request body is empty")

    dest_dir = os.path.join(_NEWS_FILES_DIR, date_folder)
    os.makedirs(dest_dir, exist_ok=True)
    bare = f"news_{date_folder}.txt"
    dest = os.path.join(dest_dir, bare)
    with open(dest, "wb") as fh:
        fh.write(contents)

    return {"filename": f"{date_folder}/{bare}", "size": len(contents)}


@app.get("/api/prompts/{name}")
def get_prompt(name: str):
    """Return a prompt .md file from news_files/Prompts/ as plain text."""
    if ".." in name or "/" in name or "\\" in name:
        raise HTTPException(status_code=400, detail="Invalid name")
    filename = name if name.endswith(".md") else name + ".md"
    path = os.path.join(_PROMPTS_DIR, filename)
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Prompt file not found")
    with open(path, "r", encoding="utf-8") as fh:
        content = fh.read()
    from fastapi.responses import PlainTextResponse
    return PlainTextResponse(content)


@app.post("/api/news-files/upload", status_code=201)
async def upload_news_file(
    request: Request,
    filename: str,
    overwrite: bool = False,
):
    """
    Upload a .csv or .xlsx assessed-news file.
    Send the file bytes as the raw request body.
    Pass the filename as a query parameter: /api/news-files/upload?filename=myfile.csv

    The file is saved inside a YYYYMMDD sub-folder derived from the filename.
    If no date is found in the filename, it falls back to today's date.
    """
    import re as _re
    from datetime import date as _date

    # Security: strip any path components from the bare filename
    bare = os.path.basename(filename)
    if not bare:
        raise HTTPException(status_code=400, detail="No filename provided")
    if ".." in bare:
        raise HTTPException(status_code=400, detail="Invalid filename")
    if not bare.lower().endswith(_SUPPORTED_NEWS_EXTS):
        raise HTTPException(status_code=400, detail=f"Unsupported file type. Allowed: {', '.join(_SUPPORTED_NEWS_EXTS)}")

    # Determine target date subfolder from filename (e.g. "news20260402_assessed.xlsx" → "20260402")
    m = _re.search(r'(\d{8})', bare)
    date_folder = m.group(1) if m else _date.today().strftime("%Y%m%d")

    dest_dir = os.path.join(_NEWS_FILES_DIR, date_folder)
    dest     = os.path.join(dest_dir, bare)
    rel_path = f"{date_folder}/{bare}"

    if os.path.isfile(dest) and not overwrite:
        raise HTTPException(status_code=409, detail=f"File '{rel_path}' already exists. Set overwrite=true to replace.")

    contents = await request.body()
    if not contents:
        raise HTTPException(status_code=400, detail="Request body is empty")

    os.makedirs(dest_dir, exist_ok=True)
    with open(dest, "wb") as fh:
        fh.write(contents)

    return {"filename": rel_path, "size": len(contents)}


@app.post("/api/news-files/paste-json", status_code=201)
async def paste_json_news(
    request: Request,
    date: str = None,       # YYYY-MM-DD — user-selected date for folder placement
    overwrite: bool = False,
):
    """
    Accept a JSON array of assessed-news records and save as a .json file
    in the YYYYMMDD sub-folder.

    Priority for date folder:
      1. `date` query param (YYYY-MM-DD) provided by the user
      2. "Date" field of the first record in the JSON
      3. Today's date
    """
    import json as _json
    import re as _re
    from datetime import date as _date

    try:
        body = await request.body()
        records = _json.loads(body)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON body")

    if not isinstance(records, list) or len(records) == 0:
        raise HTTPException(status_code=400, detail="Body must be a non-empty JSON array")

    # 1. Explicit date param
    if date:
        m = _re.search(r'(\d{4})[\-/](\d{2})[\-/](\d{2})', date)
        date_folder = (m.group(1) + m.group(2) + m.group(3)) if m else None
    else:
        date_folder = None

    # 2. First record's Date field
    if not date_folder:
        raw_date = str(records[0].get("Date", "")).strip()
        m = _re.search(r'(\d{4})[\-/](\d{2})[\-/](\d{2})', raw_date)
        date_folder = (m.group(1) + m.group(2) + m.group(3)) if m else None

    # 3. Today
    if not date_folder:
        date_folder = _date.today().strftime("%Y%m%d")

    bare     = f"news{date_folder}_assessed.json"
    dest_dir = os.path.join(_NEWS_FILES_DIR, date_folder)
    dest     = os.path.join(dest_dir, bare)
    rel_path = f"{date_folder}/{bare}"

    if os.path.isfile(dest) and not overwrite:
        raise HTTPException(
            status_code=409,
            detail=f"File '{rel_path}' already exists. Set overwrite=true to replace."
        )

    os.makedirs(dest_dir, exist_ok=True)
    with open(dest, "w", encoding="utf-8") as fh:
        _json.dump(records, fh, ensure_ascii=False, indent=2)

    return {"filename": rel_path, "size": len(records)}


def _parse_news_file(path: str):
    """Return (headers, rows) for .xlsx, .csv or .json assessed-news files."""
    ext = os.path.splitext(path)[1].lower()

    if ext == ".json":
        import json as _json
        with open(path, encoding="utf-8") as fh:
            records = _json.load(fh)
        if not records:
            return [], []
        # Normalise: stringify all values, collect all keys as headers
        headers = list(records[0].keys())
        rows = []
        for rec in records:
            rows.append({k: (str(v) if v is not None else "") for k, v in rec.items()})
        return headers, rows

    if ext == ".csv":
        import csv
        with open(path, newline="", encoding="utf-8-sig") as fh:
            reader = csv.reader(fh)
            headers = [h.strip() for h in next(reader)]
            result = []
            for row in reader:
                if not any(v.strip() for v in row):
                    continue
                obj = {}
                for h, v in zip(headers, row):
                    obj[h] = v.strip()
                for h in headers[len(row):]:
                    obj[h] = ""
                result.append(obj)
        return headers, result

    else:  # .xlsx
        import openpyxl
        wb = openpyxl.load_workbook(path, data_only=True)
        ws = wb.active
        rows_iter = ws.iter_rows(values_only=True)
        headers = [str(h) if h is not None else "" for h in next(rows_iter)]
        result = []
        for row in rows_iter:
            obj = {}
            for h, v in zip(headers, row):
                obj[h] = str(v) if v is not None else ""
            result.append(obj)
        return headers, result


def _get_title(row: dict) -> str:
    """Return news title regardless of column name variant."""
    for key in ("News_Title", "News Title", "news_title", "Title",
                "Input_News_Title", "Headline"):
        if key in row and row[key]:
            return row[key]
    return ""


@app.get("/api/news-files/{filepath:path}")
def get_news_file(filepath: str):
    """Parse a news file (.xlsx or .csv) and return rows as JSON, enriched with DB data.

    filepath is a relative path such as "20260402/news20260402_assessed.xlsx".
    """
    # Security: disallow directory traversal
    if ".." in filepath:
        raise HTTPException(status_code=400, detail="Invalid filepath")
    if not filepath.lower().endswith(_SUPPORTED_NEWS_EXTS):
        raise HTTPException(status_code=400, detail="Unsupported file type")
    path = os.path.join(_NEWS_FILES_DIR, filepath.replace("/", os.sep))
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="File not found")
    try:
        from difflib import SequenceMatcher
        from collections import defaultdict

        headers, result = _parse_news_file(path)

        # --- Enrich with DB data ---
        tickers = list({r.get("Ticker", "") for r in result if r.get("Ticker")})
        if tickers:
            db = database.SessionLocal()
            try:
                db_items = db.query(models.NewsItem).filter(
                    models.NewsItem.ticker.in_(tickers)
                ).all()

                bl_rows = db.query(models.BulkList).filter(
                    models.BulkList.ticker.in_(tickers)
                ).all()
                bulklist_set = {r.ticker for r in bl_rows}

                theme_map = {}
                theme_ticker_rows = (
                    db.query(models.UserThemeTicker, models.UserTheme)
                    .join(models.UserTheme, models.UserThemeTicker.theme_id == models.UserTheme.id)
                    .filter(models.UserThemeTicker.ticker.in_(tickers))
                    .all()
                )
                for tt, th in theme_ticker_rows:
                    if tt.ticker not in theme_map:
                        theme_map[tt.ticker] = th.name
            finally:
                db.close()

            ticker_idx = defaultdict(list)
            for item in db_items:
                date_str = str(item.pub_dt)[:10] if item.pub_dt else ""
                ticker_idx[item.ticker].append({
                    "title": (item.title or "").lower(),
                    "url":   item.url or "",
                    "date":  date_str,
                })

            for row in result:
                ticker     = row.get("Ticker", "")
                row_title  = _get_title(row).lower()
                row_date   = (row.get("Date", "") or "")[:10]
                candidates = ticker_idx.get(ticker, [])

                best_url   = ""
                best_score = 0.0
                for c in candidates:
                    same_day  = bool(row_date and c["date"] == row_date)
                    threshold = 0.45 if same_day else 0.70
                    score = SequenceMatcher(None, row_title, c["title"]).ratio()
                    if score >= threshold and score > best_score:
                        best_score = score
                        best_url   = c["url"]

                row["url"]         = best_url
                row["in_bulklist"] = ticker in bulklist_set
                row["theme"]       = theme_map.get(ticker, "")

        return {"headers": headers, "rows": result}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))