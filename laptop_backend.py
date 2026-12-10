import os
import json
import uuid
import logging
from typing import Optional, List, Dict, Any
from fastapi import FastAPI, UploadFile, File, HTTPException, Request, Depends, status, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
import httpx
import asyncio

# Setup logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Environment variables
COLAB_BASE_URL = os.getenv("COLAB_BASE_URL", "https://a8cf-34-16-224-154.ngrok-free.app").rstrip("/")
BACKEND_PORT = int(os.getenv("BACKEND_PORT", "8080"))
API_SECRET = os.getenv("API_SECRET", "your-secret-key-change-this")

# Models
class QueryRequest(BaseModel):
    query: str
    user_id: str = "anonymous"
    conversation_id: Optional[str] = None
    include_market_data: bool = False

class QueryResponse(BaseModel):
    query_id: str
    answer: str
    sources: List[Dict]
    confidence: float
    intent: str
    latency_ms: float
    hyde_used: bool
    external_data_used: bool
    mcp_servers_used: List[str]

class FeedbackRequest(BaseModel):
    query_id: str
    feedback: str
    comment: str = ""
    user_id: str = "anonymous"

app = FastAPI(title="Financial Document Intelligence Platform API")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Adjust in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory storage (replace with Redis in production)
conversations_db: Dict[str, List[Dict[str, Any]]] = {}
file_cache: Dict[str, str] = {} # hash -> doc_id (mock)

# Global HTTP client with connection pooling
http_client = httpx.AsyncClient(limits=httpx.Limits(max_keepalive_connections=50, max_connections=100))

@app.on_event("shutdown")
async def shutdown_event():
    await http_client.aclose()

async def get_colab_client():
    """Dependency to provide the HTTP client."""
    return http_client

async def proxy_request(method: str, endpoint: str, client: httpx.AsyncClient, **kwargs):
    """Helper to proxy requests to Colab."""
    url = f"{COLAB_BASE_URL}{endpoint}"
    try:
        response = await client.request(method, url, timeout=60.0, **kwargs)
        response.raise_for_status()
        return response
    except httpx.ConnectError as e:
        logger.error(f"Colab connection error: {e}")
        raise HTTPException(status_code=503, detail="Colab backend unreachable")
    except httpx.TimeoutException as e:
        logger.error(f"Colab timeout: {e}")
        raise HTTPException(status_code=504, detail="Request timeout to Colab backend")
    except httpx.HTTPStatusError as e:
        logger.error(f"Colab returned HTTP error: {e.response.status_code} - {e.response.text}")
        # Try to forward the error payload if it's JSON
        try:
            error_detail = e.response.json()
        except:
            error_detail = e.response.text
        raise HTTPException(status_code=e.response.status_code, detail=error_detail)
    except Exception as e:
        logger.error(f"Unexpected error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/")
async def root():
    return {"message": "Financial Document Intelligence Platform API is running.", "colab_url": COLAB_BASE_URL}

@app.get("/health")
async def health_check(client: httpx.AsyncClient = Depends(get_colab_client)):
    try:
        res = await proxy_request("GET", "/health", client, timeout=5.0)
        colab_status = res.json()
        return {"status": "online", "gpu_status": colab_status.get("gpu_status", "unknown"), "colab_health": colab_status}
    except Exception as e:
        # Return 200 so the frontend can still parse the JSON and see 'offline'
        return Response(content=json.dumps({"status": "offline", "error": str(e)}), media_type="application/json", status_code=200)

@app.post("/upload-pdf")
async def upload_document(file: UploadFile = File(...), client: httpx.AsyncClient = Depends(get_colab_client)):
    # Simple file size check (mocked by reading a small chunk first, real implementation might need different approach)
    # Forward the file to Colab POST /ingest
    files = {'file': (file.filename, file.file, file.content_type)}
    res = await proxy_request("POST", "/ingest", client, files=files)
    
    # Cache the result if needed
    data = res.json()
    if 'doc_id' in data:
         # In a real app we'd hash the file contents, mock hash for now
        file_cache[file.filename] = data['doc_id']
        
    return data

