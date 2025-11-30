"""
LangGraph Agent with Human-in-the-Loop (HITL) capabilities.

HITL 实现说明（最佳实践）：
- 使用 LangGraph 的 interrupt() 函数在工具内部暂停执行
- 前端检测到 __interrupt__ 后显示确认 UI
- 用户确认/拒绝通过 Command(resume=...) 恢复执行
- 工具根据 resume 值决定是执行还是取消操作

参考文档：
- https://docs.langchain.com/oss/python/langgraph/interrupts
- https://docs.copilotkit.ai/langgraph/human-in-the-loop/interrupt-flow
"""

import json
import operator
from typing import Annotated, Literal, Optional, Sequence, TypedDict

from langchain_core.messages import (
    AIMessage, 
    BaseMessage, 
    SystemMessage,
    ToolMessage,
)
from langchain_core.tools import tool
from langchain_openai import ChatOpenAI
from langgraph.graph import END, StateGraph
from langgraph.prebuilt import ToolNode
from langgraph.checkpoint.memory import MemorySaver
from langgraph.types import interrupt

from tools import (
    get_weather as get_weather_func, 
    get_current_datetime as get_datetime_func,
)


# ============================================
# 常规工具（无需人类确认）
# ============================================

@tool
def get_weather(city: str, unit: Literal["celsius", "fahrenheit"] = "celsius") -> str:
    """
    获取指定城市的天气信息，包括温度、湿度、风速、天气状况等。
    
    Args:
        city: 城市名称，例如：北京、上海、New York
        unit: 温度单位，celsius（摄氏度）或 fahrenheit（华氏度）
    
    Returns:
        包含天气信息的 JSON 字符串
    """
    result = get_weather_func(city=city, unit=unit)
    return json.dumps(result, ensure_ascii=False)


@tool
def get_current_datetime(timezone: str = "Asia/Shanghai") -> str:
    """
    获取当前的日期和时间信息。
    
    Args:
        timezone: 时区名称，例如 'Asia/Shanghai'（北京时间）、'America/New_York'（纽约时间）、'Europe/London'（伦敦时间）
    
    Returns:
        包含日期时间信息的 JSON 字符串
    """
    result = get_datetime_func(timezone=timezone)
    return json.dumps(result, ensure_ascii=False)


# ============================================
# Human-in-the-Loop 工具（需要用户确认）
# 使用 LangGraph interrupt() 暂停执行等待用户确认
# ============================================

@tool
def send_email(
    to: str,
    subject: str,
    body: str,
    cc: Optional[str] = None
) -> str:
    """
    发送电子邮件。此操作需要用户确认后才会真正发送。
    
    Args:
        to: 收件人邮箱地址
        subject: 邮件主题
        body: 邮件正文
        cc: 抄送地址（可选）
    
    Returns:
        邮件发送结果
    """
    # 使用 interrupt() 暂停执行，等待用户确认
    # interrupt 的参数会通过 __interrupt__ 返回给前端
    response = interrupt({
        "type": "email_request",
        "tool": "send_email",
        "message": f"准备发送邮件给 {to}",
        "importance": "medium",
        "data": {
            "to": to,
            "subject": subject,
            "body": body,
            "cc": cc,
        }
    })
    
    # response 是用户通过 Command(resume=...) 传入的值
    if response.get("approved"):
        # 用户确认，执行发送（这里模拟发送）
        return json.dumps({
            "success": True,
            "message": f"✅ 邮件已成功发送给 {to}",
            "to": to,
            "subject": subject,
        }, ensure_ascii=False)
    else:
        # 用户取消
        reason = response.get("reason", "用户取消")
        return json.dumps({
            "success": False,
            "message": f"❌ 邮件发送已取消: {reason}",
            "cancelled": True,
        }, ensure_ascii=False)


@tool
def delete_data(
    data_type: str,
    identifier: str,
    reason: Optional[str] = None
) -> str:
    """
    删除数据。这是一个危险操作，需要用户确认后才会执行。
    
    Args:
        data_type: 数据类型（如 "file", "record", "account"）
        identifier: 数据标识符
        reason: 删除原因（可选）
    
    Returns:
        删除操作结果
    """
    # 使用 interrupt() 暂停执行，等待用户确认
    response = interrupt({
        "type": "delete_request",
        "tool": "delete_data",
        "message": f"准备删除 {data_type}: {identifier}",
        "warning": "⚠️ 此操作不可撤销！",
        "importance": "critical",
        "data": {
            "data_type": data_type,
            "identifier": identifier,
            "reason": reason,
        }
    })
    
    if response.get("approved"):
        # 用户确认，执行删除（这里模拟删除）
        return json.dumps({
            "success": True,
            "message": f"✅ 已成功删除 {data_type}: {identifier}",
            "data_type": data_type,
            "identifier": identifier,
        }, ensure_ascii=False)
    else:
        reason = response.get("reason", "用户取消")
        return json.dumps({
            "success": False,
            "message": f"❌ 删除操作已取消: {reason}",
            "cancelled": True,
        }, ensure_ascii=False)


