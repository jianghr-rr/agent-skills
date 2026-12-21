# Tasks: Skill 编写规范、质量门禁与 CI

- [x] T001 编写 `specs/003-skill-quality-gates/{spec,plan,tasks}.md`
- [x] T002 编写 `docs/skill-authoring.md`
- [x] T003 实现 `src/schemas/evals.ts` 与 `src/validators/skill-validator.ts`
- [x] T004 重构 `src/cli/commands.ts` 的 `validateSkills` 委托至校验器引擎并支持文件/行号输出
- [x] T005 创建 `fixtures/valid-skill/` 并编写 `tests/validator.test.ts`
- [x] T006 添加 `.github/workflows/ci.yml`、`skill-artifact-verify.yml` 与 `.github/rulesets/main-protection.json`
- [x] T007 更新 `package.json` 的 `verify` 并执行全链路验证 + YAML 语法检查
- [x] T008 同步 `docs/roadmap.md` 与 `README.md` 进度
