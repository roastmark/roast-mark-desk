# 咔嚓工坊

运行在 Mac 上的咖啡自媒体视频创作工作台。统一管理赛道资料、对标分析、选题、脚本、素材、自动剪辑、双平台排期与数据复盘。

> 当前交付为本地可运行版本。真实素材到 MP4 的链路已实现；抖音和视频号的真实发布、指标采集需要有账号授权的连接器。AI 文本、视觉、语音转写与图片生成需要你配置自己的 API 密钥。未连接的功能会报出原因，不生成假发布回执或假指标。

## 快速启动

需要 Node.js **22.19 或更高版本**（此机已用 Node 26 验证）。FFmpeg、ffprobe 通过 npm 的 Apple Silicon / Intel 对应包安装，无需 Docker、Redis 或其他数据库服务。

```sh
cd /Users/yextdlxt/Downloads/roast-mark-desk
npm install
cp .env.example .env
npm run build
npm start
```

打开 <http://127.0.0.1:8787>。也可以双击 `scripts/start.command`，它会检查依赖、构建前端并使用 `caffeinate -i` 在运行期间阻止空闲睡眠。首次打开浏览器若服务还未就绪，刷新即可。关闭终端或按 Control-C 停止。

开发模式：`npm run dev`。前后端共用端口 8787，前端修改可热更新。后端修改需要重启。使用 `PORT=8788 npm start` 可更换端口；工作台只绑定本机地址。

链接解析需要 Python 3，按需安装：

```sh
npm run setup:links
```

解析器安装在项目 `.venv` 中。此机 Python 3.9 可用的已验证版本为 yt-dlp 2025.10.14；平台页面和访问策略会变化，解析失败时请上传合法取得的视频文件。不会绕过登录或访问控制。

## 第一次使用

1. 进入「赛道与资料」，核对咖啡赛道、目标受众、品牌与关键词，添加可信的公开网页或手动资料，点击更新。内置三条资料是编辑起点，不是实时行业趋势。
2. 进入「素材与剪辑」，填写本地素材文件夹和使用权来源。递归扫描最多 300 个文件，支持 MP4、MOV、M4V、JPG、PNG、WebP。扫描跳过隐藏文件及名字含「外部参考」「对标素材」「参考视频」的目录，不把对标素材当成创作用素材。
3. 可选：进入「对标分析」导入链接或上传视频。直接媒体链接和解析器支持的分享页可自动获取；失败时页面会提示。对标媒体保存在独立目录，不进入成片素材库。
4. 进入「工作台设置」，连接 AI、Pexels 和平台授权服务。留空 AI 密钥时使用标记清楚的本地选题 / 脚本模板；模板用完会等待补充，不无限重复生产。
5. 点击「开始新创作」。工作台自动完成资料快照、对标读取、选题、脚本、素材匹配、渲染、质检和双平台排期。到「创作流水线」打开任务，检查每个节点与产物。
6. 在「发布日历」设置每日固定时段，再启用自动运行。**默认时段 12:00、18:00，北京时间；默认关闭自动运行。** 开启「自动补充下一轮内容」后，会在下一时段前 3 小时内按需启动新一轮，已有任务不会反复创建。
7. 平台成功发布后，取得真实作品 ID；首次自动采集安排在发布后 1 小时，自动运行开启时之后每 6 小时更新一次。也可立即同步。平台未接通时，可手动发布并关联实际作品 ID，再手动录入实际后台指标。
8. 点击生成复盘，或等待自动采集后的复盘任务。策略版本进入下一轮选题与脚本。少于 3 条不同作品时保留观察建议，不启用数据驱动规则。

## 当前能力与边界

