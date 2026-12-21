# Implementation Plan: 存量工程治理、增量门禁与跨框架适配（006）

**Spec**: [spec.md](spec.md)  
**Design**: [web-init-presets-design.md](../../docs/frontend-init/web-init-presets-design.md)  
**Precondition**: [005-frontend-init-create](../005-frontend-init-create/spec.md)（v0.2.0）  
**Date**: 2026-12-21

## 新增与更新文件

```text
skills/frontend-init/
├── package.json                        # 0.3.0（private: true，零 devDependencies）
├── SKILL.md                            # 覆盖 004 标准 + 005 创建 + 006 audit/enhance 完整闭环
├── CHANGELOG.md                        # 追加 0.3.0 记录
├── references/
│   └── fullstack-checklist.md          # 可选 F01 认证会话保护 / F02 存储与显式迁移隔离清单
├── scripts/
│   ├── audit.mjs                       # 只读探测、多应用继承识别、冲突诊断与指纹级基线对比
│   └── enhance.mjs                     # 受控增量补齐（仅限选定应用内新建缺失文件与缺失 script 键）
└── assets/shared/scripts/
    └── check-dist.mjs                  # 支持 --dist-dir=<dir> 兼容 SSR 客户端目录（如 dist/client）
```

## 安全与隔离不变式

1. **`audit.mjs` 绝对只读**：不写文件、不装包、不执行目标项目脚本、不联网、不读 `.env` 等敏感文件、不跟随越界符号链接。
2. **多应用显式选目标**：存在多个应用且未传 `--app=<relPath>` 时，`enhance.mjs` 拒绝写入并返回候选列表。
3. **跨应用零波及**：在混合 React + Vue 仓库中选定某一个应用执行 `enhance.mjs` 时，绝不修改相邻应用、根配置或锁文件。
4. **整组冲突阻断**：计划内任一文件或 `package.json` `scripts` 键与已有定制冲突时，整组中止、零写入。
5. **诚实状态**：补齐配置后仅报告“配置已补，运行待核实”与“强制合并检查未核实”。
6. **指纹级对比**：`compareBaselineReports` 按稳定指纹（`ruleId::app::file::symbol`）区分 `new`、`legacy`、`fixed`；规则版本/范围/口径不一致时标为 `comparable: false`；豁免到期、预算回升及不可豁免规则（`G05`/`G08`）一律阻断。
