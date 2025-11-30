# AG-UI Vue Chat

基于 AG-UI 协议的 Vue 3 + LangGraph 全栈聊天应用。

## 项目结构

```
ag-ui-vue/
├── backend/                    # Python 后端
│   ├── main.py                 # FastAPI 入口，SSE 端点
│   ├── agent.py                # LangGraph Agent 定义
│   ├── tools.py                # 工具定义（天气查询）
│   ├── requirements.txt        # Python 依赖
│   └── .env.example            # 环境变量模板
│
├── frontend/                   # Vue 3 前端
│   ├── src/
│   │   ├── components/
│   │   │   └── Chat.vue        # 聊天组件
│   │   ├── composables/
│   │   │   └── useAgent.ts     # AG-UI Agent Hook
│   │   ├── types/
│   │   │   └── ag-ui.ts        # 类型定义
│   │   ├── App.vue
│   │   ├── main.ts
│   │   └── style.css
│   ├── package.json
│   └── ...
│
└── README.md
```

## 技术栈

### 后端
- **FastAPI** - 高性能 Python Web 框架
- **LangGraph** - Agent 工作流编排
- **LangChain OpenAI** - GPT-4o 集成
- **SSE (Server-Sent Events)** - 实时事件流传输

### 前端
- **Vue 3** + Composition API + TypeScript
- **TailwindCSS** - Apple 风格 UI
- **RxJS** - 事件流处理

## 快速开始

### 1. 后端设置

```bash
cd backend

# 创建虚拟环境
python -m venv venv

# 激活虚拟环境
# Windows:
venv\Scripts\activate
# macOS/Linux:
source venv/bin/activate

# 安装依赖
pip install -r requirements.txt

# 配置环境变量
cp .env.example .env
# 编辑 .env 文件，填入你的 OpenAI API Key

# 启动服务
python main.py
```

后端服务将在 http://localhost:8000 运行。

### 2. 前端设置

```bash
cd frontend

# 安装依赖
npm install

# 启动开发服务器
npm run dev
```

前端服务将在 http://localhost:5173 运行。

## AG-UI 协议

本项目实现了 [AG-UI 协议](https://docs.ag-ui.com/)，支持以下事件类型：

### 生命周期事件
- `RUN_STARTED` - 运行开始
- `RUN_FINISHED` - 运行完成
- `RUN_ERROR` - 运行错误

### 文本消息事件
- `TEXT_MESSAGE_START` - 消息开始
- `TEXT_MESSAGE_CONTENT` - 消息内容（流式）
- `TEXT_MESSAGE_END` - 消息结束

### 工具调用事件
- `TOOL_CALL_START` - 工具调用开始
- `TOOL_CALL_ARGS` - 工具参数（流式）
- `TOOL_CALL_END` - 工具调用结束
- `TOOL_CALL_RESULT` - 工具执行结果

## 功能特性

- ✅ 实时流式响应
- ✅ 工具调用支持（天气查询）
- ✅ Apple 风格 UI 设计
- ✅ Markdown 渲染
- ✅ 响应式布局
- ✅ 加载状态指示
- ✅ 错误处理

## 示例对话

1. "北京今天天气怎么样？"
2. "上海和深圳的天气对比"
3. "帮我查一下纽约的天气，用华氏度"

## API 端点

### POST /api/agent

运行 Agent 并流式返回事件。

**请求体：**
```json
{
  "threadId": "string",
  "runId": "string",
  "messages": [
    {
      "id": "string",
      "role": "user",
      "content": "string"
    }
  ]
}
```

**响应：** Server-Sent Events 流

### GET /health

健康检查端点。

## 开发说明

### 添加新工具

1. 在 `backend/tools.py` 中定义工具函数和 OpenAI 函数定义
2. 在 `backend/agent.py` 的 `tool_node` 中注册工具处理

### 自定义 UI

编辑 `frontend/src/components/Chat.vue` 和 `frontend/src/style.css`。

## License

MIT
