/**
 * Agent Type Definitions
 * 统一的类型定义，供所有 Agent 相关模块使用
 */

// Re-export core types from @ag-ui/core
export {
  EventType,
  type BaseEvent,
  type RunAgentInput as CoreRunAgentInput,
  type Tool,
  type Message as CoreMessage,
  type ToolCall as CoreToolCall,
  // Event types
  type TextMessageStartEvent,
  type TextMessageContentEvent,
  type TextMessageEndEvent,
  type ToolCallStartEvent,
  type ToolCallArgsEvent,
  type ToolCallEndEvent,
  type ToolCallResultEvent,
  type RunStartedEvent,
  type RunFinishedEvent,
  type RunErrorEvent,
} from '@ag-ui/core'

import type { BaseEvent, Tool } from '@ag-ui/core'

// ===== 消息类型 =====

/**
 * 消息角色类型
 */
export type MessageRole = 'user' | 'assistant' | 'system' | 'tool' | 'developer' | 'activity'

/**
 * 扩展的消息类型 (用于 UI 展示)
 */
export interface Message {
  /** 消息 ID */
  id: string
  /** 消息角色 */
  role: MessageRole
  /** 消息内容 */
  content: string
  /** 关联的工具调用 */
  toolCalls?: ToolCall[]
  /** 工具调用 ID (当 role 为 'tool' 时) */
  toolCallId?: string
  /** 工具名称 */
  name?: string
  /** 是否正在流式传输 */
  isStreaming?: boolean
  /** 是否为纯 UI 消息 (不回传给后端) */
  isSynthetic?: boolean
}

// ===== 工具调用类型 =====

/**
 * 工具调用状态
 */
export type ToolCallStatus = 
  | 'pending' 
  | 'executing' 
  | 'completed' 
  | 'error' 
  | 'awaiting_confirmation'
  | 'cancelled'

/**
 * 扩展的工具调用类型 (包含执行状态跟踪和 HITL 支持)
 */
export interface ToolCall {
  /** 工具调用 ID */
  id: string
  /** 工具名称 */
  name: string
  /** 工具参数 (JSON 字符串) */
  arguments: string
  /** 工具执行结果 */
  result?: string
  /** 执行状态 */
  status: ToolCallStatus
  /** 是否需要用户确认 (HITL) */
  requiresConfirmation?: boolean
  /** HITL 确认预览数据 */
  confirmationPreview?: HitlConfirmationPreview
}

// ===== HITL 类型 =====

/**
 * HITL 确认重要性级别
 */
export type HitlImportance = 'low' | 'medium' | 'high' | 'critical'

/**
 * HITL 确认预览数据 (从 interrupt payload 构建)
 */
export interface HitlConfirmationPreview {
  /** 确认类型 */
  type: string
  /** 操作名称 */
  action?: string
  /** 重要性级别 */
  importance?: HitlImportance
  /** 详细信息 */
  details?: string
  /** 消息 */
  message?: string
  /** 警告信息 */
  warning?: string
  // Email 特定字段
  /** 收件人 */
  to?: string
  /** 邮件主题 */
  subject?: string
  /** 邮件正文 */
  body?: string
  /** 抄送 */
  cc?: string
  // Delete 特定字段
  /** 数据类型 */
  data_type?: string
  /** 标识符 */
  identifier?: string
  /** 原因 */
  reason?: string
}

/**
 * HITL 中断信息 (来自后端 LangGraph interrupt())
 */
export interface InterruptInfo {
  /** 中断 ID */
  id?: string
  /** 中断类型 (如 'human_approval') */
  type: string
  /** 工具名称 */
  tool: string
  /** 标题 */
  title: string
  /** 消息 */
  message: string
  /** 警告信息 */
  warning?: string
  /** 附加数据 */
  data: Record<string, unknown>
  /** 重要性级别 */
  importance: HitlImportance
}

// ===== API 请求类型 =====

/**
 * 简化的请求类型 (用于后端通信)
 */
export interface RunAgentInput {
  /** 会话线程 ID */
  threadId: string
  /** 运行 ID */
  runId: string
  /** 消息列表 */
  messages: Array<{
    id: string
    role: string
    content: string
    toolCallId?: string
    name?: string
  }>
  /** 可用工具 */
  tools?: Tool[]
  /** 上下文信息 */
  context?: unknown[]
}

// ===== 事件类型 =====

/**
 * 通用 Agent 事件类型
 */
export type AgentEvent = BaseEvent & Record<string, unknown>

// ===== 配置类型 =====

/**
 * Agent 选项配置
 */
export interface AgentOptions {
  /** Agent API URL */
  url?: string
  /** 初始线程 ID */
  threadId?: string
  /** 调试模式 */
  debug?: boolean
}
