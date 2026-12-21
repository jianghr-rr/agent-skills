import { type ApiEnvelope, type PingPayload, validateEchoInput } from "@/shared/contracts";

function resolveTraceId(request: Request): string {
  const incoming = request.headers.get("x-trace-id")?.trim();
  if (incoming) return incoming;
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `trace-${Date.now()}`;
}

export function GET(request: Request): Response {
  const traceId = resolveTraceId(request);
  const url = new URL(request.url);
  const validated = validateEchoInput(url.searchParams.get("echo"));

  if (!validated.ok) {
    const body: ApiEnvelope<null> = {
      code: validated.code,
      message: validated.message,
      data: null,
      timestamp: new Date().toISOString(),
    };
    return Response.json(body, {
      status: 400,
      headers: { "x-trace-id": traceId, "cache-control": "no-store" },
    });
  }

  const body: ApiEnvelope<PingPayload> = {
    code: "OK",
    message: "ok",
    data: { pong: true, echo: validated.echo },
    timestamp: new Date().toISOString(),
  };
  return Response.json(body, {
    status: 200,
    headers: { "x-trace-id": traceId, "cache-control": "no-store" },
  });
}
