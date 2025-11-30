/**
 * AG-UI Agent 组合式函数
 * 使用 @ag-ui/client 的 HttpAgent + AgentSubscriber 最佳实践
 * 支持 Human-in-the-Loop (HITL) 工具确认
 */

import { reactive, ref } from 'vue'
import { v4 as uuidv4 } from 'uuid'
import { HttpAgent } from '@ag-ui/client'
import type { AgentSubscriber } from '@ag-ui/client'
import type {
  TextMessageStartEvent,
  TextMessageContentEvent,
  TextMessageEndEvent,
  ToolCallStartEvent,
  ToolCallArgsEvent,
  ToolCallEndEvent,
  RunErrorEvent,
} from '@ag-ui/core'
import type { Message, ToolCall, HitlConfirmationPreview } from '@/types/ag-ui'
import { isHitlTool } from '@/types/ag-ui'

// HITL 待确认的工具调用信息
interface PendingHitlConfirmation {
  type?: string  // 'hitl_confirmation'
  toolCallId: string
  toolName: string
  toolArgs: Record<string, unknown>
  preview: HitlConfirmationPreview
}

interface AgentState {
  messages: Message[]
  isLoading: boolean
  error: string | null
  currentStreamingMessageId: string | null
  activeToolCalls: Map<string, ToolCall>
  // HITL 状态
  pendingConfirmation: PendingHitlConfirmation | null
  isAwaitingConfirmation: boolean
}

