import type {
  AssetManifestEntry,
  BackupManifest,
  RegisteredLibrary,
  StudioPreferences,
} from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useState } from "react";
import { GitSyncPanel } from "../components/GitSyncPanel";
import { StatusBadge } from "../components/StudioIcons";
import { TechnicalDetailsDisclosure } from "../components/TechnicalDetailsDisclosure";

interface GitHubAuthStatusView {
  readonly keychainProvider: "os" | "memory";
  readonly hasKeychainToken: boolean;
  readonly hasGhCliToken: boolean;
  readonly hasGitSystemAuth: boolean;
  readonly activeMethod: "keychain" | "gh-cli" | "git-system" | "anonymous";
}

interface PreviousEnablementHintView {
  readonly assetId: string;
  readonly skillName: string;
  readonly hostId: string;
  readonly scope: string;
  readonly projectPath: string | null;
  readonly mode: string;
}

interface RestorePlanView {
  readonly mode: "archive-full" | "archive-selective" | "from-lock";
  readonly archivePath: string | null;
  readonly targetLibraryDir: string;
  readonly sourceLibraryId: string;
  readonly targetAssetIds: string[];
  readonly rebindHosts: boolean;
  readonly requiresHostReconfirmation: boolean;
  readonly previousEnablements: PreviousEnablementHintView[];
  readonly warnings: string[];
  readonly planDigest: string;
}

interface ExportBackupResultView {
  readonly exported: boolean;
  readonly archivePath: string;
  readonly manifest: BackupManifest;
  readonly previousEnablements: PreviousEnablementHintView[];
}

interface ExecuteRestoreResultView {
  readonly restored: boolean;
  readonly plan: RestorePlanView;
  readonly restoredAssetIds: string[];
  readonly reboundHostInstallPaths: string[];
}

export interface SettingsViewProps {
  readonly activeLibrary: RegisteredLibrary | null;
  readonly libraries: readonly RegisteredLibrary[];
  readonly onLibrariesChanged: () => Promise<void>;
}

