<script setup lang="ts">
import { ref, nextTick, watch } from 'vue'
import { useAgent, type ToolCall } from '@/composables/useAgent'
import type { HitlConfirmationPreview } from '@/types/agent'
import { marked } from 'marked'

// 配置 marked 渲染器
marked.setOptions({
  breaks: true,
  gfm: true,
})

// 初始化 Agent (使用重构后的模块化架构)
const agent = useAgent()
const inputMessage = ref('')
const messagesContainer = ref<HTMLElement | null>(null)
const rejectReason = ref('')

// 直接使用 agent 返回的 ComputedRef (Vue 模板会自动解包)
const messages = agent.messages
const isLoading = agent.loading
const error = agent.error
// HITL 状态（使用 interrupt/resume 模式）
const pendingInterrupt = agent.pendingInterrupt
const isAwaitingConfirmation = agent.isAwaitingConfirmation
// 暴露给开发者调试用
console.debug('HITL State available:', { pendingInterrupt, isAwaitingConfirmation })

// 新消息时自动滚动到底部
watch(
  () => messages.value.length,
  async () => {
    await nextTick()
    scrollToBottom()
  }
)

// 流式内容更新时滚动
watch(
  () => messages.value.map((m: { content: string }) => m.content).join(''),
  async () => {
    await nextTick()
    scrollToBottom()
  }
)

// 工具调用状态变化时滚动（参数、结果更新）
watch(
  () => messages.value.map((m: any) => 
    m.toolCalls?.map((tc: any) => `${tc.arguments}${tc.result}${tc.status}`).join('') || ''
  ).join(''),
  async () => {
    await nextTick()
    scrollToBottom()
  },
  { deep: true }
)

function scrollToBottom() {
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}

async function handleSubmit() {
  if (!inputMessage.value.trim() || isLoading.value) return
  const message = inputMessage.value
  inputMessage.value = ''
  await agent.sendMessage(message)
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    handleSubmit()
  }
}

function renderMarkdown(content: string): string {
  return marked(content) as string
}

function formatToolArgs(args: string): string {
  try {
    const parsed = JSON.parse(args)
    return JSON.stringify(parsed, null, 2)
  } catch {
    return args
  }
}

function formatToolResult(result: string): string {
  try {
    const parsed = JSON.parse(result)
    return JSON.stringify(parsed, null, 2)
  } catch {
    return result
  }
}

function getToolStatusClass(status: ToolCall['status']): string {
  switch (status) {
    case 'pending':
      return 'bg-yellow-100 text-yellow-800'
    case 'executing':
      return 'bg-blue-100 text-blue-800'
    case 'completed':
      return 'bg-green-100 text-green-800'
    case 'error':
      return 'bg-red-100 text-red-800'
    case 'awaiting_confirmation':
      return 'bg-purple-100 text-purple-800'
    case 'cancelled':
      return 'bg-gray-100 text-gray-500'
    default:
      return 'bg-gray-100 text-gray-800'
  }
}

function getToolStatusText(status: ToolCall['status']): string {
  switch (status) {
    case 'pending':
      return '等待中'
    case 'executing':
      return '执行中'
    case 'completed':
      return '已完成'
    case 'error':
      return '错误'
    case 'awaiting_confirmation':
      return '待确认'
    case 'cancelled':
      return '已取消'
    default:
      return status
  }
}

// Tool name mapping for better display
const toolNameMap: Record<string, string> = {
  'get_weather': '🌤️ 获取天气',
  'get_current_datetime': '🕐 获取时间',
  'confirm_action': '⚠️ 确认操作',
  'send_email': '📧 发送邮件',
  'delete_data': '🗑️ 删除数据',
}

// HITL 工具列表
const hitlTools = ['confirm_action', 'send_email', 'delete_data']

function getToolDisplayName(name: string): string {
  return toolNameMap[name] || name
}

function isHitlTool(name: string): boolean {
  return hitlTools.includes(name)
}

// HITL 确认/拒绝操作（使用 interrupt/resume 模式）
async function handleConfirm(_toolCallId: string) {
  // 使用新的 interrupt/resume API
  await agent.confirmInterrupt()
}

async function handleReject(_toolCallId: string) {
  console.log('[Chat] handleReject called, toolCallId:', _toolCallId)
  // 使用新的 interrupt/resume API
  await agent.rejectInterrupt(rejectReason.value || undefined)
  rejectReason.value = ''
  console.log('[Chat] handleReject completed')
}

