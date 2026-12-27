import { reactive, watch } from 'vue';

/** 界面偏好与收集进度分开存储，清空/重置备份码不会影响这里。 */
const STORAGE_KEY = 'isc.ui.v1';

function load() {
  const fallback = {
    themeId: '',
    categoryByTheme: {},
    filters: { unlock: 'all', acquired: 'all' },
    fuzzyAll: '',
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const filters = parsed.filters || {};
    const valid = (value) => ['all', 'yes', 'no'].includes(value);
    return {
      themeId: typeof parsed.themeId === 'string' ? parsed.themeId : '',
      categoryByTheme:
        parsed.categoryByTheme && typeof parsed.categoryByTheme === 'object' ? parsed.categoryByTheme : {},
      filters: {
        unlock: valid(filters.unlock) ? filters.unlock : 'all',
        acquired: valid(filters.acquired) ? filters.acquired : 'all',
      },
      fuzzyAll: parsed.fuzzyAll === 'reveal' || parsed.fuzzyAll === 'blur' ? parsed.fuzzyAll : '',
    };
  } catch {
    return fallback;
  }
}

export const uiPrefs = reactive(load());

watch(
  uiPrefs,
  () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(uiPrefs));
    } catch {
      /* 本地存储不可用时静默降级 */
    }
  },
  { deep: true, flush: 'sync' },
);

/** 单独点击某段模糊文本后，不再沿用全局显形/模糊状态。 */
export function clearGlobalFuzzy() {
  if (uiPrefs.fuzzyAll) uiPrefs.fuzzyAll = '';
}
