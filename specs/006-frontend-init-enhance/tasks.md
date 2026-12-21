# Tasks: 存量工程治理、增量门禁与跨框架适配（006）

- [x] T001 编写 `specs/006-frontend-init-enhance/{plan,tasks}.md`
- [x] T002 编写 `skills/frontend-init/references/fullstack-checklist.md`（F01/F02 可选全栈检查清单）
- [x] T003 增强 `check-dist.mjs` 支持 `--dist-dir=<dir>`（兼容 `react-start` `dist/client`）
- [x] T004 实现只读 `scripts/audit.mjs`（多应用识别、继承检测、冲突诊断、指纹级基线对比与豁免到期/预算回升拦截）
- [x] T005 实现受控增量 `scripts/enhance.mjs`（选定应用隔离、冲突零写入、摘要复核、幂等重跑）
- [x] T006 升级 `skills/frontend-init` 至 `0.3.0`（同步 `package.json`、`SKILL.md`、`evals/frontend-init/evals.json`、`CHANGELOG.md`、Changeset）
- [x] T007 编写 `tests/frontend-init-enhance.test.ts`（覆盖 006 全部 6 组验收场景）
- [x] T008 运行 Tier 1 全量验证，并对 `oryxjs` 执行严格只读 `audit.mjs` 实测（零修改）
- [x] T009 同步 `docs/roadmap.md`、`README.md` 与 `specs/006-frontend-init-enhance/spec.md` 状态