export function SettingsView(props: SettingsViewProps): ReactElement {
  const { activeLibrary, libraries, onLibrariesChanged } = props;

  const [autoCheckIntervalHours, setAutoCheckIntervalHours] = useState<number>(6);
  const [snapshotRetentionCount, setSnapshotRetentionCount] = useState<number>(20);
  const [reviewThresholdDays, setReviewThresholdDays] = useState<number>(30);
  const [externalEditorCommand, setExternalEditorCommand] = useState<string>("");

  const [authStatus, setAuthStatus] = useState<GitHubAuthStatusView | null>(null);
  const [tokenInput, setTokenInput] = useState("");

  const [exportPathInput, setExportPathInput] = useState("");
  const [lastExportResult, setLastExportResult] = useState<ExportBackupResultView | null>(null);

  const [restoreArchiveInput, setRestoreArchiveInput] = useState("");
  const [restoreTargetDirInput, setRestoreTargetDirInput] = useState(activeLibrary?.rootPath ?? "");
  const [rebindHostsChecked, setRebindHostsChecked] = useState(false);
  const [restorePlan, setRestorePlan] = useState<RestorePlanView | null>(null);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    const [prefResp, authResp] = await Promise.all([
      window.skillStudio.invoke<StudioPreferences>("settings:getPreferences"),
      window.skillStudio.invoke<GitHubAuthStatusView>("auth:getGitHubStatus"),
    ]);
    if (prefResp.ok && prefResp.data) {
      setAutoCheckIntervalHours(prefResp.data.autoCheckIntervalHours);
      setSnapshotRetentionCount(prefResp.data.snapshotRetentionCount);
      setReviewThresholdDays(prefResp.data.reviewThresholdDays);
      setExternalEditorCommand(prefResp.data.externalEditorCommand);
    }
    if (authResp.ok && authResp.data) {
      setAuthStatus(authResp.data);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (activeLibrary && !restoreTargetDirInput) {
      setRestoreTargetDirInput(activeLibrary.rootPath);
    }
  }, [activeLibrary, restoreTargetDirInput]);

  async function handleSavePreferences(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke<StudioPreferences>("settings:updatePreferences", {
      autoCheckIntervalHours,
      snapshotRetentionCount,
      reviewThresholdDays,
      externalEditorCommand,
    });
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "保存偏好设置失败");
      return;
    }
    setStatusMessage("已保存检查周期、历史正式版保留数量与定期回顾设置");
  }

  async function handleInstallCompanionAssistant(): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke<{
      installed: boolean;
      updated: boolean;
      asset: AssetManifestEntry;
    }>("assistant:installToLibrary", {});
    if (!resp.ok || !resp.data) {
      setErrorMessage(resp.error?.message ?? "安装‘技能管家’失败");
      return;
    }
    setStatusMessage(
      !resp.data.updated
        ? "已将内置‘技能管家’（skill-studio-assistant）添加至当前技能库"
        : "已将当前技能库中的‘技能管家’（skill-studio-assistant）同步至最新正式版",
    );
    await onLibrariesChanged();
  }

  async function handleSaveKeychainToken(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke("auth:saveKeychainToken", {
      token: tokenInput,
    });
    setTokenInput("");
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "保存令牌至安全凭据库失败");
      return;
    }
    setStatusMessage("已安全保存 GitHub 访问令牌至系统安全凭据库（零配置文件落盘）");
    await loadSettings();
  }

  async function handleClearKeychainToken(): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke("auth:clearKeychainToken");
    if (!resp.ok) {
      setErrorMessage(resp.error?.message ?? "清除钥匙串令牌失败");
      return;
    }
    setStatusMessage("已清除系统安全凭据库中的 GitHub 访问令牌");
    await loadSettings();
  }

  async function handleExportBackup(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke<ExportBackupResultView>("backup:export", {
      archivePath: exportPathInput.trim(),
    });
    if (!resp.ok || !resp.data) {
      setErrorMessage(resp.error?.message ?? "导出离线备份包失败");
      return;
    }
    setLastExportResult(resp.data);
    setStatusMessage(
      `已导出零凭据离线备份包：${resp.data.archivePath}（共 ${resp.data.manifest.assetCount} 项资产，${resp.data.manifest.files.length} 个 SHA-256 校验文件）`,
    );
  }

  async function requestRestorePlan(nextRebindHosts: boolean): Promise<void> {
    setErrorMessage(null);
    setStatusMessage(null);
    const targetDir = restoreTargetDirInput.trim();
    const resp = await window.skillStudio.invoke<RestorePlanView>("backup:planRestore", {
      archivePath: restoreArchiveInput.trim(),
      ...(targetDir ? { targetLibraryDir: targetDir } : {}),
      rebindHosts: nextRebindHosts,
    });
    if (!resp.ok || !resp.data) {
      setRestorePlan(null);
      setErrorMessage(resp.error?.message ?? "离线备份包完整性校验失败，已拒绝恢复（0 字节覆盖）");
      return;
    }
    setRebindHostsChecked(nextRebindHosts);
    setRestorePlan(resp.data);
  }

  async function handleConfirmExecuteRestore(): Promise<void> {
    if (!restorePlan?.archivePath) return;
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke<ExecuteRestoreResultView>(
      "backup:executeRestore",
      {
        archivePath: restorePlan.archivePath,
        targetLibraryDir: restorePlan.targetLibraryDir,
        rebindHosts: restorePlan.rebindHosts,
        planDigest: restorePlan.planDigest,
      },
    );
    if (!resp.ok || !resp.data) {
      setErrorMessage(resp.error?.message ?? "执行离线恢复失败");
      return;
    }
    setRestorePlan(null);
    setStatusMessage(
      `已完成离线恢复：共恢复 ${resp.data.restoredAssetIds.length} 项资产，重建宿主链接 ${resp.data.reboundHostInstallPaths.length} 条`,
    );
    await onLibrariesChanged();
  }

  return (
    <div className="ag-stack">
      {errorMessage ? (
        <div role="alert" className="ag-banner ag-banner--danger">
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {statusMessage ? (
        <output className="ag-banner ag-banner--success">{statusMessage}</output>
      ) : null}

      <section aria-label="配套技能管家安装设置" className="ag-card">
        <div className="ag-row-between">
          <div>
            <h2 className="ag-section-title">对话窗配套“技能管家”助手</h2>
            <p className="ag-section-subtitle">
              一键把内置自管理技能 <code>skill-studio-assistant</code>{" "}
              添加或更新到当前技能库；在工具中开启后即可通过自然语言查询与管理技能。
            </p>
          </div>
          <button
            type="button"
            disabled={!activeLibrary}
            onClick={() => void handleInstallCompanionAssistant()}
            className="ag-btn ag-btn--primary"
          >
            安装/更新‘技能管家’到当前技能库
          </button>
        </div>
      </section>

      <section aria-label="离线完整备份与换机恢复" className="ag-card">
        <div>
          <h2 className="ag-section-title">无凭据离线完整备份与换机恢复</h2>
          <p className="ag-section-subtitle">
            备份包自动剥离 URL 内嵌认证凭据并执行敏感密钥阻断扫描，内置全文件 SHA-256
            校验清单；换机恢复默认不触碰宿主目录，须重新确认目标宿主后才建立启用链接。
          </p>
        </div>

        <form
          aria-label="导出离线备份表单"
          onSubmit={(e) => void handleExportBackup(e)}
          className="ag-row"
        >
          <input
            aria-label="备份包输出路径"
            placeholder="/path/to/my-skills.skillstudio-backup.tar.gz"
            value={exportPathInput}
            onChange={(e) => setExportPathInput(e.target.value)}
            disabled={!activeLibrary}
            className="ag-input ag-mono"
            style={{ flex: 1, minWidth: 260 }}
          />
          <button
            type="submit"
            disabled={!activeLibrary || exportPathInput.trim().length === 0}
            className="ag-btn ag-btn--primary"
          >
            导出离线备份包
          </button>
        </form>

        {lastExportResult ? (
          <div style={{ fontSize: 12.5, color: "var(--ag-success)" }}>
            最近导出：<code>{lastExportResult.archivePath}</code>（零凭据扫描通过 · 资产{" "}
            {lastExportResult.manifest.assetCount} 项）
          </div>
        ) : null}

        <hr className="ag-divider" />

        <div className="ag-stack-sm">
          <strong style={{ fontSize: 13.5 }}>从离线备份包恢复（支持全新设备断网恢复）</strong>
          <div className="ag-row">
            <input
              aria-label="待恢复备份包路径"
              placeholder="备份包 .skillstudio-backup.tar.gz 路径"
              value={restoreArchiveInput}
              onChange={(e) => {
                setRestoreArchiveInput(e.target.value);
                setRestorePlan(null);
              }}
              className="ag-input ag-mono"
              style={{ flex: 1, minWidth: 220 }}
            />
            <input
              aria-label="恢复目标资产库目录"
              placeholder="恢复到的本地资产库目录路径"
              value={restoreTargetDirInput}
              onChange={(e) => {
                setRestoreTargetDirInput(e.target.value);
                setRestorePlan(null);
              }}
              className="ag-input ag-mono"
              style={{ flex: 1, minWidth: 220 }}
            />
            <button
              type="button"
              disabled={!restoreArchiveInput.trim() || !restoreTargetDirInput.trim()}
              onClick={() => void requestRestorePlan(false)}
              className="ag-btn"
            >
              校验并预览恢复计划
            </button>
          </div>

          {restorePlan ? (
            <section aria-label="离线恢复确认面板" className="ag-subcard ag-subcard--selected">
              <div>
                <strong>SHA-256 完整性校验通过：</strong>
                待恢复资产 {restorePlan.targetAssetIds.length} 项 → 目标目录{" "}
                <code>{restorePlan.targetLibraryDir}</code>
              </div>

              {restorePlan.previousEnablements.length > 0 ? (
                <div className="ag-stack-sm">
                  <div className="ag-secondary" style={{ fontSize: 12.5 }}>
                    原设备曾启用宿主参考（共 {restorePlan.previousEnablements.length} 条）：
                    <code>
                      {restorePlan.previousEnablements
                        .map((h) => `${h.skillName}@${h.hostId}(${h.scope})`)
                        .join(", ")}
                    </code>
                  </div>
                  <label className="ag-checkbox-label">
                    <input
                      type="checkbox"
                      aria-label="确认在新设备重建原宿主启用软链接"
                      checked={rebindHostsChecked}
                      onChange={(e) => void requestRestorePlan(e.target.checked)}
                    />
                    <span>
                      确认在当前设备重建上述宿主启用软链接（未勾选时所有宿主目录保持 0 写入）
                    </span>
                  </label>
                </div>
              ) : null}

              <div className="ag-row" style={{ paddingTop: 2 }}>
                <button
                  type="button"
                  onClick={() => void handleConfirmExecuteRestore()}
                  className="ag-btn ag-btn--accent"
                >
                  确认执行离线恢复
                </button>
                <button type="button" onClick={() => setRestorePlan(null)} className="ag-btn">
                  取消
                </button>
              </div>
            </section>
          ) : null}
        </div>
      </section>

      <section aria-label="GitHub 认证与系统钥匙串" className="ag-card">
        <div className="ag-row-between">
          <h2 className="ag-section-title">GitHub 访问认证（系统钥匙串零落盘保护）</h2>
          {authStatus ? (
            <StatusBadge tone={authStatus.hasKeychainToken ? "success" : "neutral"}>
              {authStatus.hasKeychainToken ? "已配置（不回显明文）" : "未配置"}
            </StatusBadge>
          ) : null}
        </div>

        {authStatus ? (
          <div className="ag-secondary">
            当前生效认证方式：<code>{authStatus.activeMethod}</code> · 凭据提供者：
            <code>{authStatus.keychainProvider}</code>
          </div>
        ) : null}

        <form onSubmit={(e) => void handleSaveKeychainToken(e)} className="ag-row">
          <input
            aria-label="GitHub 个人访问令牌"
            type="password"
            autoComplete="off"
            placeholder="输入新 GitHub PAT（仅写入系统安全凭据库，绝不回显或写入备份）"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            className="ag-input ag-mono"
            style={{ flex: 1, minWidth: 260 }}
          />
          <button type="submit" disabled={!tokenInput.trim()} className="ag-btn ag-btn--soft">
            保存令牌至钥匙串
          </button>
          {authStatus?.hasKeychainToken ? (
            <button
              type="button"
              onClick={() => void handleClearKeychainToken()}
              className="ag-btn ag-btn--danger-outline"
            >
              清除钥匙串令牌
            </button>
          ) : null}
        </form>
      </section>

      <section aria-label="运行期偏好配置" className="ag-card">
        <h2 className="ag-section-title">检查周期、快照保留与回顾阈值偏好</h2>
        <form onSubmit={(e) => void handleSavePreferences(e)} className="ag-stack-sm">
          <div className="ag-grid-2">
            <label className="ag-field">
              <span className="ag-field__label">运行期异步检查周期（退出应用零后台驻留）</span>
              <select
                aria-label="运行期异步检查周期"
                value={String(autoCheckIntervalHours)}
                onChange={(e) => setAutoCheckIntervalHours(Number(e.target.value))}
                className="ag-select"
              >
                <option value="0">仅手动检查</option>
                <option value="1">每 1 小时</option>
                <option value="6">每 6 小时（默认）</option>
                <option value="24">每 24 小时</option>
              </select>
            </label>

            <label className="ag-field">
              <span className="ag-field__label">
                未使用的历史正式版保留上限（当前生效正式版永久保留）
              </span>
              <input
                aria-label="历史稳定快照保留上限"
                type="number"
                min={1}
                max={500}
                value={snapshotRetentionCount}
                onChange={(e) => setSnapshotRetentionCount(Number(e.target.value))}
                className="ag-input ag-mono"
              />
            </label>

            <label className="ag-field">
              <span className="ag-field__label">定期回顾提醒天数阈值</span>
              <input
                aria-label="定期回顾提醒天数阈值"
                type="number"
                min={0}
                max={3650}
                value={reviewThresholdDays}
                onChange={(e) => setReviewThresholdDays(Number(e.target.value))}
                className="ag-input ag-mono"
              />
            </label>

            <label className="ag-field">
              <span className="ag-field__label">外部编辑器启动命令（如 code 或 cursor）</span>
              <input
                aria-label="外部编辑器命令"
                type="text"
                placeholder="例如：code 或 cursor"
                value={externalEditorCommand}
                onChange={(e) => setExternalEditorCommand(e.target.value)}
                className="ag-input ag-mono"
              />
            </label>
          </div>

          <div style={{ paddingTop: 2 }}>
            <button type="submit" className="ag-btn ag-btn--primary">
              保存偏好配置
            </button>
          </div>
        </form>
      </section>

      <GitSyncPanel activeLibrary={activeLibrary} onGitMutated={onLibrariesChanged} />

      <section aria-label="已登记本地资产库列表" className="ag-card">
        <h2 className="ag-section-title">已登记本地资产库（共 {libraries.length} 个）</h2>
        {libraries.length === 0 ? (
          <p className="ag-muted" style={{ margin: 0 }}>
            尚未登记本地资产库。
          </p>
        ) : (
          <div className="ag-stack-sm">
            {libraries.map((lib) => (
              <div key={lib.libraryId} className="ag-subcard">
                <div className="ag-row-between">
                  <div>
                    <strong>{lib.displayName}</strong>
                    <TechnicalDetailsDisclosure
                      summaryLabel="查看文件夹位置"
                      items={[{ label: "技能库文件夹", value: lib.rootPath }]}
                    />
                  </div>
                  <div className="ag-row">
                    <StatusBadge tone={lib.isActive ? "primary" : "neutral"}>
                      {lib.isActive ? "当前活动库" : "非活动已登记库"}
                    </StatusBadge>
                    <StatusBadge tone={lib.isGitRepo ? "accent" : "neutral"} dot={false}>
                      {lib.isGitRepo ? "Git 仓库" : "普通目录"}
                    </StatusBadge>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
