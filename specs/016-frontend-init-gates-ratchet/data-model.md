# Data Model: Feature `016-frontend-init-gates-ratchet`

## `PolicyBoundaries`（`engineering/policy.json#boundaries`）
- `layerOrder`: `string[]`（默认 `["app", "pages", "features", "shared"]`）
- `serverLayer`: `string`（默认 `"server"`）
- `entryMode`: `"barrel" | "direct"`（默认 `"barrel"`）
- `sourceRoot`: `string | undefined`（可选，默认优先 `"src"`，无 `src/` 时自动回退 `"."`）
- `layerAliases`: `Record<string, string> | undefined`（如 `{ components: "shared", lib: "shared" }`）
- `serverEntryPatterns`: `string[]`（默认 `["app/api/"]`）
- `generatedModules`: `string[]`（可选，如 `["routeTree.gen"]`）

## `BundleBaseline`（`engineering/bundle-baseline.json`）
- `schemaVersion`: `"1.0.0"`
- `mode`: `"routes" | "spa" | "ssr-client"`
- `slackBytes`: `number`（默认 `1024`）
- `routes?`: `Record<string, { initialJsGzipBytes: number; initialCssGzipBytes: number; maxChunkGzipBytes: number }>`
- `totals?`: `{ initialJsGzipBytes: number; initialCssGzipBytes: number }`
