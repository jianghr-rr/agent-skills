<script setup lang="ts">
const emit = defineEmits<{ (e: "navigate-home"): void }>();
</script>

<template>
  <main style="max-width: 720px; margin: 40px auto; padding: 0 16px">
    <h1>页面不存在（404）</h1>
    <a href="/" @click.prevent="emit('navigate-home')">返回首页</a>
  </main>
</template>
