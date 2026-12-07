# Cloudflare Pages 免费全栈部署指南

本项目已完整适配 **Cloudflare Pages + Pages Functions + Workers KV**：
- 前端静态资源（`dist/`）由 Cloudflare 全球 CDN 托管（免费不限流量）。
- 后端接口（`functions/api/*`）自动部署为 Cloudflare Pages Functions（免费额度 100,000 次请求/天）：
  - `GET/PUT /api/roadbook`：使用 KV 存储路书数据，实现跨设备同步。
  - `GET/POST/DELETE /api/amap-config`：高德地图配置状态读取与 KV 持久化。
  - `GET /api/amap-loader`：服务端拉取高德 JS API 2.0，前端不暴露 Key。
  - `ALL /api/amap-service/*`：服务端代理高德请求并自动注入安全密钥 `jscode`。
  - `GET /api/health`：健康检查，可查看 KV 绑定与高德配置状态。

---

## 方式一：GitHub 关联 Cloudflare Pages 自动部署（最推荐）

### 1. 推送代码到 GitHub
先确认本地已排除敏感文件（`.gitignore` 已忽略 `.env`、`.dev.vars`、`server/data/`），然后推送至你的 GitHub 仓库（公开或私有仓库均可）。

### 2. 创建 KV 命名空间（用于保存路书与高德配置）
1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)。
2. 左侧菜单进入 **Storage & Databases → Workers KV**。
3. 点击 **Create a namespace**，名称填 `hainan-roadbook-kv`（名称可自定义），点击创建。

### 3. 创建 Cloudflare Pages 项目
1. 左侧菜单进入 **Compute (Workers) → Workers & Pages**，点击 **Create** → 切换到 **Pages** → 选择 **Connect to Git**。
2. 授权并选中你的 GitHub 仓库。
3. 构建设置填写：
   - **Framework preset**：`Vite`（或选 `None`）
   - **Build command**：`npm run build`
   - **Build output directory**：`dist`
   - **Node version**：如果默认 Node 版本低于 18，可在环境变量里添加 `NODE_VERSION = 20`
4. 点击 **Save and Deploy** 完成首次部署。

### 4. 绑定 KV 命名空间（必需）
1. 进入刚创建的 Pages 项目 → **Settings → Bindings**（部分旧界面叫 Functions → KV namespace bindings）。
2. 点击 **Add → KV namespace**：
   - **Variable name**（必须严格一致）：`ROADBOOK_KV`
   - **KV namespace**：选择第 2 步创建的 `hainan-roadbook-kv`
   - 建议同时在 **Production** 和 **Preview** 环境中都绑定。
3. 保存后，去 **Deployments** 页面点击最新一次部署右侧的 **Retry deployment** 使绑定生效。

### 5. 配置高德地图密钥（二选一，可选）
不配置也可正常使用内置 Leaflet 地图；如需开启高德真实驾车路线与地点搜索：
- **方式 A（推荐）**：在 Pages 项目 **Settings → Variables and Secrets** 中添加两个加密变量（Type 选 Secret）：
  - `AMAP_KEY` = 你的高德 Web 端（JS API）Key
  - `AMAP_SECURITY_CODE` = 你的高德安全密钥
  - 添加后重新触发一次部署即可生效。
- **方式 B**：部署并绑定 KV 后，直接打开线上网页，点击右上角「高德地图配置」弹窗填入，将直接保存在 Cloudflare KV 中。

### 6. 验证部署成功
访问 `https://你的项目域名.pages.dev/api/health`，看到类似如下返回即代表全栈已打通：
```json
{
  "ok": true,
  "runtime": "cloudflare-pages",
  "kvBound": true,
  "amapConfigured": true
}
```

---

## 方式二：本地模拟 Cloudflare 环境与命令行部署

如果你想在本地直接测试 Cloudflare Pages Functions：
```bash
# 本地构建并启动 Cloudflare Pages 模拟器（带本地模拟 KV）
npm run cf:dev
```
如需在本地模拟器中注入环境变量，可在项目根目录创建 `.dev.vars`（已被 `.gitignore` 忽略）：
```dotenv
AMAP_KEY=你的高德Key
AMAP_SECURITY_CODE=你的高德安全密钥
```

如需通过命令行直接发布：
```bash
npx wrangler login
npm run cf:deploy
```

---

## 说明与安全提示
- 本应用目前未内置用户登录鉴权，任何拿到网址的人都可以编辑并保存到同一个 `ROADBOOK_KV`。如果只给个人/家人使用，建议：
  1. 不要公开传播域名；或
  2. 在 Cloudflare 控制台开启免费的 **Zero Trust → Access** 给该 Pages 域名加上邮箱验证码访问保护（免费版支持最多 50 位用户）。
- 后续每次 `git push` 到 GitHub 主分支，Cloudflare Pages 都会自动重新构建并发布，无需手动操作。
