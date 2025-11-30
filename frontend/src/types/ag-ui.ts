/**
 * AG-UI Protocol Type Definitions
 * Re-exports from @ag-ui/core with local UI extensions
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

// Convenience type for parsed events with dynamic properties
export type AgentEvent = BaseEvent & Record<string, unknown>

// Extended Message type for UI with streaming state
export interface Message {
  id: string
  role: 'user' | 'assistant' | 'system' | 'tool' | 'developer' | 'activity'
  content: string
  toolCalls?: ToolCall[]
  toolCallId?: string
  name?: string
  isStreaming?: boolean
  // 仅前端展示用的“纯 UI 消息”（例如工具结果容器），不会回传给后端
  isSynthetic?: boolean
}

// Extended ToolCall type with execution status tracking and HITL support
export interface ToolCall {
  id: string
  name: string
  arguments: string
  result?: string
  status: 'pending' | 'executing' | 'completed' | 'error' | 'awaiting_confirmation'
  // HITL fields
  requiresConfirmation?: boolean
  confirmationPreview?: HitlConfirmationPreview
}

// HITL confirmation preview data from backend
export interface HitlConfirmationPreview {
  type: string  // 'confirmation_request' | 'email_request' | 'delete_request'
  action?: string
  importance?: 'low' | 'medium' | 'high' | 'critical'
  details?: string
  message?: string
  warning?: string
  // Email specific
  to?: string
  subject?: string
  body?: string
  cc?: string
  // Delete specific
  data_type?: string
  identifier?: string
  reason?: string
}

// HITL tool names that require confirmation
export const HITL_TOOL_NAMES = ['confirm_action', 'send_email', 'delete_data'] as const
export type HitlToolName = typeof HITL_TOOL_NAMES[number]

// Check if a tool is HITL tool
export function isHitlTool(toolName: string): boolean {
  return HITL_TOOL_NAMES.includes(toolName as HitlToolName)
}

// Simplified request type for our backend
export interface RunAgentInput {
  threadId: string
  runId: string
  messages: Array<{
    id: string
    role: string
    content: string
    toolCallId?: string
    name?: string
  }>
  tools?: Tool[]
  context?: unknown[]
}
