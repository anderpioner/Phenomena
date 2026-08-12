from pydantic import BaseModel
from typing import Optional, List
from datetime import date

class StockBase(BaseModel):
    ticker: str
    price: Optional[float] = None
    daily_change: Optional[float] = None
    atr_14: Optional[float] = None
    adr_20: Optional[float] = None
    industry_sector: Optional[str] = None
    industry: Optional[str] = None
    atr_multiples: Optional[float] = None
    sma_20: Optional[float] = None
    sma_50: Optional[float] = None
    sma_10: Optional[float] = None
    name: Optional[str] = None
    description: Optional[str] = None

class StockCreate(StockBase):
    pass

class StockHistoryBase(BaseModel):
    date: date
    open: Optional[float] = None
    high: Optional[float] = None
    low: Optional[float] = None
    close: Optional[float] = None
    volume: Optional[int] = None
    atr_multiples: Optional[float] = None

class StockHistory(StockHistoryBase):
    id: int
    stock_id: int

    class Config:
        orm_mode = True

class StockList(StockBase):
    id: int
    rev_growth_q1: Optional[float] = None
    rev_growth_q2: Optional[float] = None
    rev_growth_q3: Optional[float] = None
    rev_growth_q4: Optional[float] = None
    eps_growth_q1: Optional[float] = None
    eps_growth_q2: Optional[float] = None
    eps_growth_q3: Optional[float] = None
    eps_growth_q4: Optional[float] = None
    move: Optional[float] = None
    ema8: Optional[float] = None
    rate_ema8: Optional[float] = None
    sma10v: Optional[float] = None
    sma20v: Optional[float] = None
    sma50v: Optional[float] = None
    vol_ratio: Optional[float] = None
    c1: Optional[bool] = None
    c2: Optional[bool] = None
    c3: Optional[bool] = None
    c4: Optional[bool] = None
    v1: Optional[bool] = None
    v2: Optional[bool] = None
    r1: Optional[bool] = None

    class Config:
        orm_mode = True

class Stock(StockBase):
    id: int
    history: List[StockHistory] = []

    class Config:
        orm_mode = True

# User Themes
class UserThemeCreate(BaseModel):
    name: str

class UserSubthemeCreate(BaseModel):
    name: str

class UserTickerAdd(BaseModel):
    ticker: str

class RenameRequest(BaseModel):
    name: str

class UserSubthemeTickerOut(BaseModel):
    id: int
    subtheme_id: int
    ticker: str

    class Config:
        orm_mode = True

class UserSubthemeOut(BaseModel):
    id: int
    theme_id: int
    name: str
    tickers: List[UserSubthemeTickerOut] = []

    class Config:
        orm_mode = True

class UserThemeTickerOut(BaseModel):
    id: int
    theme_id: int
    ticker: str

    class Config:
        orm_mode = True

class BulkListOut(BaseModel):
    id: int
    ticker: str

    class Config:
        orm_mode = True

class BulkListImport(BaseModel):
    tickers: List[str]

class BulkTickerAdd(BaseModel):
    tickers: List[str]

class BulkTickerResult(BaseModel):
    added: int
    skipped: int
    tickers_added: List[str]

class UserThemeOut(BaseModel):
    id: int
    name: str
    tickers: List[UserThemeTickerOut] = []
    subthemes: List[UserSubthemeOut] = []

    class Config:
        orm_mode = True
