/**
 * AG-UI Agent 组合式函数
 * 
 * 重构版本 - 参考 AG-UI 官方最佳实践
 * 使用模块化设计：状态管理、事件处理、HITL 分离、中间件支持
 * 
 * 改进点：
 * 1. 复用 HttpAgent 实例
 * 2. 添加中间件支持（日志、错误处理）
 * 3. 处理 RunAgentResult 返回值
 * 4. 支持 STATE_DELTA 增量状态更新
 * 
 * @module useAgent
 */

import { computed, ref, onUnmounted, type ComputedRef } from 'vue'
import { HttpAgent } from '@ag-ui/client'
import { useAgentState, type UseAgentStateReturn } from './useAgentState'
import { createAgentSubscriber, getToolDisplayName, isHitlTool } from './useAgentEvents'
import { useAgentHitl, type UseAgentHitlReturn } from './useAgentHitl'
import {
  createLoggingMiddleware,
  createErrorHandlingMiddleware,
  createPerformanceMiddleware,
  composeMiddlewares,
} from './useAgentMiddleware'
import type { Message, InterruptInfo, AgentOptions } from '@/types/agent'

// Re-export types for convenience
export type { Message, ToolCall, InterruptInfo, AgentOptions } from '@/types/agent'
export type { UseAgentStateReturn } from './useAgentState'
export type { UseAgentHitlReturn } from './useAgentHitl'

/**
 * Agent Hook 返回值接口
 */
export interface UseAgentReturn {
  // ===== 状态 =====
  /** 消息列表 (响应式) */
  messages: ComputedRef<Message[]>
  /** 是否正在加载 */
  loading: ComputedRef<boolean>
  /** 错误消息 */
  error: ComputedRef<string | null>
  /** 待处理的中断信息 */
  pendingInterrupt: ComputedRef<InterruptInfo | null>
  /** 是否等待用户确认 */
  isAwaitingConfirmation: ComputedRef<boolean>
  
  // ===== 核心操作 =====
  /** 发送消息 */
  sendMessage: (content: string) => Promise<void>
  /** 中止当前运行 */
  abortRun: () => void
  /** 清空消息并开始新对话 */
  clearMessages: () => void
  
  // ===== HITL 操作 =====
  /** 确认中断操作 */
  confirmInterrupt: UseAgentHitlReturn['confirmInterrupt']
  /** 拒绝中断操作 */
  rejectInterrupt: UseAgentHitlReturn['rejectInterrupt']
  
  // ===== 工具方法 =====
  /** 获取工具显示名称 */
  getToolDisplayName: typeof getToolDisplayName
  /** 检查是否为 HITL 工具 */
  isHitlTool: typeof isHitlTool
  
  // ===== 高级访问 =====
  /** 状态管理器 (用于高级用例) */
  stateManager: UseAgentStateReturn
}

/**
 * 默认配置
 */
const DEFAULT_OPTIONS: Required<AgentOptions> = {
  url: '/api/agent',
  threadId: '',
  debug: false,
}

/**
 * 运行结果接口（来自 runAgent 返回值）
 */
interface RunAgentResult {
  result?: unknown
  newMessages?: Array<{ id: string; role: string; content: string }>
}

/**
 * AG-UI Agent 组合式函数
 * 
 * 提供完整的 Agent 交互能力：
 * - 消息发送与流式接收
 * - 工具调用状态跟踪
 * - Human-in-the-Loop (HITL) 支持
 * - 会话管理
 * 
 * @param options - Agent 配置选项
 * @returns Agent 操作接口
 * 
 * @example
 * ```ts
 * const {
 *   messages,
 *   loading,
 *   sendMessage,
 *   confirmInterrupt,
 *   rejectInterrupt,
 * } = useAgent({ url: '/api/agent' })
 * 
 * // 发送消息
 * await sendMessage('Hello!')
 * 
 * // 处理 HITL 确认
 * if (isAwaitingConfirmation.value) {
 *   await confirmInterrupt()
 * }
 * ```
 */
