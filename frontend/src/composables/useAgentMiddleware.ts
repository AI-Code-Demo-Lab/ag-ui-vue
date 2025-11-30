/**
 * AG-UI Agent Middleware
 * 
 * 参考 AG-UI 官方最佳实践，提供中间件支持：
 * - 日志中间件：记录请求/响应日志
 * - 错误处理中间件：统一错误处理
 * - 性能监控中间件：记录执行时间
 * 
 * @module useAgentMiddleware
 */

/**
 * 运行输入参数类型
 */
export interface RunAgentInput {
  runId?: string
  threadId?: string
  tools?: unknown[]
  context?: unknown[]
  forwardedProps?: Record<string, unknown>
}

/**
 * 运行结果类型
 */
export interface RunAgentResult {
  result?: unknown
  newMessages?: Array<{ id: string; role: string; content: string }>
}

/**
 * 中间件下一步处理器
 */
export interface MiddlewareNext {
  run: (input: RunAgentInput) => Promise<RunAgentResult> | RunAgentResult
}

/**
 * 中间件函数类型
 */
export type MiddlewareFunction = (
  input: RunAgentInput,
  next: MiddlewareNext
) => Promise<RunAgentResult> | RunAgentResult

/**
 * 中间件配置选项
 */
export interface MiddlewareOptions {
  /** 是否启用调试模式 */
  debug?: boolean
  /** 日志前缀 */
  logPrefix?: string
  /** 自定义错误处理器 */
  onError?: (error: Error) => void
}

/**
 * 创建日志中间件
 * 
 * 记录 Agent 运行的输入/输出日志
 * 
 * @param options - 中间件选项
 * @returns 中间件函数
 */
export function createLoggingMiddleware(options: MiddlewareOptions = {}): MiddlewareFunction {
  const { debug = false, logPrefix = '[Agent]' } = options
  
  return (input, next) => {
    if (!debug) {
      return next.run(input)
    }
    
    const startTime = performance.now()
    const runId = input.runId || 'unknown'
    
    console.log(`${logPrefix} 🚀 Run started:`, {
      runId,
      threadId: input.threadId,
      toolCount: input.tools?.length || 0,
      contextCount: input.context?.length || 0,
    })
    
    // 包装 next.run 以捕获结果
    const result = next.run(input)
    
    // 如果返回 Promise，添加完成日志
    if (result instanceof Promise) {
      return result.then((res) => {
        const duration = (performance.now() - startTime).toFixed(2)
        console.log(`${logPrefix} ✅ Run completed:`, {
          runId,
          duration: `${duration}ms`,
          newMessageCount: res?.newMessages?.length || 0,
        })
        return res
      }).catch((error) => {
        const duration = (performance.now() - startTime).toFixed(2)
        console.error(`${logPrefix} ❌ Run failed:`, {
          runId,
          duration: `${duration}ms`,
          error: error instanceof Error ? error.message : String(error),
        })
        throw error
      })
    }
    
    return result
  }
}

/**
 * 创建错误处理中间件
 * 
 * 统一捕获和处理 Agent 运行中的错误
 * 
 * @param options - 中间件选项
 * @returns 中间件函数
 */
export function createErrorHandlingMiddleware(options: MiddlewareOptions = {}): MiddlewareFunction {
  const { onError, logPrefix = '[Agent]' } = options
  
  return (input, next) => {
    try {
      const result = next.run(input)
      
      if (result instanceof Promise) {
        return result.catch((error) => {
          const wrappedError = error instanceof Error 
            ? error 
            : new Error(String(error))
          
          console.error(`${logPrefix} Error in run ${input.runId}:`, wrappedError.message)
          onError?.(wrappedError)
          
          throw wrappedError
        })
      }
      
      return result
    } catch (error) {
      const wrappedError = error instanceof Error 
        ? error 
        : new Error(String(error))
      
      console.error(`${logPrefix} Sync error in run ${input.runId}:`, wrappedError.message)
      onError?.(wrappedError)
      
      throw wrappedError
    }
  }
}

/**
 * 创建性能监控中间件
 * 
 * 记录每次运行的执行时间
 * 
 * @param options - 中间件选项
 * @returns 中间件函数
 */
export function createPerformanceMiddleware(options: MiddlewareOptions = {}): MiddlewareFunction {
  const { logPrefix = '[Agent][Perf]' } = options
  
  return (input, next) => {
    const startTime = performance.now()
    const runId = input.runId || 'unknown'
    
    const result = next.run(input)
    
    if (result instanceof Promise) {
      return result.finally(() => {
        const duration = performance.now() - startTime
        console.log(`${logPrefix} Run ${runId}: ${duration.toFixed(2)}ms`)
      })
    }
    
    const duration = performance.now() - startTime
    console.log(`${logPrefix} Run ${runId}: ${duration.toFixed(2)}ms`)
    
    return result
  }
}

/**
 * 创建重试中间件
 * 
 * 在发生特定错误时自动重试
 * 
 * @param maxRetries - 最大重试次数
 * @param retryDelay - 重试延迟（毫秒）
 * @returns 中间件函数
 */
export function createRetryMiddleware(
  maxRetries: number = 2,
  retryDelay: number = 1000
): MiddlewareFunction {
  return async (input, next) => {
    let lastError: Error | null = null
    
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const result = await next.run(input)
        return result
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error))
        
        // 如果是用户主动取消，不重试
        if (lastError.name === 'AbortError') {
          throw lastError
        }
        
        if (attempt < maxRetries) {
          console.warn(`[Agent] Retry attempt ${attempt + 1}/${maxRetries}:`, lastError.message)
          await new Promise(resolve => setTimeout(resolve, retryDelay))
        }
      }
    }
    
    throw lastError
  }
}

/**
 * 组合多个中间件
 * 
 * @param middlewares - 中间件列表
 * @returns 组合后的中间件数组
 */
export function composeMiddlewares(
  ...middlewares: (MiddlewareFunction | undefined | null)[]
): MiddlewareFunction[] {
  return middlewares.filter((m): m is MiddlewareFunction => m != null)
}
