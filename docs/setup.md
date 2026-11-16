# 凭据与环境配置

应用在缺少任何凭据时都能启动；缺什么，首页的“配置状态”和对应接口就会显示“未配置”。所有密钥只写在本地的 `.env.local`（已被 git 忽略），不要贴进聊天、Issue 或代码里。

```bash
cp .env.example .env.local
```

建议使用 Node.js 22（Supabase SDK 已提示 Node 20 将停止支持；Next.js 16 最低要求 20.9）。

## 1. Supabase（数据库与登录）

1. 在 https://supabase.com 新建项目（区域选 West US）。
2. Project Settings → API：把 Project URL 填入 `NEXT_PUBLIC_SUPABASE_URL`，publishable key（或旧版 anon key）填入 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`。
3. Project → Connect → Session pooler，复制连接串（含数据库密码）填入 `DATABASE_URL`。它只给迁移脚本用。
4. 执行迁移：
   ```bash
   npm run db:migrate
   ```
   也可以把 `supabase/migrations/0001_init.sql` 的内容粘贴到 Supabase 的 SQL Editor 里执行。
5. Authentication → URL Configuration：
   - Site URL：`http://localhost:3000`（部署后改成正式域名）
   - Redirect URLs：添加 `http://localhost:3000/auth/callback`（以及部署域名的 `/auth/callback`）
6. Authentication → Providers：确认 Email 已启用。M0 使用魔法链接登录。

**角色**：新用户默认是 `buyer`。要把某个账号设为管理员或创作者，在 SQL Editor 里执行：

```sql
update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'you@example.com');
```

用户不能自己修改角色（列级权限已限制）。

**Google 缓存清理**：M0 只在读取时忽略过期的 Google 内容。正式上线前，需要每天执行一次 `select public.purge_expired_google_cache();`（可用 Supabase Cron 设置）。

## 2. AI（默认 OpenAI）

1. https://platform.openai.com → API keys → 新建 key，填入 `OPENAI_API_KEY`。
2. Settings → Billing：充值（账户余额为 0 时所有调用都会返回 429 `insufficient_quota`），并在 Limits 里设置月度上限。
3. 验证结构化输出和实际成本：
   ```bash
   npm run test:live     # 一条 Lucky 样例，会打印每次调用的 token、费用和耗时
   npm run eval:plan     # 10 条样例，结果写入 eval/results/
   ```

使用的模型：`gpt-6.1-sol`（理解需求、规划镜头，$2 / $10 每百万 token）和 `gpt-6-luna`（合规初筛，$0.10 / $0.50）。价格见 [OpenAI 定价页](https://developers.openai.com/api/docs/pricing)。

切回 Claude：`.env.local` 里设 `AI_PROVIDER=anthropic` 并填 `ANTHROPIC_API_KEY`，模型为 `claude-sonnet-5-5` / `claude-haiku-5-5`。

## 3. Google Maps Platform

1. 在 https://console.cloud.google.com 新建项目并绑定计费账户，设置预算提醒。
2. 启用三个 API：**Places API (New)**、**Maps JavaScript API**、**Street View Static API**。
3. 创建两把 API key：
   - **服务器 key** → `GOOGLE_MAPS_SERVER_KEY`。API 限制选 Places API (New) 和 Street View Static API。部署到 Vercel 后没有固定 IP，所以不加应用限制，只靠 API 限制保护。
   - **浏览器 key** → `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`。应用限制选 HTTP referrer（`http://localhost:3000/*` 和正式域名），API 限制只选 Maps JavaScript API。
4. 可选：Map Management 里创建一个 Map ID，填入 `NEXT_PUBLIC_GOOGLE_MAP_ID`。不填时使用开发用的 `DEMO_MAP_ID`。

计费提示：地点搜索使用 Text Search 的 Pro 字段（名称、地址、坐标）；街景元数据接口本身不收费。缺少街景覆盖不会阻止生成拍摄计划。

## 4. 运行

```bash
npm install
npm run dev          # http://localhost:3000
npm run check        # 类型检查 + lint + 单元测试 + RLS 测试（离线）
```

## 5. GitHub 与 Vercel

```bash
git remote add origin git@github.com:<你的账号>/locashot.git
git push -u origin main
```

在 Vercel 导入仓库，把 `.env.local` 里除 `DATABASE_URL` 以外的变量填进 Project Settings → Environment Variables。
