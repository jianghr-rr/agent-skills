export function GET(): Response {
  return Response.json(
    {
      status: "ok",
      app: "__APP_NAME__",
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { "cache-control": "no-store" },
    },
  );
}
