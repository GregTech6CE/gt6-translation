<script setup lang="ts">
  import type { NameExprTraceNode } from '@gt6tg/core';

  defineProps<{
    node: NameExprTraceNode;
    depth?: number;
  }>();

  function kindBadgeClass(kind: NameExprTraceNode['kind']): string {
    if (kind === 'override') return 'badge badge-warning';
    if (kind === 'format') return 'badge badge-info';
    if (kind === 'material') return 'badge badge-success';
    return 'badge';
  }
</script>

<template>
  <div class="ast-node" :style="{ marginLeft: `${(depth ?? 0) * 16}px` }">
    <div class="ast-node-head">
      <span :class="kindBadgeClass(node.kind)">{{ node.kind }}</span>
      <span v-if="node.qualifier" class="ast-meta">domain={{ node.qualifier }}</span>
      <span v-if="node.slot" class="ast-meta">slot=.{{ node.slot }}</span>
      <span v-if="node.template" class="ast-code">{{ node.template }}</span>
      <span class="ast-arrow">→</span>
      <strong class="ast-result">{{ node.resolvedValue ?? '∅' }}</strong>
      <span v-if="node.usedFallback" class="badge badge-warning">fallback</span>
    </div>

    <div v-if="node.triedKeys.length > 0" class="ast-attempts">
      <span
        v-for="(attempt, index) in node.triedKeys"
        :key="`${attempt.key}-${index}`"
        class="badge"
        :class="attempt.hit ? 'badge-success' : ''"
      >
        {{ attempt.hit ? '✓' : '×' }} {{ attempt.key }}{{ attempt.value ? ` = ${attempt.value}` : '' }}
      </span>
    </div>

    <template v-if="node.children && node.children.length > 0">
      <NameExprTree v-for="(child, index) in node.children" :key="index" :node="child" :depth="(depth ?? 0) + 1" />
    </template>
  </div>
</template>
