<script setup lang="ts">
import { onBeforeUnmount, onErrorCaptured, onMounted, ref } from "vue";
import { type ThemeMode, applyTheme, readStoredTheme } from "./app/theme";
import HomePage from "./pages/HomePage.vue";
import NotFoundPage from "./pages/NotFoundPage.vue";
import { recordLocalEvent } from "./shared/observability";
import "./shared/theme.css";

function normalizePathname(raw: string): string {
  const clean = raw.split(/[?#]/)[0] ?? "/";
  return clean === "" ? "/" : clean;
}

const theme = ref<ThemeMode>(readStoredTheme());
const pathname = ref<string>(normalizePathname(window.location.pathname));
const hasRenderError = ref(false);

function toggleTheme() {
  theme.value = theme.value === "light" ? "dark" : "light";
  applyTheme(theme.value);
}

function navigateHome() {
  window.history.pushState({}, "", "/");
  pathname.value = "/";
  hasRenderError.value = false;
}

function onPopState() {
  pathname.value = normalizePathname(window.location.pathname);
}

function onRejection() {
  recordLocalEvent({ eventType: "unhandled-rejection", status: "caught" });
}

onErrorCaptured(() => {
  hasRenderError.value = true;
  recordLocalEvent({ eventType: "render-error", status: "caught" });
  return false;
});

onMounted(() => {
  applyTheme(theme.value);
  window.addEventListener("popstate", onPopState);
  window.addEventListener("unhandledrejection", onRejection);
});

onBeforeUnmount(() => {
  window.removeEventListener("popstate", onPopState);
  window.removeEventListener("unhandledrejection", onRejection);
});
</script>

<template>
  <main
    v-if="hasRenderError"
    role="alert"
    style="max-width: 720px; margin: 40px auto; padding: 0 16px"
  >
    <h1>页面渲染异常</h1>
    <p style="color: var(--fi-muted)">已记录本地脱敏事件，可尝试恢复当前视图。</p>
    <button type="button" @click="navigateHome">重新加载视图</button>
  </main>
  <template v-else>
    <header
      style="
        display: flex;
        justify-content: space-between;
        align-items: center;
        max-width: 720px;
        margin: 0 auto;
        padding: 16px 16px 0;
      "
    >
      <a
        href="/"
        style="color: var(--fi-text); font-weight: 600; text-decoration: none"
        @click.prevent="navigateHome"
      >
        __APP_NAME__
      </a>
      <button
        type="button"
        aria-label="切换明暗主题"
        style="
          background: var(--fi-surface);
          color: var(--fi-text);
          border: 1px solid var(--fi-border);
          border-radius: 6px;
          padding: 6px 12px;
        "
        @click="toggleTheme"
      >
        主题：{{ theme === "light" ? "浅色" : "深色" }}
      </button>
    </header>
    <HomePage v-if="pathname === '/'" />
    <NotFoundPage v-else @navigate-home="navigateHome" />
  </template>
</template>
