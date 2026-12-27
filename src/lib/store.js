import { reactive, watch } from 'vue';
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

let savePending = false;
watch(
  state,
  () => {
    if (savePending) return;
    savePending = true;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* 本地存储不可用时静默降级 */
    } finally {
      savePending = false;
    }
  },
  { deep: true, flush: 'sync' },
);

/** 本次会话内的进度记忆：获得状态非「否」时清空，切回时恢复。 */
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

export function isFuzzyRevealed(key) {
  return state.fuzzy[key] === 1;
}

export function revealFuzzy(key) {
  state.fuzzy[key] = 1;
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
  state.unlocked = fresh.unlocked;
  state.acquired = fresh.acquired;
  state.progress = fresh.progress;
  state.fuzzy = fresh.fuzzy;
}