export function useAgent(agentUrl: string = '/api/agent') {
  // 响应式状态
  const state = reactive<AgentState>({
    messages: [],
    isLoading: false,
    error: null,
    currentStreamingMessageId: null,
    activeToolCalls: new Map(),
    pendingConfirmation: null,
    isAwaitingConfirmation: false,
  })

  const threadId = ref(uuidv4())
  let isRunning = false

  // 创建 HttpAgent 实例，threadId 在构造时设置
  let httpAgent = new HttpAgent({
    url: agentUrl,
    threadId: threadId.value,
  })

  /**
   * 查找或创建工具调用的目标消息
   */
  function findOrCreateToolMessage(toolCallId: string, parentMessageId?: string): Message {
    // 策略 1: 使用 parentMessageId
    if (parentMessageId) {
      const found = state.messages.find((m) => m.id === parentMessageId)
      if (found) return found
    }

    // 策略 2: 使用当前流式消息
    if (state.currentStreamingMessageId) {
      const found = state.messages.find((m) => m.id === state.currentStreamingMessageId)
      if (found) return found
    }

    // 策略 3: 创建新的助手消息（仅用于前端展示，不回传给后端）
    const newMessage: Message = {
      id: `tool-msg-${toolCallId}`,
      role: 'assistant',
      content: '',
      toolCalls: [],
      isStreaming: true,
      isSynthetic: true,
    }
    state.messages.push(newMessage)
    return newMessage
  }

  /**
   * 创建 AgentSubscriber - 官方推荐的事件处理模式
   */
  function createSubscriber(): AgentSubscriber {
    return {
      // ===== 生命周期事件 =====
      onRunInitialized() {
        state.isLoading = true
        state.error = null
      },

      onRunFailed({ error }) {
        state.isLoading = false
        state.error = error.message || 'Unknown error'
        isRunning = false
      },

      onRunFinalized() {
        // 确保所有流式消息标记为完成
        state.messages.forEach((m) => {
          if (m.isStreaming) {
            m.isStreaming = false
          }
        })
        state.isLoading = false
        state.currentStreamingMessageId = null
        isRunning = false
      },

      // ===== 错误事件 =====
      onRunErrorEvent({ event }: { event: RunErrorEvent }) {
        state.error = event.message || 'Unknown error'
        state.isLoading = false
      },

      // ===== 文本消息事件 =====
      onTextMessageStartEvent({ event }: { event: TextMessageStartEvent }) {
        const messageId = event.messageId
        if (!messageId) return

        const newMessage: Message = {
          id: messageId,
          role: (event.role as Message['role']) || 'assistant',
          content: '',
          isStreaming: true,
        }
        state.messages.push(newMessage)
        state.currentStreamingMessageId = messageId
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

        const message = state.messages.find((m) => m.id === messageId)
        if (message) {
          // 如果该消息包含 HITL 工具调用，不更新文字内容（确认卡片已足够）
          const hasHitlToolCall = message.toolCalls?.some(tc => tc.requiresConfirmation)
          if (hasHitlToolCall) {
            return // 忽略 HITL 工具调用消息的文字内容
          }
          
          // 使用官方提供的 textMessageBuffer，已自动拼接
          message.content = textMessageBuffer
        }
      },

      onTextMessageEndEvent({ event }: { event: TextMessageEndEvent }) {
        const messageId = event.messageId
        if (!messageId) return

        const message = state.messages.find((m) => m.id === messageId)
        if (message) {
          message.isStreaming = false
        }
        state.currentStreamingMessageId = null
      },

      // ===== 工具调用事件 =====
      onToolCallStartEvent({ event }: { event: ToolCallStartEvent }) {
        const toolCallId = event.toolCallId
        const toolCallName = event.toolCallName
        if (!toolCallId || !toolCallName) return

        // 检查是否是 HITL 工具
        const requiresConfirmation = isHitlTool(toolCallName)

        const toolCall: ToolCall = {
          id: toolCallId,
          name: toolCallName,
          arguments: '',
          status: 'pending',
          requiresConfirmation,
        }
        state.activeToolCalls.set(toolCallId, toolCall)

        const targetMessage = findOrCreateToolMessage(toolCallId, event.parentMessageId)
        
        // 如果是 HITL 工具，清除该消息的文字内容
        // 因为 LLM 可能会同时返回工具调用和询问文字，但确认卡片已经足够
        if (requiresConfirmation && targetMessage) {
          targetMessage.content = ''
        }
        if (!targetMessage.toolCalls) {
          targetMessage.toolCalls = []
        }
        targetMessage.toolCalls.push(toolCall)
      },

      onToolCallArgsEvent({ event }: { event: ToolCallArgsEvent }) {
        const toolCallId = event.toolCallId
        const delta = event.delta
        if (!toolCallId) return

        const toolCall = state.activeToolCalls.get(toolCallId)
        if (toolCall && delta) {
          toolCall.arguments += delta
          toolCall.status = 'executing'
        }
      },

      onToolCallEndEvent({ event }: { event: ToolCallEndEvent }) {
        const toolCallId = event.toolCallId
        if (!toolCallId) return

        const toolCall = state.activeToolCalls.get(toolCallId)
        if (toolCall) {
          // 标记工具调用参数接收完成，等待结果
          // HITL 检测在 onToolCallResultEvent 中根据后端返回的 requires_confirmation 标记进行
          if (toolCall.status === 'executing') {
            // 保持 executing 状态，等待结果事件
          }
        }
      },

      onToolCallResultEvent({ event, messages }) {
        const toolCallId = event.toolCallId
        const result = event.content // 官方 API 使用 content 而非 result
        if (!toolCallId) return

        const toolCall = state.activeToolCalls.get(toolCallId)
        if (toolCall && result) {
          toolCall.result = result
          
          // 检查结果是否包含 requires_confirmation 标记（来自后端 HITL 工具）
          try {
            const resultData = JSON.parse(result)
            if (resultData.requires_confirmation === true) {
              // HITL 工具：设置为待确认状态
              toolCall.status = 'awaiting_confirmation'
              toolCall.requiresConfirmation = true
              toolCall.confirmationPreview = {
                type: resultData.type || 'unknown',
                action: resultData.action,
                importance: resultData.importance,
                details: resultData.details,
                message: resultData.message,
                warning: resultData.warning,
                to: resultData.to,
                subject: resultData.subject,
                body: resultData.body,
                cc: resultData.cc,
                data_type: resultData.data_type,
                identifier: resultData.identifier,
                reason: resultData.reason,
              }
              // 设置全局待确认状态
              state.pendingConfirmation = {
                toolCallId: toolCall.id,
                toolName: toolCall.name,
                toolArgs: JSON.parse(toolCall.arguments || '{}'),
                preview: toolCall.confirmationPreview,
              }
              state.isAwaitingConfirmation = true
            }
          } catch {
            // 解析失败，继续正常处理
            toolCall.status = 'completed'
          }
          
          // 非 HITL 工具：标记为完成
          if (!toolCall.requiresConfirmation) {
            toolCall.status = 'completed'
          }
          
          // 清除待确认状态（如果已处理）
          if (state.pendingConfirmation?.toolCallId === toolCallId && toolCall.status === 'completed') {
            state.pendingConfirmation = null
            state.isAwaitingConfirmation = false
          }
        }
        
        // 关键：返回 AgentStateMutation，把 tool 消息添加到 HttpAgent 的 messages
        // 使用 event.messageId（后端生成的 ID），确保前后端一致
        return {
          messages: [
            ...messages,
            {
              id: event.messageId || `tool-${toolCallId}`,
              role: 'tool' as const,
              content: result || '',
              toolCallId: toolCallId,
            },
          ],
        }
      },

    }
  }

  /**
   * 使用 HttpAgent.runAgent() 发送消息
   *
   * 策略：每次发送消息时使用新的 threadId，避免历史同步问题
   * - 创建新的 HttpAgent 和 threadId
   * - 发送过滤后的对话历史（只包括 user 和纯文字 assistant 消息）
   * - 这样可以保持对话上下文，同时避免 tool 消息 ID 冲突
   */
  async function sendMessage(content: string) {
    const trimmed = content.trim()
    if (!trimmed || state.isLoading) return

    // 1. 本地 UI：记录用户消息
    const userMessage: Message = {
      id: uuidv4(),
      role: 'user',
      content: trimmed,
    }
    state.messages.push(userMessage)

    // 2. 如有正在运行的请求，先中止
    if (isRunning) {
      httpAgent.abortRun()
    }

    isRunning = true
    state.isLoading = true
    state.error = null

    // 3. 每次使用新的 threadId，避免与后端 checkpoint 历史冲突
    threadId.value = uuidv4()
    httpAgent = new HttpAgent({
      url: agentUrl,
      threadId: threadId.value,
    })

    // 4. 构建过滤后的消息历史：
    //    - 只包括 user 消息和纯文字 assistant 消息
    //    - 排除 tool 消息和包含 toolCalls 的 assistant 消息
    //    - 排除 synthetic 消息
    const filteredMessages = state.messages
      .filter((m) => {
        // 排除 synthetic 消息
        if (m.isSynthetic) return false
        // 保留 user 消息
        if (m.role === 'user') return true
        // 保留没有 toolCalls 的 assistant 消息（纯文字回复）
        if (m.role === 'assistant' && !m.toolCalls?.length && m.content) return true
        return false
      })
      .map((m) => ({
        id: m.id,
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }))

    httpAgent.setMessages(filteredMessages)

    try {
      await httpAgent.runAgent(
        {
          runId: uuidv4(),
          tools: [],
          context: [],
          forwardedProps: {},
        },
        createSubscriber()
      )
    } catch (error) {
      state.error = error instanceof Error ? error.message : 'Unknown error occurred'
      state.isLoading = false
      isRunning = false
    }
  }

  /**
   * 中止当前运行
   */
  function abortRun() {
    if (isRunning) {
      httpAgent.abortRun()
      isRunning = false
      state.isLoading = false
    }
  }

  /**
   * 确认 HITL 工具调用
   * 发送确认消息给后端，让 AI 知道用户的决定并执行后续操作
   */
  async function confirmToolCall(toolCallId: string) {
    const toolCall = state.activeToolCalls.get(toolCallId)
    if (!toolCall || toolCall.status !== 'awaiting_confirmation') return

    // 更新工具状态
    toolCall.status = 'completed'
    state.pendingConfirmation = null
    state.isAwaitingConfirmation = false

    // 构建确认消息，包含工具名称和参数，让 AI 知道用户确认了什么
    const toolDisplayName = getToolDisplayName(toolCall.name)
    let confirmationDetails = ''
    try {
      const args = JSON.parse(toolCall.arguments || '{}')
      if (toolCall.name === 'delete_data') {
        confirmationDetails = `删除 ${args.data_type || '数据'}: ${args.identifier || '未知'}`
      } else if (toolCall.name === 'send_email') {
        confirmationDetails = `发送邮件给 ${args.to || '未知'}`
      } else if (toolCall.name === 'confirm_action') {
        confirmationDetails = args.action || '操作'
      }
    } catch {
      confirmationDetails = toolDisplayName
    }

    // 发送确认消息给后端，触发 AI 后续处理
    const confirmMessage = `[用户确认] 我已确认执行「${confirmationDetails}」操作，请继续执行并告知我结果。`
    await sendMessage(confirmMessage)
  }

  /**
   * 拒绝 HITL 工具调用
   * 发送取消消息给后端，让 AI 知道用户的决定
   */
  async function rejectToolCall(toolCallId: string, reason?: string) {
    const toolCall = state.activeToolCalls.get(toolCallId)
    if (!toolCall || toolCall.status !== 'awaiting_confirmation') return

    // 更新工具状态
    toolCall.status = 'error'
    state.pendingConfirmation = null
    state.isAwaitingConfirmation = false

    // 构建取消消息
    const toolDisplayName = getToolDisplayName(toolCall.name)
    const reasonText = reason ? `，原因: ${reason}` : ''
    
    // 发送取消消息给后端，触发 AI 响应
    const rejectMessage = `[用户取消] 我取消了「${toolDisplayName}」操作${reasonText}。请不要执行该操作。`
    await sendMessage(rejectMessage)
  }

  /**
   * 获取工具显示名称
   */
  function getToolDisplayName(name: string): string {
    const names: Record<string, string> = {
      'confirm_action': '确认操作',
      'send_email': '发送邮件',
      'delete_data': '删除数据',
    }
    return names[name] || name
  }

  /**
   * 清空所有消息并开始新对话
   */
  function clearMessages() {
    abortRun()
    state.messages = []
    state.error = null
    state.activeToolCalls.clear()
    state.pendingConfirmation = null
    state.isAwaitingConfirmation = false
    threadId.value = uuidv4()
    // 重新创建 HttpAgent 实例以使用新的 threadId
    httpAgent = new HttpAgent({
      url: agentUrl,
      threadId: threadId.value,
    })
  }

  return {
    // 响应式计算属性
    get messagesArray() {
      return state.messages
    },
    get loading() {
      return state.isLoading
    },
    get errorMessage() {
      return state.error
    },
    get pendingConfirmation() {
      return state.pendingConfirmation
    },
    get isAwaitingConfirmation() {
      return state.isAwaitingConfirmation
    },

    // 操作方法
    sendMessage,
    abortRun,
    clearMessages,
    // HITL 方法
    confirmToolCall,
    rejectToolCall,
  }
}
