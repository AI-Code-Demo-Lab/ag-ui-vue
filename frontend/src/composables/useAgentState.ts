/**
 * Agent State Management
 * 参考 CopilotKit useCopilotChat 的状态管理最佳实践
 * 提供消息、工具调用、加载状态的响应式管理
 */

import { shallowReactive, computed, type ComputedRef } from 'vue'
import { v4 as uuidv4 } from 'uuid'
import type { Message, ToolCall, InterruptInfo } from '@/types/agent'

/**
 * Agent 状态接口
 */
export interface AgentState {
  /** 消息列表 */
  messages: Message[]
  /** 是否正在加载 */
  isLoading: boolean
  /** 错误信息 */
  error: string | null
  /** 当前正在流式传输的消息 ID */
  currentStreamingMessageId: string | null
  /** 活跃的工具调用 Map (toolCallId -> ToolCall) */
  activeToolCalls: Record<string, ToolCall>
  /** 待处理的中断信息 (HITL) */
  pendingInterrupt: InterruptInfo | null
  /** 当前中断 ID */
  interruptId: string | null
  /** 是否等待用户确认 */
  isAwaitingConfirmation: boolean
  /** 当前会话线程 ID */
  threadId: string
  /** 当前运行 ID */
  runId: string
  /** 自定义状态 (AG-UI STATE_SNAPSHOT/STATE_DELTA 同步) */
  customState: Record<string, unknown>
}

/**
 * 状态管理 Hook 返回值
 */
export interface UseAgentStateReturn {
  /** 响应式状态 */
  state: AgentState
  /** 计算属性：可见消息列表 */
  visibleMessages: ComputedRef<Message[]>
  /** 计算属性：是否有待确认的操作 */
  hasPendingConfirmation: ComputedRef<boolean>
  /** 添加用户消息 */
  appendUserMessage: (content: string) => Message
  /** 添加助手消息 */
  appendAssistantMessage: (id: string, role?: Message['role']) => Message
  /** 更新消息内容 */
  updateMessageContent: (messageId: string, content: string) => void
  /** 完成消息流式传输 */
  finalizeMessage: (messageId: string) => void
  /** 完成所有流式消息 */
  finalizeAllMessages: () => void
  /** 添加工具调用到消息 */
  addToolCallToMessage: (messageId: string, toolCall: ToolCall) => void
  /** 获取或创建工具消息 */
  getOrCreateToolMessage: (toolCallId: string, parentMessageId?: string) => Message
  /** 更新工具调用状态 */
  updateToolCall: (toolCallId: string, updates: Partial<ToolCall>) => void
  /** 获取工具调用 */
  getToolCall: (toolCallId: string) => ToolCall | undefined
  /** 设置中断信息 */
  setInterrupt: (interrupt: InterruptInfo, toolCallId: string) => void
  /** 清除中断信息 */
  clearInterrupt: () => void
  /** 设置加载状态 */
  setLoading: (loading: boolean) => void
  /** 设置错误 */
  setError: (error: string | null) => void
  /** 重置状态 (新会话) */
  reset: () => void
  /** 生成新的运行 ID */
  newRunId: () => string
  /** 应用状态快照 (AG-UI STATE_SNAPSHOT) */
  applyStateSnapshot?: (snapshot: Record<string, unknown>) => void
  /** 应用状态增量更新 (AG-UI STATE_DELTA - JSON Patch) */
  applyStateDelta?: (delta: unknown[]) => void
}

/**
 * 创建初始状态
 */
function createInitialState(): AgentState {
  return {
    messages: [],
    isLoading: false,
    error: null,
    currentStreamingMessageId: null,
    activeToolCalls: {},
    pendingInterrupt: null,
    interruptId: null,
    isAwaitingConfirmation: false,
    threadId: uuidv4(),
    runId: '',
    customState: {},
  }
}

/**
 * JSON Patch 操作类型
 */
interface JsonPatchOperation {
  op: 'add' | 'remove' | 'replace' | 'move' | 'copy' | 'test'
  path: string
  value?: unknown
  from?: string
}

