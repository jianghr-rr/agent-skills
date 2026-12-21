# AGENTS.md

本文件为当前前端应用的精简 AI 协作与工程门禁说明。

## 最小验证命令集

修改代码后，优先运行与改动范围匹配的最小确定检查，严禁以未执行的检查冒充通过：

```bash
pnpm check:boundaries   # G02 架构分层与服务端边界检查
pnpm build              # 生产构建（严禁开启 ignoreBuildErrors / ignoreDuringBuilds）
pnpm check:dist         # G06 首屏预算、公开 source map 与敏感哨兵检查
```

若本应用配置了类型检查、静态检查与单测，须同步执行对应命令（如 `pnpm typecheck`、`pnpm lint`、`pnpm test`）；严禁使用 `--passWithNoTests` 或占位失败脚本冒充测试通过。

## 工程红线

1. **架构边界（G02）**：保持 `app → pages → features → shared` 单向依赖；客户端代码严禁导入 `server/` 服务端模块。
2. **环境变量隔离（G05）**：服务端密钥、数据库连接串与鉴权凭据严禁添加 `NEXT_PUBLIC_`、`VITE_` 或 `PUBLIC_` 客户端公开前缀；仅向版本库提交 `.env.example` 键名契约。
3. **提交与发布诚实**：遵循 Conventional Commits；本地通过不等于远端合并保护已核实。
