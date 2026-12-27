import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  // 相对 base：产物以文档路径为基准解析资源，项目页（/ISCollectibleAssistant/）与本地预览都能正确加载
  base: './',
  plugins: [vue()],
});
