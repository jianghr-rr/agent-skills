import { execFile } from "node:child_process";
import { StudioError } from "@skill-studio/shared";

export interface SafeExecOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
  readonly maxBufferBytes?: number;
}

export interface SafeExecResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Safe subprocess executor enforcing argument arrays and explicit `shell: false` (Constitution IV).
 */
export function execFileSafe(
  command: string,
  args: readonly string[],
  options: SafeExecOptions = {},
): Promise<SafeExecResult> {
  if (typeof command !== "string" || command.trim().length === 0 || command.includes("\0")) {
    return Promise.reject(new StudioError("INVALID_ARGUMENT", "外部命令名称非法，拒绝执行子进程"));
  }
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string" || arg.includes("\0"))) {
    return Promise.reject(
      new StudioError("INVALID_ARGUMENT", "外部命令参数必须为不含空字节的字符串数组"),
    );
  }

  return new Promise<SafeExecResult>((resolve, reject) => {
    execFile(
      command,
      [...args],
      {
        cwd: options.cwd,
        env: options.env ?? process.env,
        timeout: options.timeoutMs ?? 30_000,
        maxBuffer: options.maxBufferBytes ?? 16 * 1024 * 1024,
        encoding: "utf8",
        shell: false,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({
            exitCode: 0,
            stdout: stdout ?? "",
            stderr: stderr ?? "",
          });
          return;
        }

        const errWithCode = error as NodeJS.ErrnoException & {
          code?: string | number;
          killed?: boolean;
        };

        if (typeof errWithCode.code === "number") {
          resolve({
            exitCode: errWithCode.code,
            stdout: stdout ?? "",
            stderr: stderr ?? "",
          });
          return;
        }

        if (errWithCode.code === "ENOENT") {
          reject(
            new StudioError("UPSTREAM_UNREACHABLE", `未找到系统命令: ${command}`, {
              cause: error,
            }),
          );
          return;
        }

        if (errWithCode.killed) {
          reject(
            new StudioError(
              "UPSTREAM_UNREACHABLE",
              `网络或命令执行超时（超过 ${Math.round((options.timeoutMs ?? 30_000) / 1000)} 秒）：请检查本机访问 GitHub 的网络/代理设置后重试`,
              { cause: error },
            ),
          );
          return;
        }

        reject(
          new StudioError("INTERNAL_ERROR", `命令执行失败 (${command}): ${error.message}`, {
            cause: error,
          }),
        );
      },
    );
  });
}
