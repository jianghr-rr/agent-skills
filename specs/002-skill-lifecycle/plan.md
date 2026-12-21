# Implementation Plan: Skill 生命周期管理工具

**Spec**: [spec.md](spec.md)  
**Date**: 2026-12-19

## 模块设计

```text
src/
├── index.ts                # 导出仓库常量与公共类型
├── schemas/
│   └── skill.ts            # Zod Schema：SkillName、Frontmatter、OpenAIYaml、SkillPackageJson、InstallTarget
├── lib/
│   ├── paths.ts            # repoRoot / skillsDir / evalsDir / targetDir 解析与 realpath 归一化
│   ├── frontmatter.ts      # 基于 yaml 包的 YAML Frontmatter 解析与序列化辅助
│   └── symlink.ts          # lstat/readlink/realpath 所有权分类器与无损操作
└── cli/
    ├── commands.ts         # create / list / install / uninstall / validate / doctor 纯函数
    └── main.ts             # node:util parseArgs 薄入口 + 文本/--json 渲染 + 退出码
```

## 关键技术决策

1. **YAML 解析**：在管理仓根 `devDependencies` 引入轻量零依赖 `yaml` 包，避免自写正则在冒号、引号、多行文本或嵌套 `metadata` 上的解析缺陷。
2. **CLI 参数解析**：使用 Node.js 内置 `node:util` `parseArgs`，不额外引入 CLI 框架（KISS）。
3. **运行方式**：新增 `tsconfig.build.json` 将 `src/` 编译到 `dist/`（已 gitignore），`package.json` 的 `skills:*` 脚本先编译再执行 `node dist/cli/main.js`，保证 Node `>= 22.13` 全版本行为一致且无需 `tsx`。
4. **日志输出**：核心模块零 `console.*` 调用；仅 `src/cli/main.ts` 使用 `process.stdout.write` / `process.stderr.write`，完全遵守 Biome `noConsole: "error"`。
5. **macOS 路径归一化**：对存在祖先路径执行 `fs.realpathSync`，避免 `/var/...` 与 `/private/var/...` 导致所有权误判。
6. **范围控制**：本阶段实现基础 `validate`（结构、版本同步、双端策略、基础相对引用）；敏感信息扫描、绝对路径/可移植性深查与夹具库在 Phase 3（`003-skill-quality-gates`）完善。