| 能力 | 已实现的本地行为 | 外部条件 / 限制 |
| --- | --- | --- |
| 赛道资料 | 公开网页获取、手动资料、来源与采集时间、更新去重 | 不等于覆盖全网；登录页需手动提供资料 |
| 对标分析 | 实际镜头检测、节奏时间轴；AI 抽帧语义分析、语音转写 | 分享页解析取决于平台和解析器；AI 需要支持对应接口的模型 |
| 选题脚本 | 本地模板 / AI 模式、结构校验、脚本新版本、来源关联 | 本地模板能力有限，不宣称等同 AI 分析 |
| 素材匹配 | 关键词与标签检索、重复使用惩罚、时长适配 | 无 AI 时按标签匹配；连接 AI 后先做抽帧视觉索引再选镜头，每轮最多索引30个候选素材，缺少合适画面会等待补充 |
| 授权图库 | Pexels 检索、下载、作者和来源记录 | 需要 Pexels Key；使用范围以图库许可为准 |
| AI 素材 | 图片生成并标记来源，转为视频插入镜头 | 当前不包含直接 AI 动态视频生成；使用图片模型的实际计费 |
| 自动剪辑 | FFmpeg 真正裁切、画幅转换、拼接、字幕、淡入淡出、原声处理、可选系统配音 | 质检为技术检查，不能代替创意审阅；按脚本使用切换或短淡入淡出 |
| Remotion | 应用内分镜 Player、可编辑源码、独立 MP4 渲染任务 | 首次渲染可能下载浏览器；旧 macOS 存在运行兼容性差异 |
| HyperFrames | 自包含 HTML 工程、逐镜头时间线、CLI 检查及独立渲染任务 | 需要已安装技能启动器；运行检查 / 渲染可能需要浏览器和网络；中文字体当前使用 Mac 本地苹方 |
| 剪映 | 可导入的成片、SRT、剪辑决策清单和源文件路径 | **不是剪映原生草稿，也不是剪映 GUI 自动控制**；此机未检测到剪映应用 |
| 双平台发布 | 独立排期、能力握手、上传发布请求、回执保存、幂等键、未知结果核验 | **尚未提供或验证用户账号授权**；通过 `docs/connectors.md` 接入实际服务 |
| 数据与闭环 | 最新真实指标图表、复盘建议与依据、策略版本、后续脚本引用 | 不存在虚构播放量；缺失值与零值分开；观察不当作因果结论 |

## 架构与数据流

```mermaid
flowchart LR
  A[赛道配置与来源] --> B[资料快照]
  C[对标链接或文件] --> D[镜头与文案分析]
  B --> E[选题包]
  D --> E
  E --> F[结构化脚本]
  G[本地 / 授权 / AI 素材库] --> H[素材匹配]
  F --> H
  H --> I[渲染与质检]
  I --> J[双平台定时队列]
  J --> K[授权发布连接器]
  K --> L[真实作品ID与指标]
  L --> M[复盘与版本化策略]
  M --> E
  M --> F
```

- **前端**：React + TypeScript + Vite，深色界面、实时轮询状态、Remotion Player、Recharts。
- **后端**：Node.js + Express，Zod 校验，统一 JSON API。
- **存储**：Node 内置 SQLite（WAL），关系用统一实体 ID 关联；大文件单独保存在磁盘。
- **编排**：SQLite 持久任务队列，事务内记录节点结果与下一个任务，1 秒调度。单个 worker 串行处理媒体任务，控制本机资源；长渲染可能使后续发布推迟，属于当前本地版限制。
- **文件服务**：按已登记实体 ID 提供媒体与 Range 请求，不接受 URL 直接指定任意本地路径。
- **连接器**：按平台能力握手，实际发布与指标接口走独立适配层；失败平台不使其他模块崩溃。

每轮运行保存 `run_id`、配置快照、资料 ID、对标分析 ID、选题 ID、脚本 ID、匹配 ID、成片 ID、平台发布 ID、指标 ID 与策略版本。修改脚本会创建新版本，已发布作品的引用不会改写。

正常主链路：

```text
collect → references → topics → script → assets → render → schedule
                                                      ↓
                    publish:平台任务ID → metrics:平台任务ID → review
                                                               ↓
                                                   下轮策略输入
```

对标与数据源逐条处理；失败项保留原因，不作为分析成功的输入。没有可用成片素材时，依素材策略等待、检索授权图库或生成 AI 图片。

## API

统一前缀 `/api/v1`。读取使用 GET，除标注外的操作使用 POST。长任务返回 HTTP 202 与任务对象；通过 `/runs/{id}` 查看节点状态。错误格式为 `{ "error": "可理解的原因", "code": "错误码" }`。

