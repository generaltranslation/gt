import vue from '@vitejs/plugin-vue';
import { gtVue } from 'gt-vue/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [vue(), gtVue()],
});
