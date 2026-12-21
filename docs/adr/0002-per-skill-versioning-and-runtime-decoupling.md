# ADR-0002：每 Skill 独立版本与运行时依赖解耦

- **状态**：已采纳（2026-12-19）
- **关联**：[总体架构](../architecture.md) · 决策 D1、D2、D3

## 背景

本仓库需要同时满足三项要求：

1. Skill 可独立安装、独立分发、独立升级，并优先考虑 Changesets 管理变更。
2. 管理仓库的开发工具链与单个 Skill 的运行时依赖彻底解耦。
3. 遵循 YAGNI，不为了引入某项工具而增加多余复杂度。

## 决策

1. **不引入 Turborepo**（D1）：保持轻量仓库结构，直接使用 `pnpm` 原生脚本编排校验、类型检查与测试。
2. **轻量 `pnpm-workspace.yaml` + Changesets 独立版本**（D2）：仅声明 `packages: ["skills/*"]`。每个 Skill 包含极简 `skills/<name>/package.json`（只维护 `name`、`version`、`private` 等包元信息，**严禁**声明仓级 `devDependencies`），由 Changesets 管理每 Skill 独立版本号与 `CHANGELOG.md`。静态校验器强制检查 `SKILL.md` 的 `metadata.version` 与 `package.json` 的 `version` 一致。
3. **脚本研发与交付分离**（D3）：复杂的 Skill 脚本在研发期使用 TypeScript 编写并享受严格类型检查与 Vitest 单测覆盖，但交付到 `skills/<name>/scripts/` 的产物必须是**自包含、零外部运行时依赖的 ESM `.mjs`**（仅依赖 Node.js `>= 22` 内置模块，必要的小依赖如 Zod 在打包期静态内联）。

## 理由

- 避免了 `mattpocock/skills` 单包统一版本无法表达“仅升级某一个 Skill”的不足。
- 避免了将未编译 `.ts` 或引用根 `node_modules` 的脚本直接软链/复制到其他项目时因缺少 `tsx` 或依赖而失效。
- 避免了过早引入 Turborepo 带来的配置冗余。

## 影响与约束

- `skills:validate` 须阻断 `skills/<name>/package.json` 中混入仓库开发工具依赖或版本失步。
- `skills:validate` 须阻断 `skills/<name>/scripts/` 中出现对仓根源码或外部未内联 npm 包的运行时引用。
- 未来通过 `skills.sh` 或 `.skill` ZIP 分发时，仅需包含 `skills/<name>/` 下的纯运行时内容。
