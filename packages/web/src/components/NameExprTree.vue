<script setup lang="ts">
  import type { NameExprTraceNode } from '@gt6tg/core';
  import { NTag } from 'naive-ui';

  defineProps<{
    node: NameExprTraceNode;
    depth?: number;
  }>();

  function kindTagType(kind: NameExprTraceNode['kind']): 'info' | 'success' | 'warning' | 'default' {
    if (kind === 'override') return 'warning';
    if (kind === 'format') return 'info';
    if (kind === 'material') return 'success';
    return 'default';
  }
</script>

<template>
  <div class="ast-node" :style="{ marginLeft: `${(depth ?? 0) * 16}px` }">
    <div class="ast-node-head">
      <n-tag size="small" :type="kindTagType(node.kind)">{{ node.kind }}</n-tag>
      <span v-if="node.qualifier" class="ast-meta">domain={{ node.qualifier }}</span>
      <span v-if="node.slot" class="ast-meta">slot=.{{ node.slot }}</span>
      <span v-if="node.template" class="ast-code">{{ node.template }}</span>
      <span class="ast-arrow">→</span>
      <strong class="ast-result">{{ node.resolvedValue ?? '∅' }}</strong>
      <n-tag v-if="node.usedFallback" size="tiny" type="warning">fallback</n-tag>
    </div>

    <div v-if="node.triedKeys.length > 0" class="ast-attempts">
      <n-tag
        v-for="(attempt, index) in node.triedKeys"
        :key="`${attempt.key}-${index}`"
        size="tiny"
        :type="attempt.hit ? 'success' : 'default'"
        :bordered="true"
      >
        {{ attempt.hit ? '✓' : '×' }} {{ attempt.key }}{{ attempt.value ? ` = ${attempt.value}` : '' }}
      </n-tag>
    </div>

    <template v-if="node.children && node.children.length > 0">
      <NameExprTree v-for="(child, index) in node.children" :key="index" :node="child" :depth="(depth ?? 0) + 1" />
    </template>
  </div>
</template>
