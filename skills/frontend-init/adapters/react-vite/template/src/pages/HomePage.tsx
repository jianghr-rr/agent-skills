import { SampleCard } from "../features/sample/index.js";

export function HomePage() {
  return (
    <main style={{ maxWidth: 720, margin: "40px auto", padding: "0 16px" }}>
      <h1>__APP_NAME__</h1>
      <SampleCard />
    </main>
  );
}
