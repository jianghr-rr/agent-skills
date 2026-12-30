# Storage & Offline Backup Format Contracts

**Date**: 2026-12-30  
**Spec**: [../spec.md](../spec.md) (`FR-003`, `FR-016`, `FR-017`, `FR-020`, `AC-25`)

本文档定义写入用户资产库（L1）的可移植 JSON 清单格式契约，以及独立离线完整备份包（L4）的封装与无凭据安全契约。

---

## 1. 用户资产库（L1）可移植清单契约

所有写入 `<library-root>/` 的 JSON 文件采用 UTF-8 编码、2 空格缩进、顶层与集合按确定性键序输出，确保跨设备 Git Diff 最小化且零本机绝对路径硬编码（本地目录来源除外，跨机不存在时优雅标记为本地源未就绪）。

### 1.1 `skill-studio.library.json`

```json
{
  "schemaVersion": "1.0",
  "libraryId": "lib_01JFX000000000000000000001",
  "name": "My Personal Skills",
  "createdAt": "2026-12-30T00:00:00.000Z"
}
```

### 1.2 `sources.json`

```json
{
  "schemaVersion": "1.0",
  "sources": [
    {
      "sourceId": "src_01JFX000000000000000000002",
      "type": "github",
      "locator": "https://github.com/example-org/example-skills",
      "defaultRef": "main",
      "followed": true,
      "addedAt": "2026-12-30T00:00:00.000Z"
    }
  ]
}
```

### 1.3 `library-assets.json`

```json
{
  "schemaVersion": "1.0",
  "defaultUpdatePolicy": "standard",
  "assets": [
    {
      "assetId": "ast_01JFX000000000000000000010",
      "skillName": "frontend-init",
      "kind": "native",
      "authoringMode": "handwritten",
      "sourceRef": "skills/frontend-init",
      "activeStableSnapshotId": "snap_01JFX000000000000000000099",
      "updatePolicy": "inherit",
      "createdAt": "2026-12-30T00:00:00.000Z",
      "updatedAt": "2026-12-30T00:00:00.000Z"
    }
  ]
}
```

### 1.4 `collections.lock.json`

```json
{
  "schemaVersion": "1.0",
  "entries": [
    {
      "lockEntryId": "lck_01JFX000000000000000000020",
      "assetId": "ast_01JFX000000000000000000021",
      "sourceType": "github",
      "repoUrlOrPath": "https://github.com/example-org/example-skills",
      "skillSubPath": "skills/code-review",
      "skillName": "code-review",
      "lockedCommitSha": "0123456789abcdef0123456789abcdef01234567",
      "lockedTreeSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "lockedAt": "2026-12-30T00:00:00.000Z"
    }
  ]
}
```

### 1.5 `workflow.spec.json`（可视化组合工作流权威源码）

```json
{
  "schemaVersion": "1.0",
  "skillName": "feature-spec-pipeline",
  "description": "Coordinate structured discovery, interrogation, and specification drafting.",
  "portableDependencies": [
    {
      "slotKey": "explore",
      "skillName": "brainstorming",
      "sourceHint": "https://github.com/obra/superpowers"
    },
    {
      "slotKey": "grill",
      "skillName": "grill-with-docs"
    }
  ],
  "stages": [
    {
      "stageId": "stg-1",
      "order": 1,
      "title": "Explore Options",
      "dependencySlotKey": "explore",
      "goal": "Clarify user problem and compare 2-3 viable directions.",
      "inputs": ["Raw feature idea", "Existing repository docs"],
      "outputs": ["Approved direction summary"],
      "requiresHumanConfirmation": true,
      "stopConditions": [
        "Stop and wait if user has not approved one of the candidate approaches."
      ]
    }
  ],
  "generatedSkillMdSha256": "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945"
}
```

### 1.6 `skill-workflow.json`（手写模式组合工作流可移植依赖声明）

手写模式（`authoringMode: "handwritten"`）下，`SKILL.md` 为唯一正文权威源码，同目录通过精简的 `skill-workflow.json` 声明可移植依赖槽位（不携带可视化阶段生成配置，平台永不自动覆盖手写 `SKILL.md`）：

```json
{
  "schemaVersion": "1.0",
  "portableDependencies": [
    {
      "slotKey": "explore",
      "skillName": "brainstorming",
      "sourceHint": "https://github.com/obra/superpowers"
    },
    {
      "slotKey": "grill",
      "skillName": "grill-with-docs"
    }
  ]
}
```

---

## 2. 独立离线完整备份包契约（`.skillstudio-backup.tar.gz`）

### 2.1 归档目录布局

```text
backup-root/
├── backup-manifest.json          # 版本、导出时间、源 libraryId、全文件 SHA-256 列表
├── library/                      # L1 完整副本（清单 + 自研/改编/组合源码目录）
├── managed-store/                # L2 完整副本（全部已收藏第三方原版与历史稳定快照，支持 100% 断网恢复）
├── personal/
│   ├── personal-metadata.json    # 中文名称、分类、标签、个人备注、归档状态
│   ├── review-records.json       # 收藏/查看/更新/人工复核记录
│   └── workflow-bindings.json    # 工作流依赖槽位到 assetId 的绑定记录
└── host-hints/
    └── previous-enablements.json # 仅供换机恢复向导参考的旧启用范围摘要（恢复时绝不自动写入宿主目录）
```

### 2.2 备份安全与校验硬门禁（`AC-25`）

1. **零凭据导出保证**：导出管道白名单仅打包上述四类结构化业务数据与资产目录，**绝不读取或导出**系统钥匙串、环境变量、Git `.git/config` 内嵌含认证 URL（导出前自动剥离 URL 用户凭据段 `https://user:pass@...` → `https://...`）或敏感密钥模式文件；导出落盘前运行敏感凭据正则扫描，命中任何疑似令牌立即中止导出并报错。
2. **完整性原子校验**：恢复前必须先在隔离 `staging/restore-<op-id>/` 解压并逐文件核对 `backup-manifest.json` 中的 `sha256` 与字节大小，同时校验所有包内不含路径穿越（`..`）或越出归档根的符号链接；任一文件损坏或校验不符时立即放弃恢复并清理 `staging`，当前可用资产库与宿主环境 **0 字节被覆盖**。
3. **换机宿主重确认**：`previous-enablements.json` 仅用于在恢复完成后向用户展示“原设备曾启用至哪些宿主”，必须由用户在新设备上重新勾选目标宿主并预览确认后才执行启用（`FR-020`）。
