import type { BackupManifest, RegisteredLibrary, StudioPreferences } from "@skill-studio/shared";
import { type FormEvent, type ReactElement, useCallback, useEffect, useState } from "react";
import { GitSyncPanel } from "../components/GitSyncPanel";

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

const cardStyle = {
  backgroundColor: "#ffffff",
  border: "1px solid #e2e8f0",
  borderRadius: 10,
  padding: 18,
  display: "flex",
  flexDirection: "column" as const,
  gap: 12,
};

const inputStyle = {
  padding: "7px 10px",
  borderRadius: 6,
  border: "1px solid #cbd5e1",
  fontSize: 13,
};

const btnStyle = {
  padding: "7px 12px",
  borderRadius: 6,
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
  cursor: "pointer",
  fontSize: 13,
};

export function SettingsView(props: SettingsViewProps): ReactElement {
  const { activeLibrary, libraries, onLibrariesChanged } = props;

  // Preferences state
  const [autoCheckIntervalHours, setAutoCheckIntervalHours] = useState<number>(6);
  const [snapshotRetentionCount, setSnapshotRetentionCount] = useState<number>(20);
  const [reviewThresholdDays, setReviewThresholdDays] = useState<number>(30);
  const [externalEditorCommand, setExternalEditorCommand] = useState<string>("");

  // Keychain GitHub PAT state (never echoes saved plaintext token)
  const [authStatus, setAuthStatus] = useState<GitHubAuthStatusView | null>(null);
  const [tokenInput, setTokenInput] = useState("");

  // Backup export & cross-machine restore wizard state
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
    setStatusMessage("已保存运行期检查周期、快照保留上限与回顾阈值偏好设置");
  }

  async function handleSaveKeychainToken(event: FormEvent): Promise<void> {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);
    const resp = await window.skillStudio.invoke("auth:saveKeychainToken", {
      token: tokenInput,
    });
    // Immediately wipe input state so token never lingers in DOM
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
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {errorMessage ? (
        <div
          role="alert"
          style={{
            padding: "10px 14px",
            borderRadius: 8,
            backgroundColor: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#b91c1c",
          }}
        >
          {errorMessage}
        </div>
      ) : null}

      {statusMessage ? (
        <output
          style={{
            display: "block",
            padding: "10px 14px",
            borderRadius: 8,
            backgroundColor: "#f0fdf4",
            border: "1px solid #bbf7d0",
            color: "#15803d",
          }}
        >
          {statusMessage}
        </output>
      ) : null}

      {/* 1. Offline Complete Backup Export & Cross-Machine Restore Wizard */}
      <section aria-label="离线完整备份与换机恢复" style={cardStyle}>
        <h2 style={{ margin: 0, fontSize: 16 }}>无凭据离线完整备份与换机恢复</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#475569" }}>
          备份包自动剥离 URL 内嵌认证凭据并执行敏感密钥阻断扫描，内置全文件 SHA-256
          校验清单；换机恢复默认不触碰宿主目录，须重新确认目标宿主后才建立启用链接。
        </p>

        <form
          aria-label="导出离线备份表单"
          onSubmit={(e) => void handleExportBackup(e)}
          style={{ display: "flex", gap: 8, alignItems: "center" }}
        >
          <input
            aria-label="备份包输出路径"
            placeholder="/path/to/my-skills.skillstudio-backup.tar.gz"
            value={exportPathInput}
            onChange={(e) => setExportPathInput(e.target.value)}
            disabled={!activeLibrary}
            style={{ ...inputStyle, flex: 1 }}
          />
          <button
            type="submit"
            disabled={!activeLibrary || exportPathInput.trim().length === 0}
            style={{
              ...btnStyle,
              backgroundColor: "#1d4ed8",
              color: "#ffffff",
              border: "none",
            }}
          >
            导出离线备份包
          </button>
        </form>

        {lastExportResult ? (
          <div style={{ fontSize: 12, color: "#15803d" }}>
            最近导出：{lastExportResult.archivePath}（零凭据扫描通过 · 资产{" "}
            {lastExportResult.manifest.assetCount} 项）
          </div>
        ) : null}

        <div
          style={{
            borderTop: "1px solid #e2e8f0",
            paddingTop: 12,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <strong style={{ fontSize: 14 }}>从离线备份包恢复（支持全新设备断网恢复）</strong>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8 }}>
            <input
              aria-label="待恢复备份包路径"
              placeholder="备份包 .skillstudio-backup.tar.gz 路径"
              value={restoreArchiveInput}
              onChange={(e) => {
                setRestoreArchiveInput(e.target.value);
                setRestorePlan(null);
              }}
              style={inputStyle}
            />
            <input
              aria-label="恢复目标资产库目录"
              placeholder="恢复到的本地资产库目录路径"
              value={restoreTargetDirInput}
              onChange={(e) => {
                setRestoreTargetDirInput(e.target.value);
                setRestorePlan(null);
              }}
              style={inputStyle}
            />
            <button
              type="button"
              disabled={!restoreArchiveInput.trim() || !restoreTargetDirInput.trim()}
              onClick={() => void requestRestorePlan(false)}
              style={btnStyle}
            >
              校验并预览恢复计划
            </button>
          </div>

          {restorePlan ? (
            <section
              aria-label="离线恢复确认面板"
              style={{
                padding: 14,
                borderRadius: 8,
                backgroundColor: "#f8fafc",
                border: "1px solid #cbd5e1",
                display: "flex",
                flexDirection: "column",
                gap: 8,
                fontSize: 13,
              }}
            >
              <div>
                <strong>SHA-256 完整性校验通过：</strong>
                待恢复资产 {restorePlan.targetAssetIds.length} 项 → 目标目录{" "}
                {restorePlan.targetLibraryDir}
              </div>

              {restorePlan.previousEnablements.length > 0 ? (
                <div>
                  <div>
                    原设备曾启用宿主参考（共 {restorePlan.previousEnablements.length} 条）：
                    {restorePlan.previousEnablements
                      .map((h) => `${h.skillName}@${h.hostId}(${h.scope})`)
                      .join(", ")}
                  </div>
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      marginTop: 6,
                      fontWeight: 500,
                    }}
                  >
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

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  onClick={() => void handleConfirmExecuteRestore()}
                  style={{
                    ...btnStyle,
                    backgroundColor: "#0f766e",
                    color: "#ffffff",
                    border: "none",
                  }}
                >
                  确认执行离线恢复
                </button>
                <button type="button" onClick={() => setRestorePlan(null)} style={btnStyle}>
                  取消
                </button>
              </div>
            </section>
          ) : null}
        </div>
      </section>

      {/* 2. System Keychain GitHub Token Status (Never echoes plaintext token) */}
      <section aria-label="GitHub 认证与系统钥匙串" style={cardStyle}>
        <h2 style={{ margin: 0, fontSize: 16 }}>GitHub 访问认证（系统钥匙串零落盘保护）</h2>
        {authStatus ? (
          <div style={{ fontSize: 13, color: "#334155" }}>
            当前生效认证方式：<strong>{authStatus.activeMethod}</strong> · 凭据提供者：
            {authStatus.keychainProvider} · 钥匙串已存令牌：
            <strong>{authStatus.hasKeychainToken ? "已配置（不回显明文）" : "未配置"}</strong>
          </div>
        ) : null}

        <form
          onSubmit={(e) => void handleSaveKeychainToken(e)}
          style={{ display: "flex", gap: 8, alignItems: "center" }}
        >
          <input
            aria-label="GitHub 个人访问令牌"
            type="password"
            autoComplete="off"
            placeholder="输入新 GitHub PAT（仅写入系统安全凭据库，绝不回显或写入备份）"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            style={{ ...inputStyle, flex: 1 }}
          />
          <button type="submit" disabled={!tokenInput.trim()} style={btnStyle}>
            保存令牌至钥匙串
          </button>
          {authStatus?.hasKeychainToken ? (
            <button type="button" onClick={() => void handleClearKeychainToken()} style={btnStyle}>
              清除钥匙串令牌
            </button>
          ) : null}
        </form>
      </section>

      {/* 3. Runtime Check Interval, Snapshot Retention & Review Threshold Preferences */}
      <section aria-label="运行期偏好配置" style={cardStyle}>
        <h2 style={{ margin: 0, fontSize: 16 }}>检查周期、快照保留与回顾阈值偏好</h2>
        <form
          onSubmit={(e) => void handleSavePreferences(e)}
          style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, fontSize: 13 }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span>运行期异步检查周期（退出应用零后台驻留）</span>
            <select
              aria-label="运行期异步检查周期"
              value={String(autoCheckIntervalHours)}
              onChange={(e) => setAutoCheckIntervalHours(Number(e.target.value))}
              style={inputStyle}
            >
              <option value="0">仅手动检查</option>
              <option value="1">每 1 小时</option>
              <option value="6">每 6 小时（默认）</option>
              <option value="24">每 24 小时</option>
            </select>
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span>未引用历史稳定快照保留上限（当前生效快照永久保留）</span>
            <input
              aria-label="历史稳定快照保留上限"
              type="number"
              min={1}
              max={500}
              value={snapshotRetentionCount}
              onChange={(e) => setSnapshotRetentionCount(Number(e.target.value))}
              style={inputStyle}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span>定期回顾提醒天数阈值</span>
            <input
              aria-label="定期回顾提醒天数阈值"
              type="number"
              min={0}
              max={3650}
              value={reviewThresholdDays}
              onChange={(e) => setReviewThresholdDays(Number(e.target.value))}
              style={inputStyle}
            />
          </label>

          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span>外部编辑器可执行命令（参数数组安全调用）</span>
            <input
              aria-label="外部编辑器命令"
              type="text"
              placeholder="例如：code 或 cursor"
              value={externalEditorCommand}
              onChange={(e) => setExternalEditorCommand(e.target.value)}
              style={inputStyle}
            />
          </label>

          <div>
            <button
              type="submit"
              style={{
                ...btnStyle,
                backgroundColor: "#1d4ed8",
                color: "#ffffff",
                border: "none",
              }}
            >
              保存偏好配置
            </button>
          </div>
        </form>
      </section>

      {/* 4. Optional Controlled Git Sync Helper */}
      <GitSyncPanel activeLibrary={activeLibrary} onGitMutated={onLibrariesChanged} />

      {/* 5. Registered Libraries Summary */}
      <section aria-label="已登记本地资产库列表" style={cardStyle}>
        <h2 style={{ margin: 0, fontSize: 16 }}>已登记本地资产库（共 {libraries.length} 个）</h2>
        {libraries.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>尚未登记本地资产库。</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {libraries.map((lib) => (
              <li key={lib.libraryId} style={{ marginBottom: 4 }}>
                <strong>{lib.displayName}</strong> — {lib.rootPath}（
                {lib.isActive ? "当前活动库" : "非活动已登记库"} ·{" "}
                {lib.isGitRepo ? "Git 仓库" : "普通目录"}）
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
