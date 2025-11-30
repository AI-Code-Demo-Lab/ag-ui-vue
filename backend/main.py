"""
FastAPI server with AG-UI protocol support for LangGraph agent.
Uses ag-ui-langgraph for automatic endpoint generation.

HITL 支持：
- /api/agent - AG-UI 标准端点（由 ag-ui-langgraph 自动生成）
- /api/agent/resume - 恢复中断的图执行（使用 LangGraph Command）
"""

import os
from typing import Any, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from langgraph.types import Command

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


# ============================================
# HITL Resume 端点
# ============================================

class ResumeRequest(BaseModel):
    """Resume 请求模型"""
    threadId: str
    resumeData: dict[str, Any]


class ResumeResponse(BaseModel):
    """Resume 响应模型"""
    success: bool
    message: str
    result: Optional[dict[str, Any]] = None
    # AI 的回复消息
    aiMessage: Optional[str] = None
    # 工具执行结果
    toolResult: Optional[str] = None


@app.post("/api/agent/resume")
async def resume_agent(request: ResumeRequest):
    """
    恢复中断的图执行 (SSE 流式响应)。
    
    使用 LangGraph Command(resume=...) 来恢复被 interrupt() 暂停的执行。
    返回符合 AG-UI 协议的 Server-Sent Events 流。
    """
    import json
    
    async def event_generator():
        graph = get_agent()
        config = {"configurable": {"thread_id": request.threadId}}
        
        # 这里的 run_id 应该是 resume 的那次运行，可以使用 UUID 生成
        # 为了简单起见，我们让前端处理 runId 或后端生成一个新的
        
        try:
            # 使用 astream_events 获取详细事件流
            async for event in graph.astream_events(
                Command(resume=request.resumeData),
                config=config,
                version="v2"
            ):
                event_type = event.get("event")
                
                # 1. 处理 LLM 流式输出
                if event_type == "on_chat_model_stream":
                    data = event.get("data", {})
                    chunk = data.get("chunk")
                    # 确保是 AIMessageChunk 且有内容
                    if chunk and hasattr(chunk, "content") and chunk.content:
                        # 发送 text-message-content 事件
                        # 注意：这里我们尽量模拟 AG-UI 协议格式
                        payload = json.dumps({
                            "content": chunk.content,
                            "messageId": event.get("run_id"), # 使用 LangGraph 的 run_id 作为消息 ID
                            "role": "assistant"
                        })
                        yield f"event: text-message-content\ndata: {payload}\n\n"
                
                # 2. 处理工具执行结束 (可选)
                elif event_type == "on_tool_end":
                    # 如果需要通知前端工具执行完成，可以在这里发送事件
                    # 目前前端主要关注 AI 的回复
                    pass

            # 3. 发送完成事件
            yield f"event: run-finished\ndata: {{}}\n\n"
            
        except Exception as e:
            import traceback
            traceback.print_exc()
            error_payload = json.dumps({"code": "internal_error", "message": str(e)})
            yield f"event: run-failed\ndata: {error_payload}\n\n"

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@app.get("/health")
async def health_check():
    """Health check endpoint."""
    return {"status": "healthy", "service": "ag-ui-langgraph-chat"}


if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host="0.0.0.0", port=port)
