/**
 * Agent Events Handler
 * 
 * 参考 CopilotKit 的事件处理最佳实践
 * 封装 AG-UI AgentSubscriber 的事件处理逻辑
 * 
 * HITL 支持 (LangGraph interrupt/resume 模式)：
 * - 后端工具调用 interrupt() 暂停执行
 * - 中断信息通过 StateSnapshot 或 CustomEvent 传递
 * - 前端显示确认 UI，用户确认后调用 resume API
 */

import type { AgentSubscriber } from '@ag-ui/client'
import type {
  TextMessageStartEvent,
  TextMessageContentEvent,
  TextMessageEndEvent,
  ToolCallStartEvent,
  ToolCallArgsEvent,
  ToolCallEndEvent,
  RunErrorEvent,
  StateSnapshotEvent,
  StateDeltaEvent,
} from '@ag-ui/core'
import type { UseAgentStateReturn } from './useAgentState'
import type { ToolCall, InterruptInfo } from '@/types/agent'

/**
 * HITL 工具名称列表
 */
const HITL_TOOL_NAMES = ['confirm_action', 'send_email', 'delete_data'] as const
type HitlToolName = typeof HITL_TOOL_NAMES[number]

/**
 * 事件处理器选项
 */
export interface EventHandlerOptions {
  /** 状态管理 */
  stateManager: UseAgentStateReturn
  /** 运行完成回调 */
  onRunFinished?: () => void
  /** 运行失败回调 */
  onRunFailed?: (error: Error) => void
  /** 工具调用需要确认回调 */
  onToolRequiresConfirmation?: (toolCallId: string, interrupt: InterruptInfo) => void
  /** 状态快照回调 */
  onStateSnapshot?: (snapshot: Record<string, unknown>) => void
  /** 状态增量更新回调 */
  onStateDelta?: (delta: unknown[]) => void
  /** 自定义事件处理 */
  onCustomEvent?: (event: unknown) => void
}

/**
 * 检查工具是否需要 HITL 确认
 */
export function isHitlTool(toolName: string): toolName is HitlToolName {
  return HITL_TOOL_NAMES.includes(toolName as HitlToolName)
}

/**
 * 从中断 payload 构建 InterruptInfo
 * 支持 LangGraph interrupt() 返回的数据格式
 */
function buildInterruptInfo(
  toolCallId: string,
  interruptPayload: Record<string, unknown>
): InterruptInfo {
  // interrupt() payload 格式:
  // { type, tool, message, importance, data: {...} }
  const toolName = (interruptPayload.tool as string) || 'unknown'
  const data = (interruptPayload.data as Record<string, unknown>) || interruptPayload
  
  return {
    id: toolCallId,
    type: (interruptPayload.type as string) || 'human_approval',
    tool: toolName,
    title: (data.action as string) || (interruptPayload.message as string) || toolName,
    message: (interruptPayload.message as string) || '请确认此操作',
    warning: interruptPayload.warning as string | undefined,
    data: data,
    importance: (interruptPayload.importance as InterruptInfo['importance']) || 'medium',
  }
}

/**
 * 创建 AgentSubscriber
 * 
 * 工厂函数，根据选项创建事件订阅器
 * 参考 CopilotKit 的事件处理模式
 */
