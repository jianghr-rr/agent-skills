# Research & Design Decisions: Feature 013

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Decision 1: 保留 `adapters/*/adapter.json` `forbiddenPatterns` 护栏，仅脱敏公开文档

- **Decision**: 脱敏 `skills/frontend-init/SKILL.md` 与 `references/baseline-v1.md` 中的 `@oryxjs/*` 文本残留；保留 `adapters/*/adapter.json` 中的 `forbiddenPatterns` 防御正则数组不动。
- **Rationale**: 公开指令和参考文档不再泄露来源仓库身份；同时避免改动任何既有脚本校验逻辑，确保零业务行为漂移。

## Decision 2: 维持 `frontend-init` 版本号 `0.4.0`

- **Decision**: 本次仅做元数据与卫生对齐（不改变脚本能力、参数、模板输出或门禁规则），保持 `0.4.0` 与 `CHANGELOG.md` 稳定，不制造无意义版本跳变。
- **Rationale**: 遵守语义化版本克制原则，且确保 `version-sync --check` 与 `validate --strict` 均一次通过。