// 获取重要性级别的样式
function getImportanceClass(importance?: string): string {
  switch (importance) {
    case 'critical':
      return 'bg-red-100 text-red-800 border-red-300'
    case 'high':
      return 'bg-orange-100 text-orange-800 border-orange-300'
    case 'medium':
      return 'bg-yellow-100 text-yellow-800 border-yellow-300'
    case 'low':
      return 'bg-green-100 text-green-800 border-green-300'
    default:
      return 'bg-gray-100 text-gray-800 border-gray-300'
  }
}

// 格式化确认预览信息（支持 interrupt payload 格式）
function formatConfirmationPreview(preview: HitlConfirmationPreview): string[] {
  const lines: string[] = []
  
  // 显示消息（来自 interrupt payload）
  if (preview.message) lines.push(`💬 ${preview.message}`)
  
  // 根据工具类型格式化
  if (preview.type === 'human_approval') {
    if (preview.action) lines.push(`📋 操作: ${preview.action}`)
    if (preview.importance) lines.push(`⚡ 重要性: ${preview.importance}`)
    // Email 相关
    if (preview.to) lines.push(`📮 收件人: ${preview.to}`)
    if (preview.subject) lines.push(`📌 主题: ${preview.subject}`)
    if (preview.body) lines.push(`📄 正文: ${preview.body}`)
    if (preview.cc) lines.push(`📋 抄送: ${preview.cc}`)
    // Delete 相关
    if (preview.data_type) lines.push(`📦 数据类型: ${preview.data_type}`)
    if (preview.identifier) lines.push(`🔑 标识符: ${preview.identifier}`)
    if (preview.reason) lines.push(`💬 原因: ${preview.reason}`)
    if (preview.details) lines.push(`📝 详情: ${preview.details}`)
  }
  
  if (preview.warning) lines.push(preview.warning)
  
  return lines
}

// Format weather result for beautiful display
function formatWeatherResult(result: string): { formatted: string; isWeather: boolean } {
  try {
    const data = JSON.parse(result)
    if (data.city && data.temperature !== undefined) {
      // This is weather data
      const lines = [
        `📍 城市: ${data.city}`,
        `🌡️ 温度: ${data.temperature}${data.unit}`,
        `💧 湿度: ${data.humidity}`,
        `💨 风速: ${data.wind_speed}`,
        `☁️ 天气: ${data.condition}`,
        `🌬️ 空气质量: ${data.air_quality}`,
      ]
      if (data.forecast) {
        lines.push(`📅 预报: ${data.forecast}`)
      }
      return { formatted: lines.join('\n'), isWeather: true }
    }
    return { formatted: JSON.stringify(data, null, 2), isWeather: false }
  } catch {
    return { formatted: result, isWeather: false }
  }
}
</script>

