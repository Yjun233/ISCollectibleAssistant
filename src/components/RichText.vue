<script setup>
import { computed } from 'vue';
import { isFuzzyRevealed, toggleFuzzy } from '../lib/store.js';
import { clearGlobalFuzzy } from '../lib/prefs.js';

const props = defineProps({
  segments: { type: Array, default: () => [] },
  itemId: { type: String, required: true },
  field: { type: String, required: true },
  colorNumbers: { type: Boolean, default: false },
});

const parts = computed(() => {
  const result = [];
  props.segments.forEach((segment, index) => {
    if (segment.fuzzy) {
      result.push({
        kind: 'fuzzy',
        text: segment.text,
        key: `${props.itemId}:${props.field}:${index}`,
        token: `f${index}`,
      });
      return;
    }
    if (props.colorNumbers) {
      const pieces = segment.text.split(/(\d+)/);
      pieces.forEach((piece, pieceIndex) => {
        if (!piece) return;
        result.push({
          kind: /^\d+$/.test(piece) ? 'num' : 'text',
          text: piece,
          key: `${props.itemId}:${props.field}:${index}:${pieceIndex}`,
          token: `t${index}-${pieceIndex}`,
        });
      });
      return;
    }
    result.push({
      kind: 'text',
      text: segment.text,
      key: `${props.itemId}:${props.field}:${index}`,
      token: `t${index}`,
    });
  });
  return result;
});

function onFuzzyClick(key) {
  clearGlobalFuzzy();
  toggleFuzzy(key);
}
</script>

<template>
  <span v-if="!parts.length" class="dash">—</span>
  <span v-else class="rich">
    <template v-for="part in parts" :key="part.token">
      <span
        v-if="part.kind === 'fuzzy'"
        class="fuzzy"
        :class="{ revealed: isFuzzyRevealed(part.key) }"
        :title="isFuzzyRevealed(part.key) ? '点击隐藏' : '点击显示'"
        @click="onFuzzyClick(part.key)"
        >{{ part.text }}</span
      >
      <span v-else-if="part.kind === 'num'" class="num">{{ part.text }}</span>
      <template v-else>{{ part.text }}</template>
    </template>
  </span>
</template>
