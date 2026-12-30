import { handleAssetCommand } from "./commands/asset.js";
import { handleAssistantCommand } from "./commands/assistant.js";
import { handleAuditCommand } from "./commands/audit.js";
import { handleBackupCommand } from "./commands/backup.js";
import { handleCollectCommand } from "./commands/collect.js";
import { handleCutoverPlanCommand } from "./commands/cutover-plan.js";
import { handleDoctorCommand } from "./commands/doctor.js";
import {
  handleDisableCommand,
  handleEnableCommand,
  handleProjectCommand,
} from "./commands/enablement.js";
import { handleExternalCommand } from "./commands/external.js";
import { handleGitCommand } from "./commands/git.js";
import { handleLibraryCommand } from "./commands/library.js";
import { handlePresetCommand } from "./commands/preset.js";
import { handleRollbackCommand } from "./commands/rollback.js";
import { handleScanCommand } from "./commands/scan.js";
import { handleShareCommand } from "./commands/share.js";
import { handleSnapshotCommand } from "./commands/snapshot.js";
import { handleSourceCommand } from "./commands/source.js";
import { handleUpdateCommand } from "./commands/update.js";
import { handleWorkflowCommand } from "./commands/workflow.js";
import { registerCliTopCommand } from "./runner.js";

registerCliTopCommand("library", handleLibraryCommand);
registerCliTopCommand("scan", handleScanCommand);
registerCliTopCommand("audit", handleAuditCommand);
registerCliTopCommand("asset", handleAssetCommand);
registerCliTopCommand("source", handleSourceCommand);
registerCliTopCommand("collect", handleCollectCommand);
registerCliTopCommand("project", handleProjectCommand);
registerCliTopCommand("enable", handleEnableCommand);
registerCliTopCommand("disable", handleDisableCommand);
registerCliTopCommand("preset", handlePresetCommand);
registerCliTopCommand("share", handleShareCommand);
registerCliTopCommand("assistant", handleAssistantCommand);
registerCliTopCommand("update", handleUpdateCommand);
registerCliTopCommand("rollback", handleRollbackCommand);
registerCliTopCommand("snapshot", handleSnapshotCommand);
registerCliTopCommand("external", handleExternalCommand);
registerCliTopCommand("doctor", handleDoctorCommand);
registerCliTopCommand("backup", handleBackupCommand);
registerCliTopCommand("workflow", handleWorkflowCommand);
registerCliTopCommand("git", handleGitCommand);
registerCliTopCommand("cutover-plan", handleCutoverPlanCommand);

export * from "./commands/asset.js";
export * from "./commands/assistant.js";
export * from "./commands/audit.js";
export * from "./commands/backup.js";
export * from "./commands/collect.js";
export * from "./commands/cutover-plan.js";
export * from "./commands/doctor.js";
export * from "./commands/enablement.js";
export * from "./commands/external.js";
export * from "./commands/git.js";
export * from "./commands/library.js";
export * from "./commands/preset.js";
export * from "./commands/rollback.js";
export * from "./commands/scan.js";
export * from "./commands/share.js";
export * from "./commands/snapshot.js";
export * from "./commands/source.js";
export * from "./commands/update.js";
export * from "./commands/workflow.js";
export * from "./formatters/output.js";
export * from "./runner.js";
