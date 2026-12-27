<script setup>
import { computed, reactive, ref, shallowRef, watch } from 'vue';
import data from './data/collection.json';
import ItemRow from './components/ItemRow.vue';
import ItemInfo from './components/ItemInfo.vue';
import ShareDialog from './components/ShareDialog.vue';
import { uiPrefs } from './lib/prefs.js';
import {
  batchSetGroup,
  categoryStats,
  getAcquired,
  isUnlocked,
  lastBatch,
  setAllFuzzy,
  themeStats,
  undoBatch,
} from './lib/store.js';

const UNLOCK_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'yes', label: '是' },
  { value: 'no', label: '否' },
];
const ACQUIRED_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'yes', label: '是' },
  { value: 'no', label: '否' },
];

const savedThemeIndex = data.themes.findIndex((item) => item.id === uiPrefs.themeId);
const activeTheme = ref(savedThemeIndex >= 0 ? savedThemeIndex : 0);
const categoryByTheme = reactive({ ...uiPrefs.categoryByTheme });
const filters = reactive({ ...uiPrefs.filters });
const drawerOpen = ref(false);
const filterOpen = ref(false);
const shareMode = ref('');
const infoItem = shallowRef(null);
const infoAnchor = shallowRef(null);

watch(activeTheme, () => {
  uiPrefs.themeId = theme.value.id;
});
watch(
  categoryByTheme,
  () => {
    uiPrefs.categoryByTheme = { ...categoryByTheme };
  },
  { deep: true },
);
watch(
  filters,
  () => {
    uiPrefs.filters = { ...filters };
  },
  { deep: true },
);

if (uiPrefs.fuzzyAll === 'reveal') setAllFuzzy(true);
else if (uiPrefs.fuzzyAll === 'blur') setAllFuzzy(false);

function toggleInfo(item, anchor) {
  const current = infoItem.value;
  if (current && current.id === item.id && infoAnchor.value === anchor) {
    closeInfo();
    return;
  }
  infoItem.value = item;
  infoAnchor.value = anchor;
}

function closeInfo() {
  infoItem.value = null;
  infoAnchor.value = null;
}

const themeStatsList = computed(() => data.themes.map((theme) => themeStats(theme)));

const theme = computed(() => data.themes[activeTheme.value]);

const category = computed(() => {
  const current = theme.value;
  const wanted = categoryByTheme[current.id];
  return current.categories.find((item) => item.id === wanted) || current.categories[0];
});

const stats = computed(() => categoryStats(category.value));

function percent(value, total) {
  if (!total) return '0%';
  return `${(value / total) * 100}%`;
}

function matches(item) {
  const unlocked = isUnlocked(item.id);
  const acquired = getAcquired(item.id);
  if (filters.unlock === 'yes' && !unlocked) return false;
  if (filters.unlock === 'no' && unlocked) return false;
  if (filters.acquired === 'yes' && acquired === 0) return false;
  if (filters.acquired === 'no' && acquired !== 0) return false;
  return true;
}

const visibleGroups = computed(() =>
  category.value.groups
    .map((group) => ({
      ...group,
      key: `${theme.value.id}:${category.value.id}:${group.name}`,
      visibleItems: group.items.filter(matches),
    }))
    .filter((group) => group.visibleItems.length > 0),
);

function groupKey(group) {
  return group.key;
}

function runBatch(group, kind, value) {
  batchSetGroup(groupKey(group), group, kind, value);
}

function isUndoTarget(group) {
  return lastBatch.value !== null && lastBatch.value.key === groupKey(group);
}

function isNarrow() {
  return window.matchMedia('(max-width: 1280px)').matches;
}

function selectTheme(index) {
  activeTheme.value = index;
  filterOpen.value = false;
  const target = data.themes[index];
  if (!categoryByTheme[target.id]) categoryByTheme[target.id] = target.categories[0].id;
  if (isNarrow() && target.categories.length <= 1) drawerOpen.value = false;
}

function selectCategory(themeId, categoryId) {
  categoryByTheme[themeId] = categoryId;
  if (isNarrow()) drawerOpen.value = false;
}

function openShare(mode) {
  shareMode.value = mode;
  drawerOpen.value = false;
}

function setFilter(key, value) {
  filters[key] = value;
}

function revealAllFuzzy() {
  uiPrefs.fuzzyAll = 'reveal';
  setAllFuzzy(true);
}

function blurAllFuzzy() {
  uiPrefs.fuzzyAll = 'blur';
  setAllFuzzy(false);
}
</script>