/**
 * 简化的 JSON Patch 应用实现
 * 支持 add, replace, remove 操作
 */
function applyJsonPatch(
  target: Record<string, unknown>,
  operations: JsonPatchOperation[]
): Record<string, unknown> {
  const result = { ...target }
  
  for (const op of operations) {
    // 解析路径 (e.g., "/user/name" -> ["user", "name"])
    const pathParts = op.path.split('/').filter(Boolean)
    
    if (pathParts.length === 0) continue
    
    // 对于简单的单层级路径
    const key = pathParts[0]
    
    switch (op.op) {
      case 'add':
      case 'replace':
        if (pathParts.length === 1) {
          result[key] = op.value
        }
        break
      case 'remove':
        if (pathParts.length === 1) {
          delete result[key]
        }
        break
      // move, copy, test 操作可以根据需要添加
    }
  }
  
  return result
}

/**
 * Agent 状态管理 Hook
 * 
 * 使用 shallowReactive 优化大对象性能
 * 提供完整的消息和工具调用状态管理
 */
export function useAgentState(): UseAgentStateReturn {
  // 使用 shallowReactive 优化性能，避免深度响应式的开销
  const state = shallowReactive<AgentState>(createInitialState())

  // ===== 计算属性 =====

  /** 可见消息列表 (过滤掉纯 UI 消息用于某些场景) */
  const visibleMessages = computed(() => state.messages)

  /** 是否有待确认的操作 */
  const hasPendingConfirmation = computed(() => state.isAwaitingConfirmation)

  // ===== 消息管理方法 =====

  /**
   * 添加用户消息
   */
  function appendUserMessage(content: string): Message {
    const message: Message = {
      id: uuidv4(),
      role: 'user',
      content: content.trim(),
    }
    state.messages = [...state.messages, message]
    return message
  }

  /**
   * 添加助手消息
   */
  function appendAssistantMessage(id: string, role: Message['role'] = 'assistant'): Message {
    const message: Message = {
      id,
      role,
      content: '',
      isStreaming: true,
    }
    state.messages = [...state.messages, message]
    state.currentStreamingMessageId = id
    return message
  }

  /**
   * 更新消息内容
   */
  function updateMessageContent(messageId: string, content: string): void {
    const index = state.messages.findIndex(m => m.id === messageId)
    if (index !== -1) {
      const updated = { ...state.messages[index], content }
      state.messages = [
        ...state.messages.slice(0, index),
        updated,
        ...state.messages.slice(index + 1),
      ]
    }
  }

  /**
   * 完成消息流式传输
   */
  function finalizeMessage(messageId: string): void {
    const index = state.messages.findIndex(m => m.id === messageId)
    if (index !== -1) {
      const updated = { ...state.messages[index], isStreaming: false }
      state.messages = [
        ...state.messages.slice(0, index),
        updated,
        ...state.messages.slice(index + 1),
      ]
    }
    if (state.currentStreamingMessageId === messageId) {
      state.currentStreamingMessageId = null
    }
  }

  /**
   * 完成所有流式消息
   */
  function finalizeAllMessages(): void {
    const hasStreaming = state.messages.some(m => m.isStreaming)
    if (hasStreaming) {
      state.messages = state.messages.map(m => 
        m.isStreaming ? { ...m, isStreaming: false } : m
      )
    }
    state.currentStreamingMessageId = null
  }

  // ===== 工具调用管理方法 =====

  /**
   * 获取或创建工具消息
   * 如果已有关联的消息则返回，否则创建新的合成消息
   */
  function getOrCreateToolMessage(toolCallId: string, parentMessageId?: string): Message {
    // 尝试找到父消息
    if (parentMessageId) {
      const found = state.messages.find(m => m.id === parentMessageId)
      if (found) return found
    }

    // 尝试找到当前流式消息
    if (state.currentStreamingMessageId) {
      const found = state.messages.find(m => m.id === state.currentStreamingMessageId)
      if (found) return found
    }

    // 创建新的合成消息
    const newMessage: Message = {
      id: `tool-msg-${toolCallId}`,
      role: 'assistant',
      content: '',
      toolCalls: [],
      isStreaming: true,
      isSynthetic: true,
    }
    state.messages = [...state.messages, newMessage]
    return newMessage
  }

  /**
   * 添加工具调用到消息
   */
  function addToolCallToMessage(messageId: string, toolCall: ToolCall): void {
    // 注册到活跃工具调用
    state.activeToolCalls = {
      ...state.activeToolCalls,
      [toolCall.id]: toolCall,
    }

    // 添加到消息
    const index = state.messages.findIndex(m => m.id === messageId)
    if (index !== -1) {
      const message = state.messages[index]
      const toolCalls = [...(message.toolCalls || []), toolCall]
      const updated = { ...message, toolCalls }
      state.messages = [
        ...state.messages.slice(0, index),
        updated,
        ...state.messages.slice(index + 1),
      ]
    }
  }

  /**
   * 更新工具调用状态
   */
  function updateToolCall(toolCallId: string, updates: Partial<ToolCall>): void {
    const existing = state.activeToolCalls[toolCallId]
    if (!existing) return

    const updated = { ...existing, ...updates }
    state.activeToolCalls = {
      ...state.activeToolCalls,
      [toolCallId]: updated,
    }

    // 同步更新消息中的工具调用
    state.messages = state.messages.map(message => {
      if (!message.toolCalls) return message
      const tcIndex = message.toolCalls.findIndex((tc: ToolCall) => tc.id === toolCallId)
      if (tcIndex === -1) return message
      
      const newToolCalls = [...message.toolCalls]
      newToolCalls[tcIndex] = updated
      return { ...message, toolCalls: newToolCalls }
    })
  }

  /**
   * 获取工具调用
   */
  function getToolCall(toolCallId: string): ToolCall | undefined {
    return state.activeToolCalls[toolCallId]
  }

  // ===== HITL 中断管理方法 =====

  /**
   * 设置中断信息
   */
  function setInterrupt(interrupt: InterruptInfo, toolCallId: string): void {
    state.pendingInterrupt = interrupt
    state.interruptId = toolCallId
    state.isAwaitingConfirmation = true
  }

  /**
   * 清除中断信息
   */
  function clearInterrupt(): void {
    state.pendingInterrupt = null
    state.interruptId = null
    state.isAwaitingConfirmation = false
  }

  // ===== 通用状态方法 =====

  /**
   * 设置加载状态
   */
  function setLoading(loading: boolean): void {
    state.isLoading = loading
  }

  /**
   * 设置错误
   */
  function setError(error: string | null): void {
    state.error = error
  }

  /**
   * 重置状态 (开始新会话)
   */
  function reset(): void {
    const initial = createInitialState()
    Object.assign(state, initial)
  }

  /**
   * 生成新的运行 ID
   */
  function newRunId(): string {
    state.runId = uuidv4()
    return state.runId
  }

  // ===== 状态同步方法 (AG-UI 最佳实践) =====

  /**
   * 应用状态快照
   * 用于建立初始状态基线
   */
  function applyStateSnapshot(snapshot: Record<string, unknown>): void {
    state.customState = { ...snapshot }
  }

  /**
   * 应用状态增量更新
   * 使用 JSON Patch 格式进行增量更新
   */
  function applyStateDelta(delta: unknown[]): void {
    try {
      const operations = delta as JsonPatchOperation[]
      state.customState = applyJsonPatch(state.customState, operations)
    } catch (error) {
      console.warn('[AgentState] Failed to apply state delta:', error)
    }
  }

  return {
    state,
    visibleMessages,
    hasPendingConfirmation,
    appendUserMessage,
    appendAssistantMessage,
    updateMessageContent,
    finalizeMessage,
    finalizeAllMessages,
    addToolCallToMessage,
    getOrCreateToolMessage,
    updateToolCall,
    getToolCall,
    setInterrupt,
    clearInterrupt,
    setLoading,
    setError,
    reset,
    newRunId,
    applyStateSnapshot,
    applyStateDelta,
  }
}