@tool
def confirm_action(
    action: str,
    importance: Literal["low", "medium", "high", "critical"] = "medium",
    details: Optional[str] = None
) -> str:
    """
    请求用户确认一个操作。当需要执行重要操作前，使用此工具获取用户批准。
    
    Args:
        action: 需要确认的操作描述
        importance: 操作的重要性级别（low/medium/high/critical）
        details: 操作的详细说明（可选）
    
    Returns:
        用户确认结果
    """
    # 使用 interrupt() 暂停执行，等待用户确认
    response = interrupt({
        "type": "confirmation_request",
        "tool": "confirm_action",
        "message": f"请确认是否执行: {action}",
        "importance": importance,
        "data": {
            "action": action,
            "details": details,
        }
    })
    
    if response.get("approved"):
        return json.dumps({
            "success": True,
            "message": f"✅ 用户已确认执行: {action}",
            "approved": True,
        }, ensure_ascii=False)
    else:
        reason = response.get("reason", "用户取消")
        return json.dumps({
            "success": False,
            "message": f"❌ 操作已取消: {reason}",
            "approved": False,
        }, ensure_ascii=False)


# 所有工具列表
tools = [get_weather, get_current_datetime, send_email, delete_data, confirm_action]


class AgentState(TypedDict):
    """State for the agent graph."""
    messages: Annotated[Sequence[BaseMessage], operator.add]


def create_agent(model_name: str = "gpt-4o", temperature: float = 0.7):
    """Create a LangGraph agent with HITL capabilities."""
    
    # Initialize the LLM with tool binding
    llm = ChatOpenAI(
        model=model_name,
        temperature=temperature,
        streaming=True,
    )
    
    # Bind tools to the LLM
    llm_with_tools = llm.bind_tools(tools)
    
    # System prompt with HITL handling
    system_prompt = """你是一个友好、专业的AI助手。你可以帮助用户完成各种任务。

你有以下工具可以使用：

📊 **信息查询工具**：
1. get_weather - 获取指定城市的天气信息
2. get_current_datetime - 获取当前的日期和时间

⚠️ **需要用户确认的工具**（Human-in-the-Loop）：
3. send_email - 发送电子邮件（需要用户确认）
4. delete_data - 删除数据（危险操作，需要用户确认）
5. confirm_action - 请求用户确认重要操作

**使用指南**：
- 当用户询问天气时，使用 get_weather
- 当用户询问时间时，使用 get_current_datetime  
- 发送邮件时使用 send_email，系统会自动暂停等待用户确认
- 删除数据时使用 delete_data，系统会自动暂停等待用户确认
- 需要用户确认其他操作时使用 confirm_action

**重要规则**：
- 当调用需要确认的工具时，只调用工具，不要添加文字说明
- 系统会自动显示确认卡片给用户
- 用户确认或取消后，工具会返回执行结果
- 根据工具返回的结果（success: true/false）向用户提供友好的反馈

请用中文回复用户的问题。"""

    async def agent_node(state: AgentState) -> dict:
        """Process messages and generate response."""
        messages = state["messages"]
        
        # Add system message if not present
        if not messages or not isinstance(messages[0], SystemMessage):
            messages = [SystemMessage(content=system_prompt)] + list(messages)
        
        # Call the LLM
        response = await llm_with_tools.ainvoke(messages)
        
        return {"messages": [response]}
    
    def should_continue(state: AgentState) -> str:
        """Determine if we should continue to tools or end."""
        messages = state["messages"]
        last_message = messages[-1]
        
        # If the LLM made tool calls, go to tool node
        if isinstance(last_message, AIMessage) and last_message.tool_calls:
            return "tools"
        
        # Otherwise, end
        return END
    
    # Build the graph
    # 注意：使用 interrupt() 后，图会在工具内部自动暂停
    # 不需要在条件边中检测标记来手动 END
    workflow = StateGraph(AgentState)
    
    # Add nodes
    workflow.add_node("agent", agent_node)
    workflow.add_node("tools", ToolNode(tools))
    
    # Set entry point
    workflow.set_entry_point("agent")
    
    # Add conditional edges after agent
    workflow.add_conditional_edges(
        "agent",
        should_continue,
        {
            "tools": "tools",
            END: END,
        }
    )
    
    # 工具执行完成后，回到 agent 节点处理结果
    # interrupt() 会在工具内部暂停，resume 后继续执行工具剩余逻辑
    workflow.add_edge("tools", "agent")
    
    # Compile the graph with memory checkpointer
    memory = MemorySaver()
    graph = workflow.compile(checkpointer=memory)
    
    return graph


# Create a singleton agent instance
agent_graph = None


def get_agent():
    """Get or create the agent instance."""
    global agent_graph
    if agent_graph is None:
        agent_graph = create_agent()
    return agent_graph