| 接口 | 用途 |
| --- | --- |
| `GET /health`、`GET /dashboard` | 工具能力、连接状态与页面数据 |
| `GET /settings`、`PUT /settings` | 配置；只返回密钥是否存在，不返回明文 |
| `GET /niches`、`POST /niches` | 赛道配置 |
| `POST /sources`、`DELETE /sources/{id}`、`POST /collections` | 资料来源与采集 |
| `GET /references`、`POST /references/analyze` | 对标链接分析 |
| `POST /references/upload`、`POST /references/{id}/retry` | multipart 上传与重新分析 |
| `POST /topics/generate`、`POST /scripts/generate` | 选题与脚本，后者传入 `topicId` |
| `POST /scripts/{id}/versions` | 保存完整脚本 JSON 为新版本 |
| `POST /assets/scan`、`POST /assets/upload`、`PATCH /assets/{id}` | 文件夹索引 / 单文件上传 / 修改标签 |
| `GET /assets/stock?q=coffee`、`POST /assets/stock` | 检索 / 导入授权素材 |
| `POST /assets/generate` | 传入 `prompt` 生成图片素材 |
| `POST /renders` | 传入 `scriptId` 开始匹配、渲染与排期 |
| `POST /renders/{id}/remotion`、`POST /renders/{id}/hyperframes`、`POST /renders/{id}/capcut` | 追加对应引擎渲染 / 在已安装剪映中打开 |
| `GET /renders/{id}/export` | 下载 ZIP：成片、字幕、EDL、Remotion 参数、HyperFrames 工程 |
| `POST /schedules` | 每日时段、时区、自动发布 / 生产开关 |
| `PATCH /publications/{id}` | 调整未提交的排期或取消 |
| `POST /publications/{id}/publish` | 显式提交立即发布任务 |
| `POST /publications/{id}/confirm` | 用户关联真实已发布作品 |
| `POST /metrics/sync`、`POST /metrics/import` | 同步平台数据 / 手动录入真实指标 |
| `POST /reviews` | 基于最新指标生成建议与策略 |
| `POST /connections/{platform}/check` | 检查平台连接器的真实能力 |
| `GET /runs`、`POST /runs`、`GET /runs/{id}` | 运行列表、启动整链路、查看节点 |
| `POST /runs/{id}/retry`、`POST /runs/{id}/cancel` | 恢复指定失败节点 / 取消未执行任务 |

启动一轮：

```sh
curl -X POST http://127.0.0.1:8787/api/v1/runs \
  -H 'Content-Type: application/json' -d '{}'
```

导入素材文件夹：

```json
{"path":"/你的咖啡素材文件夹","rights":"本人原创拍摄"}
```

后台指标单位：`views/likes/comments/shares/saves/followers` 为非负数；`completionRate` 为 **0–1** 的比例；`averageWatchSeconds` 为秒。UI 完播率输入使用 0–100%，提交时转换。缺失指标为 `null`。

## 配置与密钥

复制 `.env.example` 后设置，或直接在设置页录入。AI 的文本与图片请求地址由同一 `AI_BASE_URL` 提供；服务必须支持对应的 OpenAI 兼容接口。

- `AI_API_KEY`、`AI_BASE_URL`、`AI_MODEL`、`AI_IMAGE_MODEL`、`AI_TRANSCRIBE_MODEL`
- `PEXELS_API_KEY`
- `DOUYIN_CONNECTOR_URL`、`DOUYIN_CONNECTOR_TOKEN`
- `CHANNELS_CONNECTOR_URL`、`CHANNELS_CONNECTOR_TOKEN`
- `FFMPEG_PATH`、`FFPROBE_PATH`：可选自定义可执行文件。
- `HYPERFRAMES_LAUNCHER`、`HYPERFRAMES_VERSION`：技能启动器与固定版本；此机为 0.10.43。
- `DATA_DIR`、`PORT`：数据目录与服务端口。

设置页保存的密钥使用 AES-256-GCM 加密存入 SQLite，密钥文件为 `data/.key`，权限 0600。数据库权限 0600。它保护静态存储，不抵御已经控制本机账号的程序。日志会隐藏已知密钥。不要把 `.env`、`data/` 或备份包上传到 Git。

## 媒体工具

**FFmpeg** 完成自动化主链路。保留素材原声，按统一格式编码，字幕烧录为 ASS，并导出 SRT。默认不添加未授权背景音乐。可选 Mac `Tingting` 中文系统语音；语音时长不等于精确逐字对齐，配音模式需要预览检查，素材原声会被配音替代。

**Remotion Best Practices** 用于源码结构、逐帧字幕、组合与 Player。运行 `npm run studio` 打开独立预览；工作台脚本弹窗内也有分镜预览。成片弹窗可提交 Remotion 渲染，输出 `/files/{成片ID}/remotion`。首次可能下载 Chrome；macOS 15 以下某些能力可能受版本限制。

