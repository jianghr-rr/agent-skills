export interface ApiEnvelope<T> {
  code: string;
  message: string;
  data: T;
  timestamp: string;
}

export interface PingPayload {
  pong: true;
  echo: string;
}

export function validateEchoInput(
  rawEcho: string | null,
): { ok: true; echo: string } | { ok: false; code: "VALIDATION_ERROR"; message: string } {
  const echo = (rawEcho ?? "ping").trim();
  if (echo.length === 0) {
    return { ok: false, code: "VALIDATION_ERROR", message: "echo 参数不能为空" };
  }
  if (echo.length > 64) {
    return { ok: false, code: "VALIDATION_ERROR", message: "echo 参数长度不能超过 64 个字符" };
  }
  return { ok: true, echo };
}
