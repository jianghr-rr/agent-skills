import {
  type CliJsonEnvelope,
  CliJsonEnvelopeSchema,
  type LibraryId,
  type StudioErrorPayload,
} from "@skill-studio/shared";

export interface CliOutputSink {
  stdout(text: string): void;
  stderr(text: string): void;
}

export function createCliEnvelope<T>(input: {
  ok: boolean;
  command: string;
  dryRun: boolean;
  activeLibraryId: LibraryId | null;
  data: T;
  warnings?: readonly string[];
  errors?: readonly StudioErrorPayload[];
}): CliJsonEnvelope<T> {
  const envelope = {
    ok: input.ok,
    command: input.command,
    dryRun: input.dryRun,
    activeLibraryId: input.activeLibraryId,
    data: input.data,
    warnings: [...(input.warnings ?? [])],
    errors: [...(input.errors ?? [])],
  };
  CliJsonEnvelopeSchema.parse(envelope);
  return envelope;
}

export function formatHumanTable(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  if (rows.length === 0) {
    return `${headers.join("  ")}\n(无记录)`;
  }

  const colWidths = headers.map((header, idx) => {
    let maxLen = header.length;
    for (const row of rows) {
      const cell = row[idx] ?? "";
      if (cell.length > maxLen) {
        maxLen = cell.length;
      }
    }
    return maxLen;
  });

  const renderRow = (cells: readonly string[]): string =>
    cells
      .map((cell, idx) => {
        const isLast = idx === cells.length - 1;
        return isLast ? cell : cell.padEnd(colWidths[idx] ?? cell.length, " ");
      })
      .join("  ");

  const separator = colWidths.map((w) => "-".repeat(w)).join("  ");
  const lines = [renderRow(headers), separator, ...rows.map(renderRow)];
  return lines.join("\n");
}

export function emitCliSuccess<T>(
  sink: CliOutputSink,
  options: {
    json: boolean;
    command: string;
    dryRun: boolean;
    activeLibraryId: LibraryId | null;
    data: T;
    humanText: string;
    warnings?: readonly string[];
  },
): void {
  if (options.json) {
    const envelope = createCliEnvelope({
      ok: true,
      command: options.command,
      dryRun: options.dryRun,
      activeLibraryId: options.activeLibraryId,
      data: options.data,
      warnings: options.warnings,
    });
    sink.stdout(`${JSON.stringify(envelope, null, 2)}\n`);
    return;
  }

  const lines: string[] = [];
  if (options.dryRun) {
    lines.push("[DRY-RUN 预览 · 零状态写入]");
  }
  if (options.humanText.trim().length > 0) {
    lines.push(options.humanText.trimEnd());
  }
  for (const warning of options.warnings ?? []) {
    lines.push(`警告: ${warning}`);
  }
  sink.stdout(`${lines.join("\n")}\n`);
}

export function emitCliError(
  sink: CliOutputSink,
  options: {
    json: boolean;
    command: string;
    dryRun: boolean;
    activeLibraryId: LibraryId | null;
    error: StudioErrorPayload;
    warnings?: readonly string[];
    data?: unknown;
  },
): void {
  if (options.json) {
    const envelope = createCliEnvelope({
      ok: false,
      command: options.command,
      dryRun: options.dryRun,
      activeLibraryId: options.activeLibraryId,
      data: options.data ?? null,
      warnings: options.warnings,
      errors: [options.error],
    });
    sink.stdout(`${JSON.stringify(envelope, null, 2)}\n`);
    sink.stderr(`[${options.error.code}] ${options.error.message}\n`);
    return;
  }

  for (const warning of options.warnings ?? []) {
    sink.stderr(`警告: ${warning}\n`);
  }
  sink.stderr(`错误 [${options.error.code}]: ${options.error.message}\n`);
}
