<script setup>
import { computed } from 'vue';
import RichText from './RichText.vue';
import { cycleAcquired, getAcquired, getProgress, isUnlocked, setProgress, toggleUnlock } from '../lib/store.js';

const props = defineProps({
  item: { type: Object, required: true },
  multi: { type: Boolean, default: false },
  rarityLabel: { type: String, default: '稀有度' },
});

const ACQUIRED_LABELS = ['否', '是', 'α', 'β', 'γ'];

const unlocked = computed(() => isUnlocked(props.item.id));
const acquired = computed(() => getAcquired(props.item.id));
const acquiredLabel = computed(() => ACQUIRED_LABELS[acquired.value]);
const hasProgress = computed(() => getProgress(props.item.id) !== null);
const progressText = computed(() => {
  const value = getProgress(props.item.id);
  return value === null ? '' : String(value);
});

function toggle() {
  toggleUnlock(props.item.id);
}

function cycle() {
  cycleAcquired(props.item.id, props.multi);
}

function onBlur(event) {
  const raw = event.target.value.trim();
  if (raw === '') {
    setProgress(props.item.id, null);
    event.target.value = '';
    return;
  }
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    event.target.value = progressText.value;
    return;
  }
  const value = Number(raw);
  setProgress(props.item.id, value);
  event.target.value = String(value);
}
</script>

<template>
  <div class="row" :class="{ active: acquired !== 0 }">
    <div class="cell seq" data-label="序号">{{ item.seq || '—' }}</div>
    <div class="cell name">{{ item.name }}</div>
    <div class="cell rarity" :data-label="rarityLabel">{{ item.rarity }}</div>
    <div class="cell unlock" data-label="解锁">
      <button class="toggle" :class="{ on: unlocked }" @click="toggle">{{ unlocked ? '是' : '否' }}</button>
    </div>
    <div class="cell acq" data-label="获得">
      <button class="toggle" :class="{ on: acquired !== 0 }" @click="cycle">{{ acquiredLabel }}</button>
    </div>
    <div class="cell progress" data-label="进度">
      <input
        type="text"
        inputmode="numeric"
        autocomplete="off"
        placeholder="—"
        :value="progressText"
        :disabled="acquired !== 0"
        :title="acquired !== 0 ? '获得状态不是「否」时不记录进度' : hasProgress ? '' : '未记录'"
        @blur="onBlur"
        @keydown.enter="$event.target.blur()"
      />
    </div>
    <div class="cell unlock" data-label="解锁条件">
      <RichText :segments="item.unlock" :item-id="item.id" field="unlock" color-numbers />
    </div>
    <div class="cell acquire" data-label="获取方式">
      <RichText :segments="item.acquire" :item-id="item.id" field="acquire" />
    </div>
  </div>
</template>
