const searchResultSchema = {
  type: "object",
  properties: {
    title: { type: "string", description: "结果标题" },
    url: { type: "string", format: "uri", description: "结果链接" },
    snippet: { type: "string", description: "摘要" },
    engines: { type: "array", items: { type: "string" }, description: "命中的引擎" },
    score: { type: "number", description: "RRF 融合得分" },
    publishedAt: { type: "string", description: "发布时间（若可得）" },
  },
  required: ["title", "url", "snippet", "engines", "score"],
};

const engineStatusSchema = {
  type: "object",
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    status: { type: "string", enum: ["ok", "empty", "timeout", "blocked", "error"] },
    count: { type: "integer" },
    tookMs: { type: "integer" },
    filtered: { type: "integer", description: "因与查询无词面交集被过滤的结果数" },
    error: { type: "string" },
  },
  required: ["id", "name", "status", "count", "tookMs"],
};

const searchResponseSchema = {
  type: "object",
  properties: {
    query: { type: "string" },
    results: { type: "array", items: searchResultSchema },
    engines: { type: "array", items: engineStatusSchema },
    meta: {
      type: "object",
      properties: {
        requestId: { type: "string" },
        tookMs: { type: "integer" },
        total: { type: "integer" },
        page: { type: "integer" },
        limit: { type: "integer" },
        cached: { type: "boolean" },
        degraded: { type: "boolean" },
        failedEngines: { type: "array", items: { type: "string" } },
        enginesRequested: { type: "array", items: { type: "string" } },
        timestamp: { type: "integer" },
        version: { type: "string" },
      },
      required: ["requestId", "tookMs", "total", "page", "limit", "cached", "degraded"],
    },
  },
  required: ["query", "results", "engines", "meta"],
};

const errorSchema = {
  type: "object",
  properties: {
    error: {
      type: "object",
      properties: {
        code: { type: "string" },
        message: { type: "string" },
      },
      required: ["code", "message"],
    },
    meta: {
      type: "object",
      properties: {
        timestamp: { type: "integer" },
        requestId: { type: "string" },
      },
    },
  },
  required: ["error"],
};

const commonParameters = [
  {
    name: "q",
    in: "query",
    required: true,
    description: "查询词（最多 400 字符）",
    schema: { type: "string", maxLength: 400 },
  },
  {
    name: "limit",
    in: "query",
    description: "返回条数，1-30，默认 10",
    schema: { type: "integer", minimum: 1, maximum: 30, default: 10 },
  },
  {
    name: "page",
    in: "query",
    description: "页码，1-10，默认 1（按引擎分页）",
    schema: { type: "integer", minimum: 1, maximum: 10, default: 1 },
  },
  {
    name: "engines",
    in: "query",
    description: "引擎列表，逗号分隔；all 表示全部可用引擎",
    schema: { type: "string", example: "duckduckgo,bing,wikipedia" },
  },
  {
    name: "lang",
    in: "query",
    description: "语言 / 地区，BCP-47，如 zh-CN、en-US",
    schema: { type: "string", default: "zh-CN" },
  },
  {
    name: "safesearch",
    in: "query",
    description: "安全搜索：0 关闭 / 1 中等 / 2 严格",
    schema: { type: "integer", enum: [0, 1, 2], default: 1 },
  },
  {
    name: "time_range",
    in: "query",
    description: "时间范围",
    schema: { type: "string", enum: ["day", "week", "month", "year"] },
  },
  {
    name: "format",
    in: "query",
    description: "响应格式：json（默认）/ markdown / text / dsh（DSH provider 归一化格式，含 Top N 正文 summary）",
    schema: { type: "string", enum: ["json", "markdown", "text", "dsh"], default: "json" },
  },
  {
    name: "no_cache",
    in: "query",
    description: "跳过结果缓存",
    schema: { type: "boolean", default: false },
  },
];

