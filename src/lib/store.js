import { reactive, ref, watch } from 'vue';
import data from '../data/collection.json';

export { data };

const STORAGE_KEY = 'isc.progress.v1';

export const flatItems = [];
for (const theme of data.themes) {
  for (const category of theme.categories) {
    for (const group of category.groups) {
      for (const item of group.items) flatItems.push(item);
    }
  }
}

export const flatIds = flatItems.map((item) => item.id);

const emptyState = () => ({ unlocked: {}, acquired: {}, progress: {}, fuzzy: {} });

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyState();
    const parsed = JSON.parse(raw);
    const next = emptyState();
    for (const key of Object.keys(next)) {
      if (parsed[key] && typeof parsed[key] === 'object') next[key] = parsed[key];
    }
    return next;
  } catch {
    return emptyState();
  }
}

export const state = reactive(loadState());

let suspendSave = false;

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* 本地存储不可用时静默降级 */
  }
}

watch(
  state,
  () => {
    if (suspendSave) return;
    persist();
  },
  { deep: true, flush: 'sync' },
);

/** 批量修改时只在结束时写一次本地存储。 */
function withSuspendedSave(fn) {
  suspendSave = true;
  try {
    fn();
  } finally {
    suspendSave = false;
    persist();
  }
}

/** 本次会话内的进度记忆：获得状态不是「未获得」时清空，切回时恢复。 */
const progressMemo = new Map();

export function isUnlocked(id) {
  return state.unlocked[id] === 1;
}

export function getAcquired(id) {
  return state.acquired[id] || 0;
}

export function getProgress(id) {
  const value = state.progress[id];
  return typeof value === 'number' ? value : null;
}

export function toggleUnlock(id) {
  if (state.unlocked[id]) delete state.unlocked[id];
  else state.unlocked[id] = 1;
}

export function nextAcquired(current, multi) {
  if (multi) return (current + 1) % 5;
  return current === 0 ? 1 : 0;
}

export function cycleAcquired(id, multi) {
  const current = getAcquired(id);
  const next = nextAcquired(current, multi);
  if (next !== 0) {
    const progress = getProgress(id);
    if (progress !== null) progressMemo.set(id, progress);
    delete state.progress[id];
    state.acquired[id] = next;
    state.unlocked[id] = 1;
  } else {
    delete state.acquired[id];
    if (progressMemo.has(id)) {
      state.progress[id] = progressMemo.get(id);
      progressMemo.delete(id);
    }
  }
}

export function setProgress(id, value) {
  if (value === null) {
    delete state.progress[id];
    return;
  }
  state.progress[id] = value;
}

/** 最近一次批量操作，供「撤销上一次批量」使用。 */
export const lastBatch = ref(null);

/**
 * 批量设置某个板块。
 * kind: 'unlock' 时 value 为布尔；kind: 'acquire' 时 value 为 0/1/2/3/4。
 */
export function batchSetGroup(key, group, kind, value) {
  const ids = group.items.map((item) => item.id);
  const snapshot = { ids, unlocked: {}, acquired: {}, progress: {} };
  for (const id of ids) {
    if (state.unlocked[id]) snapshot.unlocked[id] = 1;
    if (state.acquired[id]) snapshot.acquired[id] = state.acquired[id];
    if (typeof state.progress[id] === 'number') snapshot.progress[id] = state.progress[id];
  }
  lastBatch.value = { key, snapshot };

  withSuspendedSave(() => {
    for (const id of ids) {
      if (kind === 'unlock') {
        if (value) state.unlocked[id] = 1;
        else delete state.unlocked[id];
        continue;
      }
      if (value !== 0) {
        const progress = getProgress(id);
        if (progress !== null) progressMemo.set(id, progress);
        delete state.progress[id];
        state.acquired[id] = value;
        state.unlocked[id] = 1;
      } else {
        delete state.acquired[id];
      }
    }
  });
}

export function undoBatch() {
  const batch = lastBatch.value;
  if (!batch) return;
  const { snapshot } = batch;
  withSuspendedSave(() => {
    for (const id of snapshot.ids) {
      if (snapshot.unlocked[id]) state.unlocked[id] = 1;
      else delete state.unlocked[id];
      if (snapshot.acquired[id]) state.acquired[id] = snapshot.acquired[id];
      else delete state.acquired[id];
      if (typeof snapshot.progress[id] === 'number') state.progress[id] = snapshot.progress[id];
      else delete state.progress[id];
    }
  });
  lastBatch.value = null;
}

export function isFuzzyRevealed(key) {
  return state.fuzzy[key] === 1;
}

export function toggleFuzzy(key) {
  if (state.fuzzy[key]) delete state.fuzzy[key];
  else state.fuzzy[key] = 1;
}

/** 全部模糊文本的 key，供「一键全开 / 一键模糊」使用。 */
export const allFuzzyKeys = [];
for (const theme of data.themes) {
  for (const category of theme.categories) {
    for (const group of category.groups) {
      for (const item of group.items) {
        for (const field of ['unlock', 'acquire']) {
          (item[field] || []).forEach((segment, index) => {
            if (segment.fuzzy) allFuzzyKeys.push(`${item.id}:${field}:${index}`);
          });
        }
      }
    }
  }
}

export function setAllFuzzy(revealed) {
  if (!revealed) {
    state.fuzzy = {};
    return;
  }
  const next = {};
  for (const key of allFuzzyKeys) next[key] = 1;
  state.fuzzy = next;
}

export function categoryStats(category) {
  let total = 0;
  let unlocked = 0;
  let acquired = 0;
  for (const group of category.groups) {
    for (const item of group.items) {
      total++;
      if (isUnlocked(item.id)) unlocked++;
      if (getAcquired(item.id) !== 0) acquired++;
    }
  }
  return { total, unlocked, acquired };
}

export function themeStats(theme) {
  const stats = { total: 0, unlocked: 0, acquired: 0 };
  for (const category of theme.categories) {
    const part = categoryStats(category);
    stats.total += part.total;
    stats.unlocked += part.unlocked;
    stats.acquired += part.acquired;
  }
  return stats;
}

export function replaceAll(next) {
  const fresh = emptyState();
  for (const key of Object.keys(fresh)) {
    const source = next[key];
    if (source && typeof source === 'object') fresh[key] = source;
  }
  withSuspendedSave(() => {
    state.unlocked = fresh.unlocked;
    state.acquired = fresh.acquired;
    state.progress = fresh.progress;
    state.fuzzy = fresh.fuzzy;
  });
}
