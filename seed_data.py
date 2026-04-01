from backend.seed import seed_data
import os
import sys

if __name__ == "__main__":
    filepath = "tickers_usa.xlsx"
    if not os.path.exists(filepath):
        print(f"Error: '{filepath}' not found in current directory.")
        sys.exit(1)
    resume = "--resume" in sys.argv
    seed_data(filepath, resume=resume)