export function createAgentSubscriber(options: EventHandlerOptions): AgentSubscriber {
  const {
    stateManager,
    onRunFinished,
    onRunFailed,
    onToolRequiresConfirmation,
    onStateSnapshot,
    onStateDelta,
    onCustomEvent,
  } = options

  return {
    // ===== 生命周期事件 =====
    
    onRunInitialized() {
      stateManager.setLoading(true)
      stateManager.setError(null)
    },

    onRunFailed({ error }) {
      stateManager.setLoading(false)
      stateManager.setError(error.message || 'Unknown error')
      onRunFailed?.(error)
    },

    onRunFinalized() {
      stateManager.finalizeAllMessages()
      stateManager.setLoading(false)
      onRunFinished?.()
    },

    // ===== 错误事件 =====
    
    onRunErrorEvent({ event }: { event: RunErrorEvent }) {
      stateManager.setError(event.message || 'Unknown error')
      stateManager.setLoading(false)
    },

    // ===== 文本消息事件 =====
    
    onTextMessageStartEvent({ event }: { event: TextMessageStartEvent }) {
      const messageId = event.messageId
      if (!messageId) return

      stateManager.appendAssistantMessage(
        messageId,
        (event.role as 'assistant' | 'user' | 'system') || 'assistant'
      )
    },

    onTextMessageContentEvent({
      event,
      textMessageBuffer,
    }: {
      event: TextMessageContentEvent
      textMessageBuffer: string
    }) {
      const messageId = event.messageId
      if (!messageId) return

      stateManager.updateMessageContent(messageId, textMessageBuffer)
    },

    onTextMessageEndEvent({ event }: { event: TextMessageEndEvent }) {
      const messageId = event.messageId
      if (!messageId) return

      stateManager.finalizeMessage(messageId)
    },

    // ===== 工具调用事件 =====
    
    onToolCallStartEvent({ event }: { event: ToolCallStartEvent }) {
      const { toolCallId, toolCallName, parentMessageId } = event
      if (!toolCallId || !toolCallName) return

      const requiresConfirmation = isHitlTool(toolCallName)

      const toolCall: ToolCall = {
        id: toolCallId,
        name: toolCallName,
        arguments: '',
        status: 'pending',
        requiresConfirmation,
      }

      const targetMessage = stateManager.getOrCreateToolMessage(toolCallId, parentMessageId)
      stateManager.addToolCallToMessage(targetMessage.id, toolCall)
    },

    onToolCallArgsEvent({ event }: { event: ToolCallArgsEvent }) {
      const { toolCallId, delta } = event
      if (!toolCallId) return

      const toolCall = stateManager.getToolCall(toolCallId)
      if (toolCall && delta) {
        stateManager.updateToolCall(toolCallId, {
          arguments: toolCall.arguments + delta,
          status: 'executing',
        })
      }
    },

    onToolCallEndEvent({ event }: { event: ToolCallEndEvent }) {
      // 工具参数接收完成
      const { toolCallId } = event
      if (!toolCallId) return
      
      const toolCall = stateManager.getToolCall(toolCallId)
      if (!toolCall) return
      
      // 如果是 HITL 工具，设置为待确认状态
      // LangGraph interrupt() 会暂停工具执行，不会发送 ToolCallResultEvent
      // 所以在 ToolCallEndEvent 时检测并设置确认状态
      if (isHitlTool(toolCall.name)) {
        // 尝试解析工具参数来构建确认预览
        let confirmationPreview = undefined
        try {
          const args = JSON.parse(toolCall.arguments || '{}') as Record<string, unknown>
          confirmationPreview = {
            type: toolCall.name === 'send_email' ? 'email_request' 
                : toolCall.name === 'delete_data' ? 'delete_request'
                : 'confirmation_request',
            action: args.action as string,
            importance: (args.importance as 'low' | 'medium' | 'high' | 'critical') || 'medium',
            details: args.details as string,
            message: `请确认是否执行此操作`,
            warning: toolCall.name === 'delete_data' ? '⚠️ 此操作不可撤销！' : undefined,
            to: args.to as string,
            subject: args.subject as string,
            body: args.body as string,
            cc: args.cc as string,
            data_type: args.data_type as string,
            identifier: args.identifier as string,
            reason: args.reason as string,
          }
        } catch {
          // 参数解析失败，使用默认值
        }
        
        stateManager.updateToolCall(toolCallId, {
          status: 'awaiting_confirmation',
          requiresConfirmation: true,
          confirmationPreview,
        })
        
        // 构建中断信息
        const interrupt = buildInterruptInfo(toolCallId, {
          type: confirmationPreview?.type || 'human_approval',
          tool: toolCall.name,
          message: confirmationPreview?.message || '请确认此操作',
          importance: confirmationPreview?.importance || 'medium',
          data: confirmationPreview || {},
        })
        
        // 设置中断状态
        stateManager.setInterrupt(interrupt, toolCallId)
        
        // 触发回调
        onToolRequiresConfirmation?.(toolCallId, interrupt)
      }
    },

    onToolCallResultEvent({ event, messages }) {
      const { toolCallId, content: result, messageId } = event
      if (!toolCallId) return

      const toolCall = stateManager.getToolCall(toolCallId)
      if (!toolCall || !result) {
        return { messages }
      }

      // 使用 interrupt/resume 模式后，工具结果直接标记为完成
      // 中断信息通过 __interrupt__ 传递，由 onStateSnapshotEvent 处理
      stateManager.updateToolCall(toolCallId, {
        result,
        status: 'completed',
      })

      return {
        messages: [
          ...messages,
          {
            id: messageId || `tool-${toolCallId}`,
            role: 'tool' as const,
            content: result,
            toolCallId,
          },
        ],
      }
    },

    // ===== 状态同步事件 (AG-UI 最佳实践) =====
    
    /**
     * 处理状态快照事件
     * 用于建立初始状态基线
     * 
     * LangGraph interrupt/resume 模式：
     * 当图执行遇到 interrupt() 时，响应会包含 __interrupt__ 字段
     * 在这里检测并设置中断状态
     */
    onStateSnapshotEvent({ event }: { event: StateSnapshotEvent }) {
      const snapshot = event.snapshot as Record<string, unknown> | undefined
      if (!snapshot) return
      
      // 检查是否有中断信息 (LangGraph interrupt/resume 模式)
      const interruptData = snapshot.__interrupt__ as Array<{ value: Record<string, unknown> }> | undefined
      if (interruptData && interruptData.length > 0) {
        const interruptPayload = interruptData[0].value
        const toolName = (interruptPayload.tool as string) || ''
        
        // 查找正在执行的对应工具调用
        // interrupt() 发生在工具执行过程中，所以状态应该是 executing
        const activeToolCalls = stateManager.state.activeToolCalls
        let matchedToolCallId: string | null = null
        
        for (const [tcId, tc] of Object.entries(activeToolCalls)) {
          if (tc.name === toolName && tc.status === 'executing') {
            matchedToolCallId = tcId
            break
          }
        }
        
        // 如果没找到匹配的工具调用，使用生成的 ID
        const toolCallId = matchedToolCallId || `interrupt-${Date.now()}`
        
        // 构建中断信息
        const interrupt = buildInterruptInfo(toolCallId, interruptPayload)
        
        // 如果找到了匹配的工具调用，更新其状态和确认预览
        if (matchedToolCallId) {
          const data = (interruptPayload.data as Record<string, unknown>) || interruptPayload
          const confirmationPreview = {
            type: (interruptPayload.type as string) || 'unknown',
            action: data.action as string,
            importance: interruptPayload.importance as 'low' | 'medium' | 'high' | 'critical',
            details: data.details as string,
            message: interruptPayload.message as string,
            warning: interruptPayload.warning as string,
            to: data.to as string,
            subject: data.subject as string,
            body: data.body as string,
            cc: data.cc as string,
            data_type: data.data_type as string,
            identifier: data.identifier as string,
            reason: data.reason as string,
          }
          
          stateManager.updateToolCall(matchedToolCallId, {
            status: 'awaiting_confirmation',
            requiresConfirmation: true,
            confirmationPreview,
          })
        }
        
        // 设置中断状态
        stateManager.setInterrupt(interrupt, toolCallId)
        
        // 触发回调
        onToolRequiresConfirmation?.(toolCallId, interrupt)
      }
      
      // 应用完整状态快照
      stateManager.applyStateSnapshot?.(snapshot)
      onStateSnapshot?.(snapshot)
    },
    
    /**
     * 处理状态增量更新事件
     * 使用 JSON Patch 格式进行增量更新
     */
    onStateDeltaEvent({ event }: { event: StateDeltaEvent }) {
      const delta = event.delta as unknown[] | undefined
      if (delta && Array.isArray(delta)) {
        // 应用增量更新
        stateManager.applyStateDelta?.(delta)
        onStateDelta?.(delta)
      }
    },

    // ===== 自定义事件 =====
    
    onCustomEvent({ event }) {
      onCustomEvent?.(event)
    },
  }
}

/**
 * 获取工具的显示名称
 */
export function getToolDisplayName(toolName: string): string {
  const displayNames: Record<string, string> = {
    confirm_action: '确认操作',
    send_email: '发送邮件',
    delete_data: '删除数据',
  }
  return displayNames[toolName] || toolName
}