@app.post("/query")
async def query(req: QueryRequest, client: httpx.AsyncClient = Depends(get_colab_client)):
    if not req.conversation_id:
        req.conversation_id = f"conv_{uuid.uuid4().hex[:8]}"
        
    res = await proxy_request("POST", "/query", client, json=req.dict())
    response_data = res.json()
    
    # Store in conversation history
    if req.conversation_id not in conversations_db:
        conversations_db[req.conversation_id] = []
        
    conversations_db[req.conversation_id].extend([
        {"role": "user", "content": req.query},
        {"role": "assistant", "content": response_data.get("answer", ""), "metadata": response_data}
    ])
    
    return response_data

@app.post("/query/stream")
async def query_stream(req: QueryRequest, client: httpx.AsyncClient = Depends(get_colab_client)):
    if not req.conversation_id:
        req.conversation_id = f"conv_{uuid.uuid4().hex[:8]}"
        
    # Store user query immediately
    if req.conversation_id not in conversations_db:
        conversations_db[req.conversation_id] = []
    conversations_db[req.conversation_id].append({"role": "user", "content": req.query})

    async def generate():
        url = f"{COLAB_BASE_URL}/query"
        # Force streaming on the colab backend if it supports it, assuming it expects stream=True in body or query param
        payload = req.dict()
        payload["stream"] = True
        
        full_answer = ""
        last_metadata = {}
        
        try:
            async with client.stream("POST", url, json=payload, timeout=60.0) as response:
                if response.status_code != 200:
                    error_text = await response.aread()
                    yield f"data: {json.dumps({'error': error_text.decode('utf-8')})}\n\n"
                    return
                
                async for chunk in response.aiter_text():
                    # If Colab returns native SSE, we can just yield chunk directly
                    # If it returns raw JSON chunks, we format as SSE
                    if chunk.startswith("data:"):
                         # It's already SSE format
                         yield chunk
                         
                         # Try to parse to accumulate for history
                         try:
                             data_str = chunk.replace("data: ", "").strip()
                             if data_str and data_str != "[DONE]":
                                 data = json.loads(data_str)
                                 if "answer" in data: full_answer += data["answer"]
                                 if "sources" in data: last_metadata = data
                         except Exception as e:
                             logger.debug(f"Could not parse chunk for history: {e}")
                    else:
                         # Assume plain text streaming
                         full_answer += chunk
                         yield f"data: {json.dumps({'answer': chunk})}\n\n"
                         
        except Exception as e:
             logger.error(f"Streaming error: {e}")
             yield f"data: {json.dumps({'error': str(e)})}\n\n"
             return
             
        # Store assistant response in history after stream completes
        if full_answer:
            conversations_db[req.conversation_id].append(
                {"role": "assistant", "content": full_answer, "metadata": last_metadata}
            )

    return StreamingResponse(generate(), media_type="text/event-stream")

@app.post("/feedback")
async def submit_feedback(req: FeedbackRequest, client: httpx.AsyncClient = Depends(get_colab_client)):
    res = await proxy_request("POST", "/feedback", client, json=req.dict())
    return res.json()

@app.get("/audit-logs")
async def get_audit_logs(client: httpx.AsyncClient = Depends(get_colab_client)):
    res = await proxy_request("GET", "/audit-logs", client)
    return res.json()

@app.get("/documents")
async def get_documents(client: httpx.AsyncClient = Depends(get_colab_client)):
    res = await proxy_request("GET", "/documents", client)
    return res.json()

@app.get("/mcp/servers")
async def get_mcp_servers(client: httpx.AsyncClient = Depends(get_colab_client)):
    res = await proxy_request("GET", "/mcp/servers", client)
    return res.json()

@app.get("/conversations/{conversation_id}")
async def get_conversation(conversation_id: str):
    if conversation_id not in conversations_db:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"id": conversation_id, "messages": conversations_db[conversation_id]}

@app.delete("/conversations/{conversation_id}")
async def delete_conversation(conversation_id: str):
    if conversation_id in conversations_db:
        del conversations_db[conversation_id]
        return {"status": "deleted"}
    raise HTTPException(status_code=404, detail="Conversation not found")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("laptop_backend:app", host="0.0.0.0", port=BACKEND_PORT, reload=True)
