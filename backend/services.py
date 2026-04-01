import yfinance as yf
import pandas as pd
import ta
import math

def fetch_stock_data(ticker: str):
    try:
        stock = yf.Ticker(ticker)
        # Fetch 2 years of history
        hist = stock.history(period="2y")
        if hist.empty:
            return None, None
            
        info = stock.info
        sector = info.get('sector', 'Unknown')
        industry = info.get('industry', 'Unknown')
        description = info.get('longBusinessSummary', None)
        
        hist = hist.reset_index()
        hist['Date'] = pd.to_datetime(hist['Date']).dt.date
        
        # Calculate ATR 14 (SMA of True Range, matches TC2000)
        tr = pd.concat([
            hist['High'] - hist['Low'],
            (hist['High'] - hist['Close'].shift(1)).abs(),
            (hist['Low']  - hist['Close'].shift(1)).abs(),
        ], axis=1).max(axis=1)
        hist['ATR_14'] = tr.rolling(14).mean()
        
        # Calculate ADR 20 (Average Daily Range %: High / Low - 1)
        hist['HL_Pct'] = (hist['High'] / hist['Low']) - 1
        hist['ADR_20'] = hist['HL_Pct'].rolling(window=20).mean() * 100
        
        # Calculate SMAs
        hist['SMA_10'] = ta.trend.sma_indicator(hist['Close'], window=10)
        hist['SMA_20'] = ta.trend.sma_indicator(hist['Close'], window=20)
        hist['SMA_50'] = ta.trend.sma_indicator(hist['Close'], window=50)
        
        # ATR Multiples (High - SMA50) / ATR(14)
        hist['ATR_Multiples'] = (hist['High'] - hist['SMA_50']) / hist['ATR_14']

        # Move: (Close - Close[1]) / ATR(14)
        hist['Move'] = hist['Close'].diff(1) / hist['ATR_14']

        # EMA 8 — seeded with SMA of first 8 bars (matches TC2000 XAVG)
        def _ema_sma_seed(series, window):
            alpha = 2.0 / (window + 1)
            out = [float('nan')] * len(series)
            if len(series) < window:
                return pd.Series(out, index=series.index, dtype=float)
            prev = series.iloc[:window].mean()
            out[window - 1] = prev
            for i in range(window, len(series)):
                prev = alpha * series.iloc[i] + (1 - alpha) * prev
                out[i] = prev
            return pd.Series(out, index=series.index, dtype=float)

        hist['EMA_8'] = _ema_sma_seed(hist['Close'], window=8)

        # Rate EMA8: (EMA8 - EMA8[2]) * 50 / (ATR14 + ATR14[2])
        hist['Rate_Ema8'] = (
            (hist['EMA_8'] - hist['EMA_8'].shift(2)) * 50
            / (hist['ATR_14'] + hist['ATR_14'].shift(2)).replace(0, pd.NA)
        )

        # Volume SMAs
        hist['SMA10V'] = hist['Volume'].rolling(10).mean()
        hist['SMA20V'] = hist['Volume'].rolling(20).mean()
        hist['SMA50V'] = hist['Volume'].rolling(50).mean()

        # Daily change %
        hist['Daily_Return'] = hist['Close'].pct_change() * 100

        latest = hist.iloc[-1]

        price = latest['Close']
        daily_change = latest['Daily_Return']
        atr_14 = latest['ATR_14']
        adr_20 = latest['ADR_20']
        sma_10 = latest['SMA_10']
        sma_20 = latest['SMA_20']
        sma_50 = latest['SMA_50']

        def safe_float(val):
            return float(val) if pd.notna(val) and not math.isinf(val) else None

        stock_params = {
            "price": safe_float(price),
            "daily_change": safe_float(daily_change),
            "atr_14": safe_float(atr_14),
            "adr_20": safe_float(adr_20),
            "sma_10": safe_float(sma_10),
            "sma_20": safe_float(sma_20),
            "sma_50": safe_float(sma_50),
            "industry_sector": sector,
            "industry": industry,
            "atr_multiples": safe_float(latest['ATR_Multiples']),
            "move": safe_float(latest['Move']),
            "ema8": safe_float(latest['EMA_8']),
            "rate_ema8": safe_float(latest['Rate_Ema8']),
            "sma10v": safe_float(latest['SMA10V']),
            "sma20v": safe_float(latest['SMA20V']),
            "sma50v": safe_float(latest['SMA50V']),
            "description": description,
        }
        
        return stock_params, hist
        
    except Exception as e:
        print(f"Error fetching data for {ticker}: {e}")
        return None, None
