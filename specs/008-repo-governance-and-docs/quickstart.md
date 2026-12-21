# Quickstart Validation Guide: Feature 008

本指南用于端到端验收 Feature 008（仓库治理、Spec Kit 三端规范与文档去漂移）的全部成功标准（SC-001 至 SC-005）。

## 1. 文档结构与软链检查

```bash
ls -la AGENTS.md CLAUDE.md docs/host-compatibility.md
wc -c AGENTS.md
```

期望结果：
- `CLAUDE.md` 为指向 `AGENTS.md` 的有效符号链接；
- `AGENTS.md` 体积 `< 6144` bytes；
- `docs/host-compatibility.md` 存在。

## 2. 全仓 Markdown 相对链接零断链校验

扫描 `README.md`、`AGENTS.md`、`.specify/memory/constitution.md`、`tools/spec-kit/README.md` 与 `docs/**/*.md`（剔除围栏与行内代码块后验证全部本地相对链接存在）。

期望结果：断链数 = `0`。

## 3. 范围守卫核查（零非预期代码改动）

```bash
git diff --name-only main -- src/ skills/ tests/ tools/spec-kit/requirements.txt docs/adr/0001-flat-skills-layout.md docs/adr/0002-per-skill-versioning-and-runtime-decoupling.md docs/adr/0003-safe-symlink-lifecycle-and-targets.md docs/adr/0004-evals-separation-and-three-tier-qa.md
```

期望结果：输出为空（0 文件改动）。

## 4. 既有质量门禁与 Spec Kit 完整性检查

```bash
./node_modules/.bin/biome check .
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vitest run
./node_modules/.bin/tsc -p tsconfig.build.json
node dist/cli/main.js validate
./specifyw integration status
```

期望结果：
- 全部命令退出码为 `0`；
- `./specifyw integration status` 报告 `Integration status: OK`、`Modified managed files: 0`、`Missing managed files: 0`。
