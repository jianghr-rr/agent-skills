# Tasks: Skill 生命周期管理工具

- [x] T001 编写 `specs/002-skill-lifecycle/{spec,plan,tasks}.md`
- [x] T002 安装 `yaml` 至根 `devDependencies` 并添加 `tsconfig.build.json`
- [x] T003 实现 `src/schemas/skill.ts`、`src/lib/paths.ts`、`src/lib/frontmatter.ts`、`src/lib/symlink.ts`
- [x] T004 实现 `src/cli/commands.ts` 与 `src/cli/main.ts`
- [x] T005 在 `package.json` 注册 `build` 与 `skills:{create,list,install,uninstall,validate,doctor}` 脚本
- [x] T006 编写 `tests/lifecycle.test.ts`（临时 `repoRoot` + 临时 `HOME` 沙箱，覆盖全部验收场景）
- [x] T007 执行 `pnpm verify`、`pnpm build` 与 CLI 端到端冒烟检查（隔离目录）
- [x] T008 同步 `docs/roadmap.md` 与 `README.md` 进度
