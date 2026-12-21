export type BrowserEventType =
  "render-error" | "unhandled-rejection" | "asset-error" | "request-error" | "web-vital";

export interface BrowserTelemetryEvent {
  release: string;
  env: string;
  eventType: BrowserEventType;
  routeTemplate: string;
  durationMs?: number;
  status?: string;
  traceId?: string;
  visitNonce: string;
}

const MAX_BUFFERED_EVENTS = 50;
const buffer: BrowserTelemetryEvent[] = [];

const visitNonce = (() => {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `visit-${Math.random().toString(36).slice(2, 10)}`;
})();

/**
 * Strips query strings, hashes, and dynamic path segments so telemetry never captures PII.
 */
export function sanitizeRouteTemplate(rawPath: string): string {
  const pathOnly = rawPath.split(/[?#]/)[0] ?? "/";
  if (!pathOnly || pathOnly === "/") return "/";
  return pathOnly.replaceAll(/\/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "/:id").replaceAll(/\/\d+/g, "/:id");
}

/**
 * Records a privacy-safe local event. Sink errors never interrupt user interaction.
 */
export function recordLocalEvent(
  input: Omit<BrowserTelemetryEvent, "release" | "env" | "visitNonce" | "routeTemplate"> & {
    rawPath?: string;
    release?: string;
    env?: string;
  },
): BrowserTelemetryEvent | null {
  try {
    const event: BrowserTelemetryEvent = {
      release: input.release ?? "0.0.0-local",
      env: input.env ?? "local",
      eventType: input.eventType,
      routeTemplate: sanitizeRouteTemplate(
        input.rawPath ?? (typeof window !== "undefined" ? window.location.pathname : "/"),
      ),
      visitNonce,
      ...(typeof input.durationMs === "number" ? { durationMs: input.durationMs } : {}),
      ...(input.status ? { status: input.status } : {}),
      ...(input.traceId ? { traceId: input.traceId } : {}),
    };
    buffer.push(event);
    if (buffer.length > MAX_BUFFERED_EVENTS) {
      buffer.shift();
    }
    return event;
  } catch {
    return null;
  }
}

export function getBufferedLocalEvents(): readonly BrowserTelemetryEvent[] {
  return [...buffer];
}

export function clearBufferedLocalEvents(): void {
  buffer.length = 0;
}
