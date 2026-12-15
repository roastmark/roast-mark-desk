# 抖音 / 视频号授权连接器协议 v1

连接器运行在用户控制的本机服务中，封装平台实际提供且已授权的发布、查询与指标能力。工作台不会提供或伪造平台账号权限。两个平台可使用不同服务。

## HTTP 约定

设置 `DOUYIN_CONNECTOR_URL` 或 `CHANNELS_CONNECTOR_URL`，可包含路径前缀。配置令牌后，每次请求带 `Authorization: Bearer ...`。所有接口返回 JSON，错误使用非 2xx 状态码。连接器内部应核验令牌，不记录令牌或账号私密数据。

### GET /capabilities

```json
{
  "protocolVersion": 1,
  "platform": "douyin",
  "publish": true,
  "metrics": true,
  "idempotency": true
}
```

视频号的 `platform` 为 `channels`。没有权限的能力必须为 `false`。工作台要求幂等支持，否则不通过握手。

### POST /publish

```json
{
  "idempotencyKey":"运行ID:平台",
  "title":"一杯咖啡的日常",
  "description":"发布文案与标签",
  "video":{
    "url":"http://127.0.0.1:8787/files/成片ID/video",
    "sha256":"64位十六进制摘要"
  },
  "cover":{"url":"http://127.0.0.1:8787/files/成片ID/cover"},
  "aiGenerated":false
}
```

连接器下载媒体、核验摘要、上传到授权平台，再创建作品。平台要求的 AI 内容标识必须根据 `aiGenerated` 处理。**先持久记录幂等键，再提交发布；同键重复请求返回同一个作品，不能再次上传发布。**

成功：

```json
{"status":"published","platformVideoId":"平台实际ID","url":"https://平台实际作品链接"}
```

平台仍在处理：`{"status":"processing","operationId":"平台任务ID"}`。

结果不明：`{"status":"unknown"}`。工作台转待核验，不用成功提示掩盖未知状态。

### POST /status

请求：`{"idempotencyKey":"运行ID:平台"}`。

返回 `published` / `processing` / `unknown` 与上述相同字段。只有确认没有提交、也没有在途任务时，才可返回 `{"status":"not_found"}`。恢复发布会先调用此接口，避免超时后重复发片。

### POST /metrics

请求：`{"platformVideoId":"平台实际ID"}`。

```json
{
  "views": 1800,
  "likes": 67,
  "comments": 8,
  "shares": 4,
  "saves": null,
  "completionRate": 0.42,
  "averageWatchSeconds": 12.1,
  "followers": null
}
```

这里的数值仅为协议示例。实际返回必须来自平台后台。缺失项为 `null` 或省略，不使用零代替。`completionRate` 单位为 0–1，平均观看单位为秒。至少返回实际 `views`。

## 真实平台接入要求

- 根据账号可用的开放平台接口或获授权的服务实现，不假设所有个人账号都支持视频发布和指标查询。
- 在连接器中处理 OAuth、令牌刷新、平台错误码、限流、上传分片、发布审核与数据延迟。
- `published` 应有真实作品 ID；如平台只返回受理编号，返回 `processing`。
- 能力变化、授权过期必须返回错误，不继续声称已连接且可发布。
- 工作台文件 URL 默认仅本机可访问；远程连接器应另行实现带授权和有效期的文件上传，不能直接使用本机地址。

仓库测试中的临时连接器仅用于验证防重复发布逻辑，不是生产连接器，不用于真实平台验收。