const postBodySchema = {
  type: "object",
  required: ["q"],
  properties: {
    q: { type: "string", maxLength: 400 },
    limit: { type: "integer", minimum: 1, maximum: 30, default: 10 },
    page: { type: "integer", minimum: 1, maximum: 10, default: 1 },
    engines: { type: "array", items: { type: "string" } },
    lang: { type: "string" },
    safesearch: { type: "integer", enum: [0, 1, 2] },
    time_range: { type: "string", enum: ["day", "week", "month", "year"] },
    format: { type: "string", enum: ["json", "markdown", "text", "dsh"] },
    no_cache: { type: "boolean" },
  },
};

export function buildOpenApiSpec(origin: string): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: "AI Search API",
      version: "1.0.0",
      description:
        "面向 Agent 的聚合搜索接口：并行查询多个搜索引擎，RRF 融合去重后返回统一结果。使用 API Key 鉴权（X-API-Key 或 Bearer）。",
    },
    servers: [{ url: origin || "/", description: "当前部署" }],
    security: [{ ApiKeyAuth: [] }, { BearerAuth: [] }],
    tags: [
      { name: "search", description: "搜索接口" },
      { name: "meta", description: "元信息" },
    ],
    paths: {
      "/api/v1/search": {
        get: {
          tags: ["search"],
          operationId: "webSearch",
          summary: "聚合搜索",
          description:
            "并行调用多个搜索引擎，去重并按 RRF 融合排序。支持 JSON / Markdown / 纯文本三种输出。",
          parameters: commonParameters,
          responses: {
            "200": {
              description: "搜索结果",
              content: {
                "application/json": { schema: searchResponseSchema },
                "text/markdown": { schema: { type: "string" } },
                "text/plain": { schema: { type: "string" } },
              },
            },
            "400": { description: "参数错误", content: { "application/json": { schema: errorSchema } } },
            "401": { description: "缺少或无效 API Key", content: { "application/json": { schema: errorSchema } } },
            "429": { description: "超出限流", content: { "application/json": { schema: errorSchema } } },
            "500": { description: "服务异常", content: { "application/json": { schema: errorSchema } } },
          },
        },
        post: {
          tags: ["search"],
          operationId: "webSearchPost",
          summary: "聚合搜索（JSON 请求体）",
          description: "适合查询词较长或需要结构化传参的场景。",
          requestBody: {
            required: true,
            content: { "application/json": { schema: postBodySchema } },
          },
          responses: {
            "200": {
              description: "搜索结果",
              content: { "application/json": { schema: searchResponseSchema } },
            },
            "400": { description: "参数错误", content: { "application/json": { schema: errorSchema } } },
            "401": { description: "未授权", content: { "application/json": { schema: errorSchema } } },
            "429": { description: "超出限流", content: { "application/json": { schema: errorSchema } } },
          },
        },
      },
      "/api/v1/engines": {
        get: {
          tags: ["meta"],
          operationId: "listEngines",
          summary: "列出可用引擎",
          responses: {
            "200": {
              description: "引擎列表",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      engines: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            id: { type: "string" },
                            name: { type: "string" },
                            description: { type: "string" },
                            available: { type: "boolean" },
                            enabled: { type: "boolean" },
                            mode: { type: "string" },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            "401": { description: "未授权", content: { "application/json": { schema: errorSchema } } },
          },
        },
      },
      "/api/v1/health": {
        get: {
          tags: ["meta"],
          operationId: "health",
          summary: "健康检查",
          security: [],
          responses: {
            "200": {
              description: "服务状态",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      status: { type: "string", example: "ok" },
                      version: { type: "string" },
                      engines: { type: "integer" },
                      timestamp: { type: "integer" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: "apiKey", in: "header", name: "X-API-Key" },
        BearerAuth: { type: "http", scheme: "bearer", bearerFormat: "sk_live_xxx" },
      },
      schemas: {
        SearchResult: searchResultSchema,
        EngineStatus: engineStatusSchema,
        SearchResponse: searchResponseSchema,
        Error: errorSchema,
      },
    },
  };
}
