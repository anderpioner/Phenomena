import uvicorn

if __name__ == "__main__":
    print("Iniciando o servidor da Aplicação Phenomena Watchlist...")
    uvicorn.run("backend.main:app", host="0.0.0.0", port=8001, reload=True)
