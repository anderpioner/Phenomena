import pandas as pd
import ta
import math
from backend.database import SessionLocal, engine
from backend.models import Stock, StockHistory
from sqlalchemy.orm import Session

def calculate_atr_multiples():
    print("Starting ATR Multiples backfill...")
    db: Session = SessionLocal()

    try:
        stocks = db.query(Stock).all()
        print(f"Processing {len(stocks)} tickers...")

        for stock in stocks:
            print(f"Calculating for {stock.ticker}...")
            
            # Load history into DataFrame
            history_query = db.query(StockHistory).filter(StockHistory.stock_id == stock.id).order_by(StockHistory.date.asc()).all()
            if not history_query:
                continue
                
            df = pd.DataFrame([{
                'id': h.id,
                'High': h.high,
                'Low': h.low,
                'Close': h.close
            } for h in history_query])
            
            # Perform indicator calculations
            # ATR 14 (SMA of True Range, matches TC2000)
            tr = pd.concat([
                df['High'] - df['Low'],
                (df['High'] - df['Close'].shift(1)).abs(),
                (df['Low']  - df['Close'].shift(1)).abs(),
            ], axis=1).max(axis=1)
            df['ATR_14'] = tr.rolling(14).mean()
            
            # SMA 50
            df['SMA_50'] = ta.trend.sma_indicator(df['Close'], window=50)
            
            # ATR Multiples (High - SMA50) / ATR(14)
            df['ATR_Multiples'] = (df['High'] - df['SMA_50']) / df['ATR_14']
            
            # Update history records
            for _, row in df.iterrows():
                h_id = int(row['id'])
                val = float(row['ATR_Multiples']) if pd.notna(row['ATR_Multiples']) else None
                db.query(StockHistory).filter(StockHistory.id == h_id).update({"atr_multiples": val})
            
            # Update main stock record with latest
            latest_val = float(df.iloc[-1]['ATR_Multiples']) if pd.notna(df.iloc[-1]['ATR_Multiples']) else None
            stock.atr_multiples = latest_val
            
            db.commit()
            
        print("Backfill completed successfully!")

    except Exception as e:
        print(f"Error during backfill: {e}")
        db.rollback()
    finally:
        db.close()

if __name__ == "__main__":
    calculate_atr_multiples()
