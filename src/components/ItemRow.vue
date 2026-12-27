<script setup>
import { computed } from 'vue';
import RichText from './RichText.vue';
import { canEditProgress, cycleAcquired, getAcquired, getProgress, isFixedUnlocked, isUnlocked, setProgress, toggleUnlock } from '../lib/store.js';

const props = defineProps({
  item: { type: Object, required: true },
  multi: { type: Boolean, default: false },
  rarityLabel: { type: String, default: '稀有度' },
});

const emit = defineEmits(['info']);

const ACQUIRED_LABELS = ['未获得', '已获得', 'α', 'β', 'γ'];
const RARITY_CLASSES = {
  低: 'r-low',
  中: 'r-mid',
  高: 'r-high',
  衡钱: 'c-heng',
  花钱: 'c-hua',
  厉钱: 'c-li',
};

const unlocked = computed(() => isUnlocked(props.item.id));
const fixedUnlock = computed(() => isFixedUnlocked(props.item.id));
const acquired = computed(() => getAcquired(props.item.id));
const acquiredLabel = computed(() => ACQUIRED_LABELS[acquired.value]);
const rarityClass = computed(() => RARITY_CLASSES[props.item.rarity] || '');
const hasProgress = computed(() => getProgress(props.item.id) !== null);
const progressEditable = computed(() => canEditProgress(props.item.id));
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
  <tr class="item">
    <td class="cell seq" data-label="序号">{{ item.seq || '—' }}</td>
    <td class="cell name">{{ item.name }}</td>
    <td class="cell rarity" :class="rarityClass" :data-label="rarityLabel">{{ item.rarity }}</td>
    <td class="cell unlock-state" data-label="是否解锁">
      <button
        class="toggle"
        :class="{ on: unlocked, fixed: fixedUnlock }"
        :disabled="fixedUnlock"
        :title="fixedUnlock ? '无解锁条件，固定为已解锁' : ''"
        @click="toggle"
      >
        {{ unlocked ? '已解锁' : '未解锁' }}
      </button>
    </td>
    <td class="cell acq" :class="{ multi }" data-label="是否获得">
      <button class="toggle" :class="[{ on: acquired !== 0 }, multi ? `lv-${acquired}` : '']" @click="cycle">
        {{ acquiredLabel }}
      </button>
    </td>
    <td class="cell progress" data-label="进度">
      <input
        type="text"
        inputmode="numeric"
        autocomplete="off"
        placeholder="—"
        :value="progressText"
        :disabled="!progressEditable"
        :title="progressEditable ? (hasProgress ? '' : '未记录') : fixedUnlock ? '无解锁条件，固定为已解锁，不记录进度' : '仅在「未解锁 且 未获得」时记录进度'"
        @blur="onBlur"
        @keydown.enter="$event.target.blur()"
      />
    </td>
    <td
      class="cell unlock"
      :class="{ dim: unlocked }"
      :tabindex="unlocked ? -1 : null"
      data-label="解锁条件"
    >
      <RichText :segments="item.unlock" :item-id="item.id" field="unlock" color-numbers />
    </td>
    <td
      class="cell acquire"
      :class="{ dim: acquired !== 0 }"
      :tabindex="acquired !== 0 ? -1 : null"
      data-label="获取方式"
    >
      <RichText :segments="item.acquire" :item-id="item.id" field="acquire" />
    </td>
    <td class="cell info" data-label="更多信息">
      <button class="mini info-btn" @click="emit('info', $event.currentTarget)">查看</button>
    </td>
  </tr>
</template>
