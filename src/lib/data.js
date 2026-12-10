// Lê o conteúdo editado pelo painel (src/data). Um arquivo JSON por item.
import empresa from '../data/empresa.json';
import seo from '../data/seo.json';
import rastreamento from '../data/rastreamento.json';
import home from '../data/home.json';

const col = (mods) =>
  Object.entries(mods)
    .map(([path, m]) => ({ id: path.split('/').pop().replace('.json', ''), ...(m.default ?? m) }))
    .filter((i) => i.status !== false)
    .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0));

export const producoes = col(import.meta.glob('../data/producoes/*.json', { eager: true }));
export const servicos = col(import.meta.glob('../data/servicos/*.json', { eager: true }));
export const faq = col(import.meta.glob('../data/faq/*.json', { eager: true }));
export const avaliacoes = col(import.meta.glob('../data/avaliacoes/*.json', { eager: true }));
export { empresa, seo, rastreamento, home };

export const waLink = (msg = empresa.mensagemWhatsapp) =>
  `https://wa.me/${empresa.whatsapp}?text=${encodeURIComponent(msg)}`;
export const instaLink = () => `https://instagram.com/${empresa.instagram}`;
