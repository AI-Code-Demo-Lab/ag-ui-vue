/**
 * Composables Index
 * 统一导出所有 Agent 相关的组合式函数
 */

// 主入口
export { useAgent, type UseAgentReturn } from './useAgent'

// 状态管理
export { useAgentState, type UseAgentStateReturn, type AgentState } from './useAgentState'

// 事件处理
export { 
  createAgentSubscriber, 
  getToolDisplayName, 
  isHitlTool,
  type EventHandlerOptions,
} from './useAgentEvents'

// HITL 处理
export { 
  useAgentHitl, 
  type UseAgentHitlOptions, 
  type UseAgentHitlReturn,
} from './useAgentHitl'

// 中间件
export {
  createLoggingMiddleware,
  createErrorHandlingMiddleware,
  createPerformanceMiddleware,
  createRetryMiddleware,
  composeMiddlewares,
  type MiddlewareFunction,
  type MiddlewareOptions,
  type RunAgentInput,
  type RunAgentResult,
} from './useAgentMiddleware'

// 类型重新导出
export type {
  Message,
  ToolCall,
  InterruptInfo,
  AgentOptions,
  HitlConfirmationPreview,
  ToolCallStatus,
  MessageRole,
} from '@/types/agent'
