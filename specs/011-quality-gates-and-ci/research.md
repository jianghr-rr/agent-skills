# Research & Design Decisions: Feature 011（质量保障与 CI 升级）

**Date**: 2026-12-21 | **Spec**: [spec.md](spec.md)

## Decision 1: 非二进制全文本判定策略

- **Decision**: 维护常见二进制后缀集合（`.png .jpg .jpeg .gif .webp .ico .svgz .pdf .zip .tar .gz .woff .woff2 .ttf .eot .mp4 .mov .wasm .exe .bin`），同时对未命中黑名单的文件读取前 8192 字节检查是否包含 `0x00`（NUL 字节）；非二进制文件一律按 UTF-8 执行绝对路径与密钥扫描。
- **Rationale**: 相比维护易漏的 `TEXT_EXTENSIONS` 白名单，黑名单 + NUL 探测天然覆盖未来任意语言的模板与配置（`.conf`、`.alloy`、`.sql`、`.toml`、`.env`、`.tf`、`.vue`、`.ts`、`.py`）。

## Decision 2: `scripts/` 目录段精准识别

- **Decision**: 判断 `relFile` 的路径分段是否包含 `"scripts"`（即 `relFile.split(path.sep).includes("scripts")`）。命中时执行 `validateScriptFile`（拦截 `.ts/.tsx/.mts/.cts`、`shell: true`、越界相对导入及非 `node:` 外部裸导入）；而模板源码（如 `adapters/*/template/src/*.tsx` 或 `assets/shared/src/*.ts`）只参与全文本绝对路径/密钥扫描，不触发 `script-no-raw-ts`。
- **Rationale**: 精准覆盖 `scripts/` 与 `assets/shared/scripts/` 等真实可执行目录，同时对前端脚手架模板源码零误报。

## Decision 3: CI 中无需 Python 即可校验 Spec Kit 清单完整性

- **Decision**: `scripts/check-repo-integrity.mjs` 直接读取 `.specify/integrations/{codex,claude}.manifest.json`（及任意 `*.manifest.json`），核验其中每个受管文件路径存在且文件内容的 SHA-256 摘要与清单记录完全一致。
- **Rationale**: GitHub Actions `ci.yml` 无需安装 Python/`uv`/`.venv-speckit` 即可在毫秒级捕获受管 `speckit-*` 被误改或误删的问题。
