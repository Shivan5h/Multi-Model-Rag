# Financial RAG Console

A multimodal **Financial RAG (Retrieval-Augmented Generation)** platform featuring a React + Vite frontend, a local FastAPI proxy backend with SQLite persistence, and a Colab-hosted RAG engine powered by Qdrant, Cohere Rerank, Groq LLM, and Alpha Vantage live market data.

```
┌──────────────────────────────────────────────────────────────────────┐
│  Browser (React + Vite) → Local FastAPI (port 8000) → Colab RAG API  │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Key Features

- **Universal Multimodal Ingestion (excl. Audio/Video)**: Supports PDF (PyMuPDF / `pymupdf4llm`), Excel (`.xlsx`, `.xls`, `.xlsm`), CSV/TSV, images, Word docs (`.docx`), Markdown, JSON, YAML, and code/text files up to 50 MB. Audio and video formats are strictly disallowed across frontend, local backend, and Colab boundaries.
- **Query Rewriting & Semantic Retrieval**: Expands user queries with financial acronyms, terminology, and accounting metrics before querying persistent Qdrant storage (`./qdrant_storage`), followed by Cohere reranking (with cosine fallback).
- **Live Market Data (Alpha Vantage)**: Extracts stock tickers and company names (e.g., Apple → `AAPL`, Tesla → `TSLA`), fetches real-time `GLOBAL_QUOTE` and `OVERVIEW` fundamentals, and injects them directly into the LLM context.
- **Lightweight Guardrail Layer**: Validates cited monetary figures, percentages, and numerical metrics against retrieved context chunks, surfaces grounding ratios/warnings in the UI, and automatically appends a financial compliance disclaimer.
- **Automated RAG Evaluation (`/api/eval`)**: On-demand **Groq LLM-as-a-Judge** evaluation calculating **Faithfulness**, **Context Relevance**, and **Answer Relevance** scores with judge reasoning directly inside each assistant message bubble.
- **Groq Auto-Fallback**: Automatically falls back across supported Groq models (defaulting to `llama-3.3-70b-versatile`) if a model is deprecated or unavailable.

---

## Quick Start

### 1. Backend (Python / FastAPI)

```bash
cd backend

# Install dependencies
pip install -r requirements.txt

# (Optional) copy and edit the environment file
cp ../.env.example ../.env
# Set RAG_BASE_URL to your Colab ngrok URL

# Start the backend
python run.py
# → http://localhost:8000
# → API docs: http://localhost:8000/docs
```

### 2. Frontend (React + Vite)

```bash
cd frontend

npm install
npm run dev
# → http://localhost:5173
```

### 3. Paste your Colab URL

1. Open `http://localhost:5173`
2. Click the **connection indicator** in the top bar (or the ⚙ gear icon)
3. Paste your ngrok URL from Colab (e.g. `https://xxxx-xxxx.ngrok-free.app`)
4. Click **Test connection** → should show green + latency
5. Click **Save**

---

## Environment Variables

Copy `.env.example` to `.env` in the project root:

| Variable | Default | Description |
|---|---|---|
| `RAG_BASE_URL` | `https://replace-me.ngrok-free.app` | Colab RAG public URL |
| `REQUEST_TIMEOUT` | `60` | HTTP timeout in seconds |
| `MAX_RETRIES` | `2` | Retries on network errors |
| `MAX_FILE_SIZE_MB` | `50` | Max upload size |
| `BACKEND_PORT` | `8000` | Local FastAPI port |
| `LOG_LEVEL` | `INFO` | Logging verbosity |

You can also edit `backend/config.yaml` directly — env vars always take precedence.

---

## Directory Structure

```
MMR/
├── .env.example              # Copy to .env and fill in
├── docker-compose.yml        # One-command startup
├── MMR.ipynb                 # Colab RAG server (Qdrant, Groq, Cohere, Guardrails, Eval)
├── README.md
│
├── backend/
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py           # FastAPI app + all routes
│   │   ├── config.py         # pydantic-settings + media filter
│   │   ├── rag_client.py     # httpx wrapper (retries, timeouts)
│   │   ├── database.py       # SQLite via aiosqlite
│   │   ├── models.py         # Pydantic schemas (incl. GuardrailResult, Eval)
│   │   └── logging_conf.py   # Rotating file logger
│   ├── logs/                 # app.log written here
│   ├── config.yaml           # Default config (overridden by .env)
│   ├── requirements.txt
│   └── run.py                # uvicorn launcher
│
└── frontend/
    ├── src/
    │   ├── components/
    │   │   ├── TopBar.tsx        # Connection status + nav
    │   │   ├── ConfigModal.tsx   # URL config + test connection
    │   │   ├── IngestionPanel.tsx # Multimodal drag-drop upload + text ingest
    │   │   ├── ChatPanel.tsx     # Conversation thread + live data toggle
    │   │   ├── MessageBubble.tsx # Markdown, guardrail badges + RAG eval card
    │   │   ├── SourcesChips.tsx  # Collapsible source pills
    │   │   ├── StatsDrawer.tsx   # Live stats + recharts bar
    │   │   └── LogPanel.tsx      # Collapsible log tail
    │   ├── lib/
    │   │   ├── api.ts            # Typed fetch wrapper
    │   │   ├── types.ts          # Shared TypeScript types
    │   │   └── queryClient.ts    # React Query config
    │   ├── stores/
    │   │   └── uiStore.ts        # Zustand UI state
    │   ├── App.tsx
    │   ├── main.tsx
    │   └── index.css
    ├── tailwind.config.js
    ├── postcss.config.js
    ├── vite.config.ts
    └── package.json
```

---

## Backend API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Local + RAG health check |
| `GET` | `/api/config` | Current config (URL masked) |
| `POST` | `/api/config` | Update RAG URL |
| `GET` | `/api/test-connection` | Ping RAG, returns latency |
| `POST` | `/api/ingest` | Upload multimodal file (excl. audio/video) |
| `POST` | `/api/ingest-text` | Ingest raw text |
| `POST` | `/api/query` | Query RAG with guardrails, saves to SQLite |
| `POST` | `/api/eval` | Evaluate query/answer/contexts via Groq LLM Judge |
| `GET` | `/api/conversations` | List conversation history |
| `GET` | `/api/conversations/{id}` | Full conversation messages |
| `DELETE` | `/api/conversations/{id}` | Delete conversation |
| `GET` | `/api/stats` | RAG + local stats |
| `GET` | `/api/logs?lines=100` | Last N log lines |

Full OpenAPI docs: `http://localhost:8000/docs`

---

## Updating the Colab URL

Every time Colab restarts, ngrok generates a new URL.  
The app will show **red / Offline** in the top bar.  
Simply click the status indicator → paste new URL → Save. No restart needed.

---

## Docker (optional)

```bash
# From project root
docker-compose up --build
# Backend → http://localhost:8000
# Frontend → http://localhost:5173
```
