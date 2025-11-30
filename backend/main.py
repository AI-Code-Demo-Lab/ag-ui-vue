"""
FastAPI server with AG-UI protocol support for LangGraph agent.
Uses ag-ui-langgraph for automatic endpoint generation.
"""

import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from ag_ui_langgraph import add_langgraph_fastapi_endpoint, LangGraphAgent

from agent import get_agent

# Load environment variables
load_dotenv()

app = FastAPI(
    title="AG-UI LangGraph Chat API",
    description="A chat API using LangGraph with AG-UI protocol support",
    version="1.0.0",
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Create LangGraphAgent wrapper and add endpoint
langgraph_agent = LangGraphAgent(name="chat-agent", graph=get_agent())
add_langgraph_fastapi_endpoint(app, langgraph_agent, "/api/agent")


@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {"status": "healthy", "service": "ag-ui-langgraph-chat"}


if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host="0.0.0.0", port=port)
