"""
run.py — Development launcher for the local backend.
Loads .env, then starts uvicorn with auto-reload.
"""
from __future__ import annotations

from pathlib import Path

from dotenv import load_dotenv

# Load .env from the project root (one directory up from backend/)
_env_file = Path(__file__).parent.parent / ".env"
if _env_file.exists():
    load_dotenv(_env_file)
    print(f"Loaded environment from {_env_file}")
else:
    print("No .env file found — using config.yaml + system env only.")

import uvicorn  # noqa: E402 (import after dotenv)

if __name__ == "__main__":
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        reload_dirs=["app"],
        log_level="info",
    )