**HyperFrames** 导出一场景一文件、明确开始时间与时长、暂停的 GSAP 时间线、独立素材目录的工程。工作台可提交检查与渲染；也可下载工程后使用 HyperFrames desktop app 编辑。技能启动器示例：

```sh
node /Users/yextdlxt/.codex/skills/hyperframes/scripts/plugin-cli.mjs \
  --cli-version 0.10.43 check /你的工程/hyperframes --json
```

HyperFrames CLI 有自己的使用记录机制，可通过其 `telemetry disable` 关闭；工程与字体可移植性需单独验证。本机 CLI 调用不等于已成功渲染，具体看流水线任务结果。

**Video Editing** 采用「素材整理 → 剪辑清单 → 确定性裁切 → 程序化合成 → 可选生成素材 → 编辑器精修」的工作流。

**剪映**：下载工程包后导入 `video.mp4` 和 `captions.srt`；`edl.json` 记录每个镜头的源文件路径、时长、画面说明。未使用未公开草稿格式，不声称能直接打开原生草稿，也未安装或控制本机剪映。

## 异常与恢复

任务状态：`queued`、`running`、`retrying`、`waiting`、`failed`、`scheduled`、`published`、`completed`、`cancelled`。发布另有 `processing` 与 `unknown`。

- 网络 / 工具临时异常有限重试，最多三次，退避后继续。
- 缺素材、缺授权、无效链接、AI 结构不合格等明确问题进入 `waiting`；修复后点击对应节点恢复。
- 发布请求超时或结果不明进入待核验；恢复时先请求连接器 `/status`。不能确定上次提交结果时不盲目重新发布。
- 主进程重启后，普通执行中任务恢复入队；执行中的发布任务改为待核验。
- 每个平台的发布任务有独立状态与稳定幂等键，连接器必须实现幂等。
- 取消仅影响未执行节点，当前正在执行的媒体节点不会被界面强行中断。
- 本地路径变动导致素材丢失时，重新导入素材并恢复任务。已生成成片保留在 `data/renders`。

## 验证

```sh
npm run check
```

工作台运行时可另开终端执行 `npm run test:ui`。该检查遍历桌面和手机宽度的页面，截图与报告保存在 `data/screenshots`。需要本机可用的 Chrome / Chromium；此机已复用现有浏览器验证。

测试使用临时隔离数据库及合成视频，**不会发布到真实平台，也不会把测试指标写入工作台**。覆盖素材缺失后的恢复、真实 MP4 解码、双平台排期、发布未知结果核验、策略反馈、时区排期、配置校验和密钥保护。

本机开发验证还导入了四段用户素材库中的「原始片段」，生成一条真实 20 秒视频及排期。它使用本地编辑模板，未调用 AI API，未发布。外部平台与 AI 能力只有完成真实授权调用后才算验收通过。

## 目录与备份

```text
server/          API、数据库、任务引擎、媒体与连接器
src/             React UI、样式、Remotion 源码
tests/           隔离的后端与链路测试
docs/            连接器协议、开发与验收记录
scripts/         Mac 启动入口
data/            运行数据（不进入版本控制）
  workshop.sqlite / -wal / -shm
  .key           本地密钥文件
  media/         素材缩略图、下载或生成素材
  references/    对标分析专用文件
  renders/       成片、字幕、逐镜头片段
  exports/       编辑工程包
```

备份前停止工作台，完整复制 `data/` 和 `.env`，必须包含 `.key` 才能解密已保存的凭证。原始素材通常保留在导入路径，需要另行备份。恢复后保持原路径或重新导入。当前版本没有自动清理原素材或成片的任务。

## 尚需账号侧完成的接入

抖音和视频号连接器都需要用户账号的实际授权与平台开放能力。此版本提供明确可调用的适配接口，不附带平台权限，不用浏览器模拟点击冒充稳定的官方接口。请按 [连接器协议](docs/connectors.md) 部署与你账号权限相匹配的本机服务，再在设置中保存地址并检测。连接器必须与本机文件 URL 可互通；远程服务无法直接访问 `127.0.0.1`，需要另外实现授权文件传输。

在这些条件补齐前，本地创作、成片预览、工程导出、排期、手动关联与实际数据复盘均可使用；**不能把当前状态称为已经实现真实账号的无人值守发布闭环**。