export function useAgent(options: AgentOptions = {}): UseAgentReturn {
  const config = { ...DEFAULT_OPTIONS, ...options }
  
  // ===== 初始化模块 =====
  
  // 状态管理
  const stateManager = useAgentState()
  
  // 运行状态追踪
  const isRunning = ref(false)
  
  // ===== 单例 HttpAgent 实例（AG-UI 最佳实践）=====
  
  /**
   * 复用单个 HttpAgent 实例
   * - 中间件只注册一次
   * - 每次运行前更新 threadId
   * - 减少实例创建开销
   */
  const httpAgent = new HttpAgent({
    url: config.url,
    threadId: stateManager.state.threadId,
  })
  
  // 注册中间件（只执行一次）
  const middlewares = composeMiddlewares(
    createErrorHandlingMiddleware({
      logPrefix: '[Agent]',
      onError: (error) => {
        stateManager.setError(error.message)
      },
    }),
    config.debug ? createLoggingMiddleware({ debug: true, logPrefix: '[Agent]' }) : null,
    config.debug ? createPerformanceMiddleware({ logPrefix: '[Agent][Perf]' }) : null,
  )
  
  middlewares.forEach(middleware => {
    httpAgent.use(middleware as any)
  })
  
  if (config.debug) {
    console.log('[Agent] ✅ HttpAgent initialized with middlewares:', middlewares.length)
  }

  // ===== 内部方法 =====

  /**
   * 构建发送给后端的消息列表
   * 参考 CopilotKit 的消息过滤逻辑
   */
  function buildMessagesForBackend(): Array<{ id: string; role: 'user' | 'assistant'; content: string }> {
    return stateManager.state.messages
      .filter((m) => {
        // 过滤掉纯 UI 消息
        if (m.isSynthetic) return false
        // 保留用户消息
        if (m.role === 'user') return true
        // 保留有内容的助手消息（不包含工具调用的）
        if (m.role === 'assistant' && !m.toolCalls?.length && m.content) return true
        return false
      })
      .map((m) => ({
        id: m.id,
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }))
  }

  /**
   * 发送消息的内部实现
   * 
   * AG-UI 最佳实践：
   * 1. 复用单个 HttpAgent 实例
   * 2. 每次运行前更新 threadId
   * 3. 处理 RunAgentResult 返回值
   */
  async function sendMessageInternal(content: string): Promise<void> {
    const trimmed = content.trim()
    if (!trimmed || stateManager.state.isLoading) return

    // 添加用户消息到状态
    stateManager.appendUserMessage(trimmed)

    // 中止之前的运行
    if (isRunning.value) {
      httpAgent.abortRun()
    }

    isRunning.value = true
    stateManager.setLoading(true)
    stateManager.setError(null)
    const runId = stateManager.newRunId()
    
    // 每次运行使用新的 threadId（避免后端 checkpoint 问题）
    const perRunThreadId = `run-${runId}`

    // 更新 HttpAgent 的 threadId（复用实例）
    httpAgent.threadId = perRunThreadId
    
    // 同步更新状态管理器中的 threadId，用于 HITL resume
    stateManager.state.threadId = perRunThreadId

    // 发送完整的消息历史
    const messagesForBackend = buildMessagesForBackend()
    httpAgent.setMessages(messagesForBackend)

    if (config.debug) {
      console.log('[Agent] 📤 Sending to backend:', {
        threadId: perRunThreadId,
        messageCount: messagesForBackend.length,
      })
    }

    try {
      const runInput = {
        runId,
        threadId: perRunThreadId,
        tools: [] as Array<{ name: string; description: string; parameters?: unknown }>,
        context: [],
        forwardedProps: {},
      }

      // 创建事件订阅器
      const subscriber = createAgentSubscriber({
        stateManager,
        onRunFinished: () => {
          isRunning.value = false
        },
        onRunFailed: () => {
          isRunning.value = false
        },
        onToolRequiresConfirmation: (toolCallId, interrupt) => {
          if (config.debug) {
            console.log('[Agent] Tool requires confirmation:', toolCallId, interrupt)
          }
        },
        onCustomEvent: (event) => {
          if (config.debug) {
            console.log('[Agent] Custom event:', event)
          }
        },
      })
      
      // 执行并处理返回结果
      const result = await httpAgent.runAgent(runInput, subscriber) as RunAgentResult
      
      // 处理 RunAgentResult（AG-UI 最佳实践）
      if (result?.newMessages?.length) {
        if (config.debug) {
          console.log('[Agent] ✅ Run completed with new messages:', result.newMessages.length)
        }
      }
    } catch (error) {
      // 中间件已处理错误，这里只做状态清理
      if (!stateManager.state.error) {
        stateManager.setError(error instanceof Error ? error.message : 'Unknown error occurred')
      }
      stateManager.setLoading(false)
      isRunning.value = false
    }
  }

  // ===== HITL 模块初始化 =====
  // 使用 LangGraph interrupt/resume 最佳实践
  // 前端调用 /api/agent/resume 恢复执行，不再发送消息
  
  const hitl = useAgentHitl({
    stateManager,
    resumeUrl: '/api/agent/resume',
    debug: config.debug,
  })

  // ===== 公共方法 =====

  /**
   * 发送消息
   */
  async function sendMessage(content: string): Promise<void> {
    return sendMessageInternal(content)
  }

  /**
   * 中止当前运行
   */
  function abortRun(): void {
    if (isRunning.value) {
      httpAgent.abortRun()
      isRunning.value = false
      stateManager.setLoading(false)
    }
  }

  /**
   * 清空消息并开始新对话
   */
  function clearMessages(): void {
    abortRun()
    stateManager.reset()
  }
  
  // ===== 生命周期管理 =====
  
  // 组件卸载时清理资源
  onUnmounted(() => {
    abortRun()
  })

  // ===== 返回接口 =====

  return {
    // 状态 (计算属性保证响应式)
    messages: computed(() => stateManager.state.messages),
    loading: computed(() => stateManager.state.isLoading),
    error: computed(() => stateManager.state.error),
    pendingInterrupt: computed(() => stateManager.state.pendingInterrupt),
    isAwaitingConfirmation: computed(() => stateManager.state.isAwaitingConfirmation),
    
    // 核心操作
    sendMessage,
    abortRun,
    clearMessages,
    
    // HITL 操作
    confirmInterrupt: hitl.confirmInterrupt,
    rejectInterrupt: hitl.rejectInterrupt,
    
    // 工具方法
    getToolDisplayName,
    isHitlTool,
    
    // 高级访问
    stateManager,
  }
}
