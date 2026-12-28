# M0 实施计划

状态：**已完成**（2026-11-15，浏览器端完整流程走通） · 基线：规划文档 v5（https://claude.ai/artifact/KH9QEJUdGCZQxYKCBtP5c3）

> 本文件保留 M0 的历史验收记录。当前进度、写权限架构和上线步骤以 [工作台收尾与部署](workbench-foundations.md) 为准；下面的成本是当时的估算记录。

## 完成标准

用户能输入一条真实的拍摄需求，确认地点和拍摄位置，生成一份由 AI 产出的结构化镜头计划，并能通过应用从数据库取回这份计划。

## 已确认的决定

| #   | 决定      | 内容                                                                                                                                                       |
| --- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 数据库    | 托管 Supabase 开发项目，不用本地 Docker                                                                                                                    |
| 2   | Task Spec | 版本化 JSONB（不可变）+ Zod 校验；常用查询字段放在 `tasks` 的关系列并建索引                                                                                |
| 3   | 表        | `profiles`、`tasks`、`task_spec_versions`、`locations`、`ai_calls`；`assets`、`licenses` 只建最小结构，不写流程                                            |
| 4   | 地点      | Google Maps Platform + Places API (New)；用户必须明确确认地点和拍摄位置；区分用户数据与 Google 内容（见下文）                                              |
| 5   | 认证      | Supabase Auth（邮箱魔法链接）+ buyer / creator / admin 角色；RLS 从第一天启用并有测试                                                                      |
| —   | 中英文    | 类型化词典 + `t()`，缺一个翻译即编译失败                                                                                                                   |
| —   | AI        | 2026-11-15 改为 OpenAI（`gpt-6.1-sol` 规划、`gpt-6-luna` 初筛），取代 v5 的“只用 Claude”；所有调用仍经过 `src/modules/ai/`，`AI_PROVIDER=anthropic` 可切回 |

## 实施中做出的技术取舍

- **Next.js 16.4 保留默认的 Cache Components。** 页面只做静态外壳，数据由客户端组件调用需要登录的 Route Handler 获取。这样不必在每个页面处理 Suspense 和会话读取的规则，同时保持框架默认配置。
- **迁移用纯 SQL，运行时用 supabase-js，不用 Drizzle。** RLS、触发器和列级权限用 SQL 写最直接；运行时经 supabase-js 带用户会话访问，RLS 天然生效。若用 Drizzle 直连数据库，会绕过 RLS，需要额外的事务内角色切换。迁移文件放在 `supabase/migrations/`，以后可以直接交给 Supabase CLI。数据库返回的 JSON 在模块边界用 Zod 再校验一次。
- **坐标暂存为经纬度两列，不启用 PostGIS。** M0 没有空间查询；PostGIS 留到 M4（创作者按距离找任务）再加一个生成列。这样 RLS 测试可以在内嵌的 PGlite 里离线运行。
- **结构化输出用 `messages.create` + `zodOutputFormat`，而不是 `messages.parse`。** SDK 1.8 的 `parse` 会在检查停止原因之前解析文本，输出被截断时既拿不到停止原因也拿不到 token 用量。现在先看 `stop_reason`，再用同一个 Zod Schema 解析，失败时仍能记录用量。
- **拍摄位置必须由用户在地图上点选。** 目标地点（Google 结果）和拍摄位置（用户数据）是两个不同的点，所以拍摄位置永远是用户创建的数据，可以长期保存。

## Google 内容的存储规则

