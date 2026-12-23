export function GET(): Response {
  return Response.json(
    {
      name: "__APP_NAME__",
      version: process.env.npm_package_version ?? "0.1.0",
    },
    {
      status: 200,
      headers: { "cache-control": "no-store" },
    },
  );
}
