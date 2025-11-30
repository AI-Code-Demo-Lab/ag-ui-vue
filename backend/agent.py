"""
LangGraph Agent with weather tool support and Human-in-the-Loop (HITL) capabilities.

HITL 实现说明：
- 后端工具返回 "requires_confirmation": true 标记
- 前端检测到此标记后显示确认 UI
- 用户确认/拒绝在前端处理，无需后端 interrupt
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

from tools import (
    get_weather as get_weather_func, 
    get_current_datetime as get_datetime_func,
    confirm_action as confirm_action_func,
    send_email as send_email_func,
    delete_data as delete_data_func,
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
# Human-in-the-Loop 工具（需要人类确认）
# 这些工具返回 requires_confirmation: true
# 前端检测到后显示确认 UI
# ============================================

@tool
def confirm_action(
    action: str,
    importance: Literal["low", "medium", "high", "critical"] = "medium",
    details: Optional[str] = None
) -> str:
    """
    请求用户确认一个操作。当你需要执行重要操作前，使用此工具获取用户批准。
    
    Args:
        action: 需要确认的操作描述
        importance: 操作的重要性级别（low/medium/high/critical）
        details: 操作的详细说明（可选）
    
    Returns:
        用户的确认结果
    """
    result = confirm_action_func(action=action, importance=importance, details=details)
    # 添加 HITL 标记，前端检测到后显示确认 UI
    result["requires_confirmation"] = True
    result["hitl_tool"] = "confirm_action"
    return json.dumps(result, ensure_ascii=False)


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
        邮件发送请求的详细信息
    """
    result = send_email_func(to=to, subject=subject, body=body, cc=cc)
    # 添加 HITL 标记
    result["requires_confirmation"] = True
    result["hitl_tool"] = "send_email"
    return json.dumps(result, ensure_ascii=False)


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
        删除请求的详细信息
    """
    result = delete_data_func(data_type=data_type, identifier=identifier, reason=reason)
    # 添加 HITL 标记
    result["requires_confirmation"] = True
    result["hitl_tool"] = "delete_data"
    return json.dumps(result, ensure_ascii=False)


# 所有工具列表
tools = [get_weather, get_current_datetime, confirm_action, send_email, delete_data]


class AgentState(TypedDict):
    """State for the agent graph."""
    messages: Annotated[Sequence[BaseMessage], operator.add]


def create_agent(model_name: str = "gpt-4o", temperature: float = 0.7):
    """Create a LangGraph agent with weather tool support and HITL capabilities."""
    
    # Initialize the LLM with tool binding
    llm = ChatOpenAI(
        model=model_name,
        temperature=temperature,
        streaming=True,
    )
    
    # Bind tools to the LLM
    llm_with_tools = llm.bind_tools(tools)
    
    # System prompt with HITL tools explanation
    system_prompt = """你是一个友好、专业的AI助手。你可以帮助用户完成各种任务。

你有以下工具可以使用：

📊 **信息查询工具**：
1. get_weather - 获取指定城市的天气信息
2. get_current_datetime - 获取当前的日期和时间

⚠️ **需要用户确认的工具**（Human-in-the-Loop）：
3. confirm_action - 请求用户确认重要操作
4. send_email - 发送电子邮件（需要用户确认）
5. delete_data - 删除数据（危险操作，需要用户确认）

**使用指南**：
- 当用户询问天气时，使用 get_weather
- 当用户询问时间时，使用 get_current_datetime  
- 当需要执行重要操作时，先使用 confirm_action 获取用户确认
- 发送邮件时使用 send_email，系统会等待用户确认
- 删除数据时使用 delete_data，系统会等待用户确认

**重要规则**：
- 当你调用需要确认的工具（confirm_action、send_email、delete_data）时，只调用工具，不要在同一条回复中添加任何文字说明或询问。系统界面会自动显示确认卡片给用户。
- 等用户确认或拒绝后，你才可以继续回复。

**处理用户确认/取消**：
- 当收到以 [用户确认] 开头的消息时，表示用户已确认执行操作。你应该：
  1. 告知用户操作已成功执行（模拟执行成功）
  2. 提供友好的确认反馈，如"文件已删除"、"邮件已发送"等
  3. 不要再次调用工具
  
- 当收到以 [用户取消] 开头的消息时，表示用户取消了操作。你应该：
  1. 理解并尊重用户的决定
  2. 告知用户操作已取消，不会执行
  3. 询问用户是否需要其他帮助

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
    
    def should_continue_after_tools(state: AgentState) -> str:
        """Determine if we should continue after tools execution.
        
        If any tool result contains 'requires_confirmation': true (HITL tool),
        we should END and wait for human confirmation.
        Otherwise, continue to agent for further processing.
        """
        messages = state["messages"]
        
        # Check recent ToolMessages for HITL flag
        for msg in reversed(messages):
            if isinstance(msg, ToolMessage):
                try:
                    result = json.loads(msg.content)
                    if result.get("requires_confirmation") is True:
                        # HITL tool detected, stop and wait for human confirmation
                        return END
                except (json.JSONDecodeError, TypeError):
                    pass
            elif isinstance(msg, AIMessage):
                # Stop checking once we hit the AIMessage that triggered tools
                break
        
        # No HITL tool, continue to agent
        return "agent"
    
    # Build the graph
    workflow = StateGraph(AgentState)
    
    # Add nodes - use standard ToolNode (ag_ui_langgraph compatible)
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
    
    # Add conditional edges after tools - check for HITL
    workflow.add_conditional_edges(
        "tools",
        should_continue_after_tools,
        {
            "agent": "agent",
            END: END,
        }
    )
    
    # Compile the graph with memory checkpointer (required by ag_ui_langgraph)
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
