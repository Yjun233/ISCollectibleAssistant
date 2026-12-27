<script setup>
import { ref } from 'vue';
import { encodeShare, importShare } from '../lib/share.js';

const props = defineProps({
  mode: { type: String, default: 'export' },
});
const emit = defineEmits(['close']);

const tab = ref(props.mode === 'import' ? 'import' : 'export');
const code = ref(tab.value === 'export' ? encodeShare() : '');
const importText = ref('');
const message = ref({ type: '', text: '' });

function switchTab(next) {
  tab.value = next;
  message.value = { type: '', text: '' };
  if (next === 'export' && !code.value) code.value = encodeShare();
}

async function copyCode() {
  try {
    await navigator.clipboard.writeText(code.value);
    message.value = { type: 'ok', text: '已复制到剪贴板' };
  } catch {
    message.value = { type: 'err', text: '复制失败，请手动选中后复制' };
  }
}

function doImport() {
  try {
    const result = importShare(importText.value);
    const parts = [`已导入 ${result.imported} 条记录`];
    if (result.migrated) parts.push(`分享码来自旧数据版本 v${result.version}，已按 id 映射`);
    if (result.dropped) parts.push(`${result.dropped} 条在当前数据中不存在，已丢弃`);
    message.value = { type: 'ok', text: parts.join('；') };
    importText.value = '';
  } catch (error) {
    message.value = { type: 'err', text: error.message || '导入失败' };
  }
}
</script>

<template>
  <div class="overlay" @click.self="emit('close')">
    <div class="dialog">
      <div class="dialog-head">
        <div class="tabs">
          <button :class="{ active: tab === 'export' }" @click="switchTab('export')">导出分享码</button>
          <button :class="{ active: tab === 'import' }" @click="switchTab('import')">导入分享码</button>
        </div>
        <button class="ghost" @click="emit('close')">关闭</button>
      </div>

      <template v-if="tab === 'export'">
        <p class="hint">把下面这串分享码保存或发到另一台设备，在「导入分享码」里粘贴即可还原进度。</p>
        <textarea readonly :value="code" @focus="$event.target.select()"></textarea>
        <div class="actions">
          <button class="primary" @click="copyCode">复制分享码</button>
          <span class="hint" :class="message.type">{{ message.text }}</span>
        </div>
      </template>

      <template v-else>
        <p class="hint">粘贴分享码后导入，会覆盖当前设备上的全部记录。数据版本不一致时会按 id 映射，无法映射的条目将被丢弃。</p>
        <textarea v-model="importText" placeholder="ISC1..." spellcheck="false"></textarea>
        <div class="actions">
          <button class="primary" @click="doImport">导入</button>
          <span class="hint" :class="message.type">{{ message.text }}</span>
        </div>
      </template>
    </div>
  </div>
</template>
