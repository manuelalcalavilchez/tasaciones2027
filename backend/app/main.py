from fastapi import FastAPI

app = FastAPI(
    title="API de Tasaciones",
    version="0.2.0",
    description="API inicial del sistema independiente de análisis territorial y tasación.",
)

# Web y API comparten origen detrás de Nginx; CORS queda deshabilitado.

@app.get("/api/health", tags=["system"])
def health():
    return {"status": "ok", "service": "tasaciones-api", "version": "0.2.0"}

@app.get("/api", tags=["system"])
def api_info():
    return {"name": "API de Tasaciones", "status": "scaffold", "modules": ["expedientes", "parcelas", "valoraciones", "informes"]}

@app.get("/api/dashboard/summary", tags=["dashboard"])
def dashboard_summary():
    return {"expedientes": 0, "parcelas": 0, "valoraciones": 0, "informes": 0}
