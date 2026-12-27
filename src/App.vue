<script setup>
import { computed, reactive, ref } from 'vue';
import data from './data/collection.json';
import ItemRow from './components/ItemRow.vue';
import ShareDialog from './components/ShareDialog.vue';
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

const activeTheme = ref(0);
const categoryByTheme = reactive({});
const filters = reactive({ unlock: 'all', acquired: 'all' });
const drawerOpen = ref(false);
const filterOpen = ref(false);
const shareMode = ref('');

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
  setAllFuzzy(true);
}

function blurAllFuzzy() {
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
        <button class="ghost" @click="openShare('export')">导出分享码</button>
        <button class="ghost" @click="openShare('import')">导入分享码</button>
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
        <div class="row head">
          <div class="cell">序号</div>
          <div class="cell">名称</div>
          <div class="cell">{{ category.rarityLabel }}</div>
          <div class="cell">是否解锁</div>
          <div class="cell">是否获得</div>
          <div class="cell">进度</div>
          <div class="cell">解锁条件</div>
          <div class="cell">获取方式</div>
        </div>

        <p v-if="!visibleGroups.length" class="empty">当前筛选下没有条目。</p>

        <section v-for="group in visibleGroups" :key="group.key">
          <div class="group-head">
            <h2>{{ group.name }}</h2>
            <span class="count">{{ group.visibleItems.length }}</span>
            <div class="batch">
              <button class="mini" @click="runBatch(group, 'unlock', false)">未解锁</button>
              <button class="mini" @click="runBatch(group, 'unlock', true)">已解锁</button>
              <button class="mini" @click="runBatch(group, 'acquire', false)">未获得</button>
              <button class="mini" @click="runBatch(group, 'acquire', true)">已获得</button>
              <button v-if="isUndoTarget(group)" class="mini undo" @click="undoBatch">撤销上一次批量</button>
            </div>
          </div>
          <ItemRow
            v-for="(item, index) in group.visibleItems"
            :key="item.id"
            :item="item"
            :multi="group.multi"
            :rarity-label="category.rarityLabel"
            :class="{ alt: index % 2 === 1 }"
          />
        </section>
      </div>
    </main>
  </div>

  <ShareDialog v-if="shareMode" :mode="shareMode" @close="shareMode = ''" />
</template>
