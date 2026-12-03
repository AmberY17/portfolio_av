import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://amberyang.me',
  vite: { plugins: [tailwindcss()] },
});
