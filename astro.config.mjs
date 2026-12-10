import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://senp3d.com.br',
  build: { format: 'directory' },
  integrations: [sitemap({ filter: (p) => !p.includes('/obrigado') && !p.includes('/admin') && !p.includes('google') })],
});