<template>
  <header class="topbar">
    <button class="pill" @click="drawerOpen = true">主题</button>
    <div class="topbar-stats">
      <span>解锁 <b>{{ stats.unlocked }}/{{ stats.total }}</b></span>
      <span>获得 <b>{{ stats.acquired }}/{{ stats.total }}</b></span>
    </div>
    <button class="pill" @click="filterOpen = !filterOpen">筛选</button>
  </header>

  <div class="app">
    <aside class="sidebar" :class="{ open: drawerOpen }">
      <div>
        <span class="brand-title">集成战略图鉴</span>
        <span class="brand-sub">PRTS 数据 · 记录仅保存在本地</span>
      </div>

      <nav class="themes">
        <div v-for="(item, index) in data.themes" :key="item.id">
          <button class="theme" :class="{ active: index === activeTheme }" @click="selectTheme(index)">
            <span>{{ item.name }}</span>
            <span class="theme-num">{{ themeStatsList[index].acquired }}/{{ themeStatsList[index].total }}</span>
          </button>
          <div v-if="index === activeTheme && item.categories.length > 1" class="cats">
            <button
              v-for="cat in item.categories"
              :key="cat.id"
              class="cat"
              :class="{ active: category.id === cat.id }"
              @click="selectCategory(item.id, cat.id)"
            >
              {{ cat.name }}
            </button>
          </div>
        </div>
      </nav>

      <div class="sidebar-foot">
        <button class="ghost" @click="openShare('export')">导出备份码</button>
        <button class="ghost" @click="openShare('import')">导入备份码</button>
      </div>
    </aside>

    <div v-if="drawerOpen" class="backdrop" @click="drawerOpen = false"></div>
    <div v-if="filterOpen" class="backdrop" @click="filterOpen = false"></div>

    <main class="main">
      <div class="main-head">
        <div class="filters" :class="{ 'mobile-open': filterOpen }">
          <div class="filter-group">
            <span class="filter-label">是否解锁</span>
            <div class="seg">
              <button
                v-for="option in UNLOCK_OPTIONS"
                :key="option.value"
                :class="{ active: filters.unlock === option.value }"
                @click="setFilter('unlock', option.value)"
              >
                {{ option.label }}
              </button>
            </div>
          </div>
          <div class="filter-group">
            <span class="filter-label">是否获得</span>
            <div class="seg">
              <button
                v-for="option in ACQUIRED_OPTIONS"
                :key="option.value"
                :class="{ active: filters.acquired === option.value }"
                @click="setFilter('acquired', option.value)"
              >
                {{ option.label }}
              </button>
            </div>
          </div>
          <div class="filter-group fuzzy-group">
            <span class="filter-label">模糊文本</span>
            <button class="mini" @click="revealAllFuzzy">一键显形</button>
            <button class="mini" @click="blurAllFuzzy">一键模糊</button>
          </div>
        </div>

        <div class="stats">
          <div class="stat">
            <div class="stat-line">
              <span>解锁</span>
              <b>{{ stats.unlocked }}/{{ stats.total }}</b>
            </div>
            <div class="bar"><i :style="{ width: percent(stats.unlocked, stats.total) }"></i></div>
          </div>
          <div class="stat">
            <div class="stat-line">
              <span>获得</span>
              <b>{{ stats.acquired }}/{{ stats.total }}</b>
            </div>
            <div class="bar"><i :style="{ width: percent(stats.acquired, stats.total) }"></i></div>
          </div>
        </div>
      </div>

      <div class="list">
        <table class="grid">
          <thead>
            <tr class="head">
              <th>序号</th>
              <th>名称</th>
              <th>{{ category.rarityLabel }}</th>
              <th>是否解锁</th>
              <th>是否获得</th>
              <th>进度</th>
              <th>解锁条件</th>
              <th>获取方式</th>
              <th>更多信息</th>
            </tr>
          </thead>
          <tbody v-for="group in visibleGroups" :key="group.key">
            <tr class="group">
              <th colspan="9">
                <div class="group-head">
                  <h2>{{ group.name }}</h2>
                  <span class="count">{{ group.visibleItems.length }}</span>
                  <div class="batch">
                    <span class="batch-label">批量设置为</span>
                    <template v-if="group.multi">
                      <button class="mini" @click="runBatch(group, 'acquire', 0)">未获得</button>
                      <button class="mini" @click="runBatch(group, 'acquire', 1)">已获得</button>
                      <button class="mini" @click="runBatch(group, 'acquire', 2)">α</button>
                      <button class="mini" @click="runBatch(group, 'acquire', 3)">β</button>
                      <button class="mini" @click="runBatch(group, 'acquire', 4)">γ</button>
                    </template>
                    <template v-else>
                      <button class="mini" @click="runBatch(group, 'unlock', false)">未解锁</button>
                      <button class="mini" @click="runBatch(group, 'unlock', true)">已解锁</button>
                      <button class="mini" @click="runBatch(group, 'acquire', 0)">未获得</button>
                      <button class="mini" @click="runBatch(group, 'acquire', 1)">已获得</button>
                    </template>
                    <button v-if="isUndoTarget(group)" class="mini undo" @click="undoBatch">撤销上一次批量</button>
                  </div>
                </div>
              </th>
            </tr>
            <ItemRow
              v-for="(item, index) in group.visibleItems"
              :key="item.id"
              :item="item"
              :multi="group.multi"
              :rarity-label="category.rarityLabel"
              :class="{ alt: index % 2 === 1 }"
              @info="(anchor) => toggleInfo(item, anchor)"
            />
          </tbody>
        </table>

        <p v-if="!visibleGroups.length" class="empty">当前筛选下没有条目。</p>
      </div>
    </main>
  </div>

  <ItemInfo v-if="infoItem" :item="infoItem" :anchor="infoAnchor" @close="closeInfo" />
  <ShareDialog v-if="shareMode" :mode="shareMode" @close="shareMode = ''" />
</template>
