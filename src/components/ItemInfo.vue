<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';
import RichText from './RichText.vue';

const props = defineProps({
  item: { type: Object, required: true },
  anchor: { type: Object, default: null },
});
const emit = defineEmits(['close']);

const MARGIN = 12;
const GAP = 8;

const panel = ref(null);
const pos = ref({ left: '0px', top: '0px' });
const ready = ref(false);

function place() {
  const el = panel.value;
  const target = props.anchor;
  if (!el || !target || !target.isConnected) {
    emit('close');
    return;
  }
  const rect = target.getBoundingClientRect();
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;

  let left = rect.left;
  if (left + width > vw - MARGIN) left = rect.right - width;
  if (left < MARGIN) left = MARGIN;

  let top = rect.bottom + GAP;
  if (top + height > vh - MARGIN) {
    const above = rect.top - height - GAP;
    top = above >= MARGIN ? above : Math.max(MARGIN, vh - height - MARGIN);
  }

  pos.value = { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` };
  ready.value = true;
}

function onPointerDown(event) {
  if (panel.value && panel.value.contains(event.target)) return;
  if (props.anchor && props.anchor.contains(event.target)) return;
  emit('close');
}

function onKeydown(event) {
  if (event.key === 'Escape') emit('close');
}

onMounted(() => {
  place();
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeydown);
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown, true);
  document.removeEventListener('keydown', onKeydown);
  window.removeEventListener('scroll', place, true);
  window.removeEventListener('resize', place);
});
</script>

<template>
  <Teleport to="body">
    <div ref="panel" class="info-pop" :class="{ ready }" :style="pos">
      <div class="info-head">
        <span class="info-name">{{ item.name }}</span>
        <button class="mini" @click="emit('close')">关闭</button>
      </div>
      <div class="info-body">
        <div class="info-label">效果</div>
        <div class="info-text">
          <RichText v-if="item.effect && item.effect.length" :segments="item.effect" :item-id="item.id" field="effect" />
          <span v-else class="dash">—</span>
        </div>
        <div class="info-label">备注</div>
        <div class="info-text">
          <ul v-if="item.tags && item.tags.length" class="tag-list">
            <li v-for="tag in item.tags" :key="tag">{{ tag }}</li>
          </ul>
          <span v-else class="dash">—</span>
        </div>
      </div>
    </div>
  </Teleport>
</template>