依据 [Places API 政策](https://developers.google.com/maps/documentation/places/web-service/policies)（2026-11-15 核对）：

| 数据                                          | 来源   | 存储方式                                                                                                                                              |
| --------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `place_id`                                    | Google | 可长期保存                                                                                                                                            |
| 地点名称、地址、坐标、街景元数据              | Google | 只放在 `locations.google_cache`，带 `google_cached_until`（≤ 30 天）；到期由 `public.purge_expired_google_cache()` 清空，需要时用 `place_id` 重新获取 |
| 地点名称（`label`）、拍摄位置坐标、朝向、备注 | 用户   | 长期保存                                                                                                                                              |
| 镜头里的机位、朝向、距离                      | AI     | 存在 Task Spec 中，标记为“AI 建议，未经实地核实”                                                                                                      |

界面上，Google 结果只在 Google 地图旁显示；没有地图时（例如候选列表）显示 “Google Maps” 文字署名。

## 清单

**0. 前置（你来做）** — 见 `docs/setup.md`

- [x] GitHub 仓库：用户选择公开仓库 `SichengCao/photoHunter`（2026-12-28）
- [ ] Anthropic API key（在 Console 设置月度上限）
- [ ] Google Cloud 项目 + 计费：Places API (New)、Maps JavaScript API、Street View Static API；浏览器 key 与服务器 key 分开并加限制
- [ ] Supabase 开发项目；执行迁移
- [ ] Vercel 账号（部署可在 M0 末尾再做）

**1. 项目初始化**

- [x] git、Next.js 16 + TypeScript strict + npm、ESLint、Prettier
- [x] 环境变量 Zod 校验；`.env.example`；缺凭据时接口返回 `not_configured`，首页显示各集成的配置状态
- [x] Vitest；GitHub Actions（类型检查、lint、测试）
- [ ] Vercel 预览部署（等账号）
- [ ] Sentry（等 DSN，M0 末尾或 M1）

**2. 数据模型**

- [x] `supabase/migrations/0001_init.sql`：表、枚举、索引、触发器、RLS、列级权限
- [x] 共享 Zod Schema：`TaskSpec`、`Shot`、`MovementParams`、地点输入
- [x] RLS 测试（PGlite 离线）：跨用户隔离、角色限制、规格版本不可修改、角色不可自改

**3. 移植 V2 纯逻辑**

- [x] 焦段表、方位、几何计算（真实经纬度版本）、运镜取景计算
- [x] `FrameDiagram`（起止取景框 + 运镜箭头）、`MovePreview`（运镜动画）
- [x] V2 颜色、字体、明暗主题令牌

**4. AI 集成（2026-11-15 起默认 OpenAI）**

- [x] `src/modules/ai/`：封装 OpenAI Responses 与 Anthropic Messages 结构化调用；运行时以当前 transport 实现为准。
- [x] `screenRequest`（Haiku 5.5，合规初筛）、`interpretRequest`、`planShots`（Sonnet 5.5）
- [x] 处理拒答、截断、超时、结构不合格（重试一次）；每次调用写入 `ai_calls`（模型、提示词版本、token、估算费用、耗时、状态、request id）
- [x] 实时集成测试 `npm run test:live`（需要 key）
- [x] 评测脚本 `npm run eval:plan`（10 条样本，需要 key）
- [x] OpenAI transport（Responses API + `zodTextFormat`）；离线用真实 SDK 测试
- [x] 后续真实调用与评测已完成，见下方实测记录及 `eval/results/`；早期余额不足问题属于历史记录。

**5. 地点解析**

- [x] Places Text Search（服务端）、候选歧义判断、街景元数据（可选，失败不阻塞）
- [x] 地图上点选拍摄位置；无 Google key 时可手动输入坐标
- [x] 用真实 key 验证 Lucky Apartments 与 5 个 LA 地点

**6. 端到端页面**

- [x] `/new`：需求 → 解析 → 地点确认 → 生成计划
- [x] `/tasks`、`/tasks/[id]`：从数据库读取并展示计划
- [x] 中英文切换、加载与错误状态

**7. 收尾**

- [x] README、`docs/setup.md`
- [x] 真实凭据下的端到端验收（Lucky 楼宇推镜：登录 → 规格 → 地图选点 → 计划 → 从数据库取回）

## 不在 M0

支付、媒体上传、视频验收、创作者端、定价与授权页、Street View 图像叠加（M2）、Trigger.dev、R2。

## 未经验证的数字

规划文档里的 AI 成本（每单约 $0.15–$0.40）和工期都只是估算。M0 的 `ai_calls` 表和评测脚本用来测出实际数值，测完再更新规划。

## 实测结果（2026-11-15）

- OpenAI 10 条样例评测：43/43 项自动检查通过，平均每单约 $0.02，用时 30–40 秒（`eval/results/`）。
- 浏览器端完整流程（Lucky）：3 次 AI 调用全部成功，合计 $0.0252、46.6 秒。

## 端到端测试中发现、留给下一步的问题

1. **机位一致性检查没有在界面上展示。** 测试中拍摄位置离目标只有约 11 米，相机朝向 N，而目标在 187° 方向。AI 在注意事项里指出了这一点，但 V2 原型里那套确定性检查（是否在画面内、超广角能否拍下整栋楼）已经移植到 `storyboard/geo.ts`，却还没用在确认地点那一步。
2. **推镜的起止景别相同**（全景 → 全景）。示意图仍会画出推进效果，但提示词或 Schema 应要求推镜结束时景别更紧。
3. 买家目前无法回答待澄清问题，也无法编辑规格或单个镜头（属于 M1）。

## M0 收尾（2026-11-16）

- 拍摄位置离地点标记小于 5 米时显示醒目警告（不声称“在建筑内”），并列入发布前检查；买家可重新放置相机或确认位置。
- 方向标注为“起始方向 / 起始朝向”；AI 用量表的输入 token 含缓存部分，并显示推理 token。
- 验收条目按来源分为 buyer_explicit / buyer_confirmed / technical_required / ai_recommended，只有前三类是必需项；平台技术标准在任务页公开；整片验收由代码从规格生成。
- 未指定的画幅和色彩保持“未指定”；画幅未指定时列入发布前检查。
- 可靠性：每次调用有总时间预算（含重试），最多 2 次尝试；截断时降低推理强度重试一次；每次尝试记录失败类型、实际耗时、推理 token 和费用；合规初筛拒绝时不再等待需求理解。
- 摄影知识模块（cine-0.3）作为带版本号的运行时模块接入，并有引用同一内容的 Claude Code 技能；A/B 结果见 `eval/skill/BENCHMARK-v0.2-2026-11-16.md`。
- 数据库迁移 0003（near_place、near_place_confirmed_at、reasoning_tokens）已在 Supabase 执行。