<template>
  <div class="flex flex-col h-screen bg-gradient-to-b from-apple-gray-50 to-white">
    <!-- Header -->
    <header class="flex-shrink-0 px-6 py-4 bg-white/80 backdrop-blur-xl border-b border-apple-gray-100">
      <div class="max-w-3xl mx-auto flex items-center justify-between">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
            <svg class="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
            </svg>
          </div>
          <div>
            <h1 class="text-lg font-semibold text-apple-gray-500">AI 助手</h1>
            <p class="text-sm text-apple-gray-300">基于 AG-UI 协议</p>
          </div>
        </div>
        <button
          @click="agent.clearMessages()"
          class="px-4 py-2 text-sm font-medium text-apple-gray-400 hover:text-apple-gray-500 hover:bg-apple-gray-50 rounded-lg transition-colors"
        >
          新对话
        </button>
      </div>
    </header>

    <!-- Messages Area -->
    <main
      ref="messagesContainer"
      class="flex-1 overflow-y-auto px-4 py-6"
    >
      <div class="max-w-3xl mx-auto space-y-4">
        <!-- Welcome message when empty -->
        <div
          v-if="messages.length === 0"
          class="text-center py-16"
        >
          <div class="w-20 h-20 mx-auto mb-6 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
            <svg class="w-10 h-10 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z" />
            </svg>
          </div>
          <h2 class="text-2xl font-semibold text-apple-gray-500 mb-2">你好！我是 AI 助手</h2>
          <p class="text-apple-gray-300 max-w-md mx-auto">
            我可以帮你查询天气信息，回答各种问题。试着问我"北京今天天气怎么样？"
          </p>
        </div>

        <!-- Message list -->
        <template v-for="message in messages" :key="message.id">
          <div
            class="flex animate-fade-in"
            :class="message.role === 'user' ? 'justify-end' : 'justify-start'"
          >
            <!-- Avatar for assistant -->
            <div
              v-if="message.role === 'assistant'"
              class="flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center mr-3"
            >
              <svg class="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
              </svg>
            </div>

            <!-- Message bubble -->
            <div
              class="message-bubble"
              :class="message.role === 'user' ? 'user' : 'assistant'"
            >
              <!-- Text content -->
              <div
                v-if="message.content"
                class="markdown-content"
                v-html="renderMarkdown(message.content)"
              />
              
              <!-- Streaming indicator -->
              <div
                v-if="message.isStreaming && !message.content"
                class="flex items-center gap-1 py-1"
              >
                <span class="typing-dot"></span>
                <span class="typing-dot"></span>
                <span class="typing-dot"></span>
              </div>

                <!-- Tool calls -->
              <div
                v-if="message.toolCalls && message.toolCalls.length > 0"
                class="mt-3 space-y-3"
              >
                <div
                  v-for="toolCall in message.toolCalls"
                  :key="toolCall.id"
                  class="rounded-2xl p-4 text-sm border shadow-sm"
                  :class="[
                    toolCall.status === 'awaiting_confirmation' 
                      ? 'bg-gradient-to-br from-purple-50 to-pink-50 border-purple-200' 
                      : toolCall.status === 'cancelled'
                      ? 'bg-gray-50 border-gray-200 opacity-75'
                      : 'bg-gradient-to-br from-slate-50 to-slate-100 border-slate-200/60'
                  ]"
                >
                  <!-- Tool header -->
                  <div class="flex items-center justify-between mb-3">
                    <div class="flex items-center gap-2">
                      <span class="text-base">{{ getToolDisplayName(toolCall.name).split(' ')[0] }}</span>
                      <span class="font-medium text-apple-gray-500">{{ getToolDisplayName(toolCall.name).split(' ').slice(1).join(' ') || toolCall.name }}</span>
                      <span 
                        v-if="isHitlTool(toolCall.name)" 
                        class="px-1.5 py-0.5 text-xs bg-purple-100 text-purple-700 rounded-md"
                      >
                        需确认
                      </span>
                    </div>
                    <span
                      class="px-2.5 py-1 text-xs font-medium rounded-full flex items-center gap-1"
                      :class="getToolStatusClass(toolCall.status)"
                    >
                      <span 
                        v-if="toolCall.status === 'executing'" 
                        class="w-2 h-2 bg-blue-500 rounded-full animate-pulse"
                      ></span>
                      <span 
                        v-else-if="toolCall.status === 'completed'" 
                        class="w-2 h-2 bg-green-500 rounded-full"
                      ></span>
                      <span 
                        v-else-if="toolCall.status === 'awaiting_confirmation'" 
                        class="w-2 h-2 bg-purple-500 rounded-full animate-pulse"
                      ></span>
                      {{ getToolStatusText(toolCall.status) }}
                    </span>
                  </div>
                  
                  <!-- Tool arguments -->
                  <div v-if="toolCall.arguments" class="mb-3">
                    <div class="text-xs text-apple-gray-300 mb-1.5 font-medium">📝 调用参数</div>
                    <pre class="bg-slate-800 text-slate-100 p-3 rounded-xl text-xs overflow-x-auto font-mono leading-relaxed">{{ formatToolArgs(toolCall.arguments) }}</pre>
                  </div>

                  <!-- HITL Confirmation Preview -->
                  <div 
                    v-if="toolCall.status === 'awaiting_confirmation' && toolCall.confirmationPreview"
                    class="mb-4"
                  >
                    <div class="text-xs text-purple-600 mb-2 font-medium">🔔 确认信息</div>
                    <div 
                      class="bg-white/80 border rounded-xl p-3 space-y-1.5"
                      :class="getImportanceClass(toolCall.confirmationPreview.importance)"
                    >
                      <div 
                        v-for="(line, idx) in formatConfirmationPreview(toolCall.confirmationPreview)" 
                        :key="idx"
                        class="text-sm"
                        :class="line.startsWith('⚠️') ? 'text-red-600 font-medium' : ''"
                      >
                        {{ line }}
                      </div>
                    </div>
                    
                    <!-- Confirmation Buttons -->
                    <div class="flex items-center gap-3 mt-4">
                      <button
                        @click="handleConfirm(toolCall.id)"
                        class="flex-1 px-4 py-2.5 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-medium rounded-xl hover:from-green-600 hover:to-emerald-700 transition-all shadow-sm flex items-center justify-center gap-2"
                      >
                        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
                        </svg>
                        确认执行
                      </button>
                      <button
                        @click="handleReject(toolCall.id)"
                        class="flex-1 px-4 py-2.5 bg-gradient-to-r from-red-500 to-rose-600 text-white font-medium rounded-xl hover:from-red-600 hover:to-rose-700 transition-all shadow-sm flex items-center justify-center gap-2"
                      >
                        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                        取消操作
                      </button>
                    </div>
                  </div>
                  
                  <!-- Tool result -->
                  <div v-if="toolCall.result">
                    <div class="text-xs text-apple-gray-300 mb-1.5 font-medium">✅ 执行结果</div>
                    <div 
                      v-if="formatWeatherResult(toolCall.result).isWeather"
                      class="bg-gradient-to-br from-blue-50 to-cyan-50 border border-blue-100 p-3 rounded-xl text-sm leading-relaxed whitespace-pre-line text-slate-700"
                    >
                      {{ formatWeatherResult(toolCall.result).formatted }}
                    </div>
                    <pre 
                      v-else
                      class="bg-emerald-900 text-emerald-100 p-3 rounded-xl text-xs overflow-x-auto font-mono leading-relaxed"
                    >{{ formatToolResult(toolCall.result) }}</pre>
                  </div>
                  
                  <!-- Loading indicator for executing -->
                  <div 
                    v-if="toolCall.status === 'executing' && !toolCall.result" 
                    class="flex items-center gap-2 text-blue-600 text-xs mt-2"
                  >
                    <svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                      <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    <span>正在执行工具...</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Avatar for user -->
            <div
              v-if="message.role === 'user'"
              class="flex-shrink-0 w-8 h-8 rounded-full bg-apple-gray-200 flex items-center justify-center ml-3"
            >
              <svg class="w-4 h-4 text-apple-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            </div>
          </div>
        </template>

        <!-- Loading indicator -->
        <div
          v-if="isLoading && messages.length > 0 && messages[messages.length - 1]?.role === 'user'"
          class="flex justify-start animate-fade-in"
        >
          <div class="flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center mr-3">
            <svg class="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
            </svg>
          </div>
          <div class="message-bubble assistant">
            <div class="flex items-center gap-1 py-1">
              <span class="typing-dot"></span>
              <span class="typing-dot"></span>
              <span class="typing-dot"></span>
            </div>
          </div>
        </div>

        <!-- Error message -->
        <div
          v-if="error"
          class="flex justify-center animate-fade-in"
        >
          <div class="bg-red-50 text-red-600 px-4 py-3 rounded-xl text-sm flex items-center gap-2">
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            {{ error }}
          </div>
        </div>
      </div>
    </main>

    <!-- Input Area -->
    <footer class="flex-shrink-0 px-4 py-4 bg-white/80 backdrop-blur-xl border-t border-apple-gray-100">
      <div class="max-w-3xl mx-auto">
        <form @submit.prevent="handleSubmit" class="relative">
          <textarea
            v-model="inputMessage"
            @keydown="handleKeydown"
            :placeholder="isAwaitingConfirmation ? '请先处理上方的确认请求...' : '输入消息...'"
            rows="1"
            class="w-full px-5 py-4 pr-14 bg-apple-gray-50 border border-apple-gray-100 rounded-2xl resize-none focus:outline-none focus:ring-2 focus:ring-apple-blue focus:ring-opacity-50 focus:border-transparent transition-all text-apple-gray-500 placeholder-apple-gray-300 disabled:opacity-60 disabled:cursor-not-allowed"
            :disabled="isLoading || isAwaitingConfirmation"
          />
          <button
            type="submit"
            :disabled="!inputMessage.trim() || isLoading || isAwaitingConfirmation"
            class="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center rounded-xl bg-apple-blue text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-blue-600 transition-colors"
          >
            <svg
              v-if="!isLoading && !isAwaitingConfirmation"
              class="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
            </svg>
            <svg
              v-else
              class="w-5 h-5 animate-spin"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" />
              <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
            </svg>
          </button>
        </form>
        <p class="text-center text-xs text-apple-gray-300 mt-3">
          AI 可能会出错，请核实重要信息
        </p>
      </div>
    </footer>
  </div>
</template>
