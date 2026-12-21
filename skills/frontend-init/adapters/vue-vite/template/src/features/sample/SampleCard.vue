<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { createLatestRequestTracker } from "../../shared/request";
import { loadLocalSample, type SampleDataset } from "../../shared/sample-data";

const status = ref<"loading" | "ready" | "error">("loading");
const dataset = ref<SampleDataset | null>(null);
const errorMessage = ref("");
const tracker = createLatestRequestTracker();
let activeController: AbortController | null = null;

async function runLoad(shouldFail: boolean) {
  activeController?.abort();
  activeController = new AbortController();
  const id = tracker.next();
  status.value = "loading";
  errorMessage.value = "";

  try {
    const data = await loadLocalSample({ shouldFail, signal: activeController.signal });
    if (!tracker.isLatest(id)) return;
    dataset.value = data;
    status.value = "ready";
  } catch (error) {
    if (!tracker.isLatest(id)) return;
    errorMessage.value = error instanceof Error ? error.message : String(error);
    status.value = "error";
  }
}

onMounted(() => {
  void runLoad(false);
});

onBeforeUnmount(() => {
  activeController?.abort();
});
</script>

<template>
  <section aria-label="本地示例数据" style="border: 1px solid var(--fi-border); padding: 16px">
    <p style="color: var(--fi-muted); margin-top: 0">数据来源：本地示例（无需后端）</p>
    <p v-if="status === 'loading'" role="status">加载中...</p>
    <div v-else-if="status === 'error'" role="alert">
      <p style="color: var(--fi-danger)">{{ errorMessage }}</p>
      <button type="button" @click="runLoad(false)">重试加载</button>
    </div>
    <div v-else-if="status === 'ready' && dataset">
      <ul>
        <li v-for="item in dataset.items" :key="item.id">
          {{ item.label }}（{{ item.status }}）
        </li>
      </ul>
      <button type="button" @click="runLoad(true)">模拟异常</button>
    </div>
  </section>
</template>
