from sqlalchemy import Column, Integer, String, Float, ForeignKey, Date, DateTime, Boolean, UniqueConstraint
from sqlalchemy.orm import relationship
from backend.database import Base

class Stock(Base):
    __tablename__ = "stocks"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String, unique=True, index=True)
    price = Column(Float, nullable=True)
    daily_change = Column(Float, nullable=True) # Percentage
    atr_14 = Column(Float, nullable=True)
    adr_20 = Column(Float, nullable=True)
    industry_sector = Column(String, nullable=True)
    industry = Column(String, nullable=True)
    atr_multiples = Column(Float, nullable=True)
    move = Column(Float, nullable=True)
    sma_20 = Column(Float, nullable=True)
    sma_50 = Column(Float, nullable=True)
    sma_10 = Column(Float, nullable=True)
    ema8 = Column(Float, nullable=True)
    rate_ema8 = Column(Float, nullable=True)
    sma10v = Column(Float, nullable=True)
    sma20v = Column(Float, nullable=True)
    sma50v = Column(Float, nullable=True)
    name = Column(String, nullable=True)
    description = Column(String, nullable=True)
    c1 = Column(Boolean, nullable=True)
    c2 = Column(Boolean, nullable=True)
    c3 = Column(Boolean, nullable=True)
    c4 = Column(Boolean, nullable=True)
    v1 = Column(Boolean, nullable=True)
    vol_ratio = Column(Float, nullable=True)
    v2 = Column(Boolean, nullable=True)
    r1 = Column(Boolean, nullable=True)
    c1_date = Column(Date, nullable=True)
    c2_date = Column(Date, nullable=True)
    c3_date = Column(Date, nullable=True)
    c4_date = Column(Date, nullable=True)
    v1_date = Column(Date, nullable=True)
    v2_date = Column(Date, nullable=True)
    r1_date = Column(Date, nullable=True)

    history = relationship("StockHistory", back_populates="stock", cascade="all, delete")

class StockHistory(Base):
    __tablename__ = "stock_history"

    id = Column(Integer, primary_key=True, index=True)
    stock_id = Column(Integer, ForeignKey("stocks.id", ondelete="CASCADE"), index=True)
    date = Column(Date, index=True)
    open = Column(Float)
    high = Column(Float)
    low = Column(Float)
    close = Column(Float)
    volume = Column(Integer)
    atr_multiples = Column(Float, nullable=True)
    move = Column(Float, nullable=True)
    ema8 = Column(Float, nullable=True)
    rate_ema8 = Column(Float, nullable=True)
    sma10v = Column(Float, nullable=True)
    sma20v = Column(Float, nullable=True)
    sma50v = Column(Float, nullable=True)

    stock = relationship("Stock", back_populates="history")

class UserTheme(Base):
    __tablename__ = "user_themes"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, nullable=False)

    subthemes = relationship("UserSubtheme", back_populates="theme", cascade="all, delete")
    tickers = relationship("UserThemeTicker", back_populates="theme", cascade="all, delete")

class UserThemeTicker(Base):
    __tablename__ = "user_theme_tickers"

    id = Column(Integer, primary_key=True, index=True)
    theme_id = Column(Integer, ForeignKey("user_themes.id", ondelete="CASCADE"), nullable=False)
    ticker = Column(String, nullable=False)

    theme = relationship("UserTheme", back_populates="tickers")

class UserSubtheme(Base):
    __tablename__ = "user_subthemes"

    id = Column(Integer, primary_key=True, index=True)
    theme_id = Column(Integer, ForeignKey("user_themes.id", ondelete="CASCADE"), nullable=False)
    name = Column(String, nullable=False)

    theme = relationship("UserTheme", back_populates="subthemes")
    tickers = relationship("UserSubthemeTicker", back_populates="subtheme", cascade="all, delete")

class UserSubthemeTicker(Base):
    __tablename__ = "user_subtheme_tickers"

    id = Column(Integer, primary_key=True, index=True)
    subtheme_id = Column(Integer, ForeignKey("user_subthemes.id", ondelete="CASCADE"), nullable=False)
    ticker = Column(String, nullable=False)

    subtheme = relationship("UserSubtheme", back_populates="tickers")

class JobRun(Base):
    __tablename__ = "job_runs"

    id = Column(Integer, primary_key=True)
    job_id = Column(String, unique=True, index=True)
    last_run = Column(DateTime, nullable=True)
    last_status = Column(String, nullable=True)
    duration_s = Column(Float, nullable=True)

class JobCheckpoint(Base):
    __tablename__ = "job_checkpoints"

    id = Column(Integer, primary_key=True)
    job_id = Column(String, index=True)
    checkpoint = Column(String)       # ticker (seed) or industry (update_prices)
    completed_at = Column(DateTime)

class NewsItem(Base):
    """Accumulated Finviz stock news — polled every 20 min and stored for history."""
    __tablename__ = "news_items"

    id         = Column(Integer, primary_key=True)
    url        = Column(String, unique=True, nullable=False, index=True)   # dedup key
    ticker     = Column(String, nullable=False, index=True)
    source     = Column(String, nullable=True)
    pub_dt     = Column(String, nullable=False, index=True)  # "2026-03-31 14:54:50" Eastern naive
    title      = Column(String, nullable=False)
    fetched_at = Column(String, nullable=True)

class BulkList(Base):
    __tablename__ = "bulklist"

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String, unique=True, nullable=False, index=True)

class ThemeRankHistory(Base):
    __tablename__ = "theme_rank_history"
    __table_args__ = (UniqueConstraint("date", "theme_name", name="uq_trh_date_theme"),)

    id = Column(Integer, primary_key=True, index=True)
    date = Column(Date, nullable=False, index=True)
    theme_name = Column(String, nullable=False, index=True)
    rank = Column(Integer, nullable=False)
    avg_change = Column(Float, nullable=False)

class SubthemeRankHistory(Base):
    __tablename__ = "subtheme_rank_history"
    __table_args__ = (UniqueConstraint("date", "subtheme_code", name="uq_srh_date_code"),)

    id = Column(Integer, primary_key=True, index=True)
    date = Column(Date, nullable=False, index=True)
    subtheme_code = Column(String, nullable=False, index=True)
    rank = Column(Integer, nullable=False)
    avg_change = Column(Float, nullable=False)

class StockEpsRevenue(Base):
    __tablename__ = "stock_eps_revenue"
    __table_args__ = (UniqueConstraint("ticker", "quarter_end", name="uq_eps_rev_ticker_quarter"),)

    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String, index=True, nullable=False)
    quarter_end = Column(String, nullable=False)   # ISO date "2025-03-31" or "2025-06-30 (Est)"
    is_estimate = Column(Boolean, default=False, nullable=False)
    eps = Column(Float, nullable=True)             # EPS diluted, per share
    revenue_m = Column(Float, nullable=True)       # Total Revenue in $ millions
    eps_yoy = Column(Float, nullable=True)         # decimal, e.g. 0.15 = +15%
    revenue_yoy = Column(Float, nullable=True)
    updated_at = Column(DateTime, nullable=True)
