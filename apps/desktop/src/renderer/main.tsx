import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/studio.css";
import { App } from "./App";
import { initStudioThemeOnBoot } from "./theme/useStudioTheme";

initStudioThemeOnBoot();

const container = document.getElementById("root");
if (!container) {
  throw new Error("Missing #root mount element");
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
