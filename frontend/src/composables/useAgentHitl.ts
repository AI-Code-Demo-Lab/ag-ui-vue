/**
 * Human-in-the-Loop (HITL) Management
 * 
 * 使用 LangGraph interrupt/resume 最佳实践：
 * - 后端使用 interrupt() 暂停执行
 * - 前端调用 /api/agent/resume 恢复执行 (SSE 流式响应)
 * - 使用 Command(resume=...) 传递用户决策
 * 
 * 参考文档：
 * - https://docs.langchain.com/oss/python/langgraph/interrupts
 * - https://docs.copilotkit.ai/langgraph/human-in-the-loop/interrupt-flow
 */

import type { UseAgentStateReturn } from './useAgentState'
import type { InterruptInfo } from '@/types/agent'

/**
 * HITL 选项
 */
export interface UseAgentHitlOptions {
  /** 状态管理 */
  stateManager: UseAgentStateReturn
  /** Resume API URL */
  resumeUrl?: string
  /** 调试模式 */
  debug?: boolean
}

/**
 * HITL Hook 返回值
 */
export interface UseAgentHitlReturn {
  /** 确认中断操作 */
  confirmInterrupt: (data?: Record<string, unknown>) => Promise<void>
  /** 拒绝中断操作 */
  rejectInterrupt: (reason?: string) => Promise<void>
  /** 获取当前待确认的中断信息 */
  getPendingInterrupt: () => InterruptInfo | null
  /** 检查是否有待确认的操作 */
  isAwaitingConfirmation: () => boolean
}

/**
 * Human-in-the-Loop Hook
 * 
 * 使用 LangGraph interrupt/resume 模式：
 * 1. 后端工具调用 interrupt() 暂停执行
 * 2. 前端显示确认 UI
 * 3. 用户确认/拒绝后调用 resume API (SSE)
 * 4. 后端使用 Command(resume=...) 恢复执行并流式返回结果
 */
export function useAgentHitl(options: UseAgentHitlOptions): UseAgentHitlReturn {
  const { 
    stateManager, 
    resumeUrl = '/api/agent/resume',
    debug = false,
  } = options

  /**
   * 调用 Resume API 并处理 SSE 流
   */
  async function streamResumeApi(resumeData: Record<string, unknown>): Promise<void> {
    const threadId = stateManager.state.threadId
    
    if (debug) {
      console.log('[HITL] 📤 Calling resume API (SSE):', { threadId, resumeData })
    }

    const response = await fetch(resumeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'text/event-stream',
      },
      body: JSON.stringify({
        threadId,
        resumeData,
      }),
    })

    if (!response.ok) {
      const error = await response.text()
      throw new Error(`Resume API failed: ${error}`)
    }

    if (!response.body) {
      throw new Error('No response body')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    
    // 准备 AI 回复消息
    let aiMessageId: string | null = null
    let aiContent = ''
    
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n\n')
        buffer = lines.pop() || '' // 保留未完成的部分
        
        for (const block of lines) {
          const eventMatch = block.match(/^event: (.+)$/m)
          const dataMatch = block.match(/^data: (.+)$/m)
          
          if (eventMatch && dataMatch) {
            const eventType = eventMatch[1].trim()
            const dataStr = dataMatch[1].trim()
            
            try {
              const data = JSON.parse(dataStr)
              
              if (eventType === 'text-message-content') {
                if (!aiMessageId) {
                  // 初始化消息
                  const newId = data.messageId || `ai-reply-${Date.now()}`
                  aiMessageId = newId
                  stateManager.appendAssistantMessage(newId)
                }
                // 更新内容
                aiContent += data.content
                if (aiMessageId) {
                  stateManager.updateMessageContent(aiMessageId, aiContent)
                }
              } else if (eventType === 'run-failed') {
                throw new Error(data.message || 'Run failed')
              }
            } catch (e) {
              console.warn('[HITL] Failed to parse SSE data:', e)
            }
          }
        }
      }
      
      if (aiMessageId) {
        stateManager.finalizeMessage(aiMessageId)
      }
      
    } catch (error) {
      console.error('[HITL] SSE stream error:', error)
      throw error
    } finally {
      reader.releaseLock()
    }
  }

  /**
   * 获取当前待确认的中断信息
   */
  function getPendingInterrupt(): InterruptInfo | null {
    return stateManager.state.pendingInterrupt
  }

  /**
   * 检查是否有待确认的操作
   */
  function isAwaitingConfirmation(): boolean {
    return stateManager.state.isAwaitingConfirmation
  }

  /**
   * 确认中断操作
   */
  async function confirmInterrupt(data?: Record<string, unknown>): Promise<void> {
    const interrupt = getPendingInterrupt()
    if (!interrupt || !isAwaitingConfirmation()) {
      return
    }

    const toolCallId = stateManager.state.interruptId

    try {
      stateManager.setLoading(true)
      
      // 先更新工具状态，提供即时反馈
      if (toolCallId) {
        stateManager.updateToolCall(toolCallId, { status: 'completed' })
      }
      
      // 清除中断状态
      stateManager.clearInterrupt()

      // 调用 Resume API (流式)
      await streamResumeApi({
        approved: true,
        ...data,
      })

    } catch (error) {
      console.error('[HITL] ❌ Confirm failed:', error)
      stateManager.setError(error instanceof Error ? error.message : 'Confirm failed')
      
      // 恢复中断状态以便重试
      if (toolCallId) {
        stateManager.updateToolCall(toolCallId, { status: 'awaiting_confirmation' })
      }
    } finally {
      stateManager.setLoading(false)
    }
  }

  /**
   * 拒绝中断操作
   */
  async function rejectInterrupt(reason?: string): Promise<void> {
    const interrupt = getPendingInterrupt()
    const awaiting = isAwaitingConfirmation()
    
    if (!interrupt || !awaiting) return

    const toolCallId = stateManager.state.interruptId

    try {
      stateManager.setLoading(true)
      
      // 先更新工具状态为取消
      if (toolCallId) {
        stateManager.updateToolCall(toolCallId, { status: 'cancelled' })
      }
      
      // 清除中断状态
      stateManager.clearInterrupt()

      // 调用 Resume API (流式)
      await streamResumeApi({
        approved: false,
        reason: reason || '用户取消',
      })

    } catch (error) {
      console.error('[HITL] ❌ Reject failed:', error)
      stateManager.setError(error instanceof Error ? error.message : 'Reject failed')
    } finally {
      stateManager.setLoading(false)
    }
  }

  return {
    confirmInterrupt,
    rejectInterrupt,
    getPendingInterrupt,
    isAwaitingConfirmation,
  }
}
