import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
gsap.registerPlugin(ScrollTrigger);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* rolagem suave */
let lenis = null;
if (!RM) {
  lenis = new Lenis({ lerp: 0.1 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  $$('a[href*="#"]').forEach((a) => a.addEventListener('click', (e) => {
    const url = new URL(a.href);
    if (url.pathname !== location.pathname) return;
    const t = url.hash && document.querySelector(url.hash);
    if (t) { e.preventDefault(); lenis.scrollTo(t); }
  }));
}

/* header */
const hd = $('#hd');
const solid = () => hd && hd.classList.toggle('solid', scrollY > 80);
addEventListener('scroll', solid, { passive: true }); solid();

/* trilho de impressão */
const fill = $(".rail .fill"), head = $(".rail .head"), railTrack = $(".rail .track");
const pct = $('#pct'), lay = $('#lay'), secName = $('#secName');
ScrollTrigger.create({ start: 0, end: 'max', onUpdate: (s) => {
  const p = s.progress;
  if (fill) fill.style.transform = `scaleY(${p})`;
  if (head && railTrack) head.style.top = p * railTrack.clientHeight + 'px';
  if (pct) pct.textContent = String(Math.round(p * 100)).padStart(3, '0') + '%';
  if (lay) lay.textContent = String(Math.max(1, Math.round(p * 400))).padStart(3, '0');
} });
$$('[data-name]').forEach((sec) => ScrollTrigger.create({ trigger: sec, start: 'top 50%', end: 'bottom 50%',
  onToggle: (s) => { if (s.isActive && secName) secName.textContent = sec.dataset.name; } }));

/* hero */
if ($('.hero')) {
  gsap.from('.hero .hero-title .ln > span', { yPercent: 110, duration: 1.1, ease: 'power4.out', stagger: 0.12, delay: 0.15 });
  gsap.from('.hero .sub, .hero .copy .eyebrow-hero, .hud', { opacity: 0, y: 20, duration: 1, delay: 0.6, stagger: 0.1 });
  const hv = $('.hero video');
  if (hv) { const play = () => hv.play().catch(() => {}); play(); addEventListener('touchstart', play, { once: true, passive: true }); }
  if (!RM && matchMedia('(min-width: 901px)').matches) {
    gsap.to('.hero .media', { scale: 1.08, xPercent: -4, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to('.hero .copy', { y: -80, opacity: 0, ease: 'none', scrollTrigger: { trigger: '.hero', start: '30% top', end: 'bottom top', scrub: true } });
  }
}

/* manifesto palavra por palavra */
const mani = $('#mani');
if (mani) {
  mani.innerHTML = mani.textContent.trim().split(/\s+/).map((w) => `<span class="w">${w}</span>`).join(' ');
  gsap.to('#mani .w', { opacity: 1, stagger: 0.1, ease: 'none', scrollTrigger: { trigger: '#mani', start: 'top 80%', end: 'bottom 40%', scrub: true } });
}

/* surgir ao rolar */
$$('.h2,.pillars > div,.svc a,.card,details,.people > div,form,.ben > div').forEach((el) => {
  if (RM) return;
  el.classList.add('reveal');
  gsap.to(el, { opacity: 1, y: 0, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 88%' } });
});

/* produções: produtos se revezando, sem repetir peça na tela */
const bento = $('#bento'), dataEl = $('#prod-data');
if (bento && dataEl) {
  const P = JSON.parse(dataEl.textContent);
  const slots = $$('.tile', bento);
  const ph = P.map(() => 0);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = (pi) => {
    const p = P[pi], f = p.fotos[ph[pi] % p.fotos.length];
    const sub = f.legenda ? `${p.subtitulo} · ${f.legenda}` : p.subtitulo;
    return `<a class="ly" href="#orcamento"><img src="${esc(f.imagem)}" alt="${esc(p.titulo)}" loading="lazy">${p.novo ? '<em class="mono">Novo</em>' : ''}<div class="cap"><b>${esc(p.titulo)}</b><small>${esc(sub)}</small></div></a>`;
  };
  const cur = slots.map((_, k) => (k < P.length ? k : -1));
  slots.forEach((el, k) => {
    if (cur[k] < 0) { el.remove(); return; }
    el.innerHTML = html(k); el.firstChild.classList.add('on');
    el.addEventListener('mouseenter', () => (el.dataset.hold = 1));
    el.addEventListener('mouseleave', () => delete el.dataset.hold);
  });
  P.forEach((p) => p.fotos.forEach((f) => { const i = new Image(); i.src = f.imagem; }));
  let turn = 0;
  const swap = () => {
    const k = turn++ % slots.length, el = slots[k];
    if (!el.isConnected || el.dataset.hold) return;
    const free = P.map((_, i) => i).filter((i) => !cur.includes(i));
    let ni;
    if (free.length) ni = free[Math.floor(Math.random() * free.length)];
    else { ni = cur[k]; if (P[ni].fotos.length < 2) return; }
    ph[ni]++;
    el.insertAdjacentHTML('beforeend', html(ni));
    const old = $('.ly.on', el), nw = el.lastElementChild;
    requestAnimationFrame(() => requestAnimationFrame(() => { nw.classList.add('on'); old && old.classList.remove('on'); }));
    setTimeout(() => old && old.remove(), 1300);
    cur[k] = ni;
  };
  if (!RM) setInterval(() => { if (!document.hidden) swap(); }, 2800);
}

/* processo */
const sts = $$('#steps .st');
if (sts.length) gsap.to('#steps .bar i', { scaleX: 1, ease: 'none', scrollTrigger: { trigger: '#steps', start: 'top 75%', end: 'bottom 45%', scrub: true,
  onUpdate: (s) => sts.forEach((st, i) => st.classList.toggle('on', s.progress >= i / (sts.length - 1) - 0.02)) } });

/* símbolo escaneado */
if ($('#icon') && !RM) gsap.fromTo('#icon .scan', { top: '8%' }, { top: '92%', ease: 'none', scrollTrigger: { trigger: '#icon', start: 'top 85%', end: 'bottom 15%', scrub: true } });

/* voltar ao topo */
const tt = $('.totop');
if (tt) {
  addEventListener('scroll', () => tt.classList.toggle('on', scrollY > 900), { passive: true });
  tt.addEventListener('click', () => (lenis ? lenis.scrollTo(0) : scrollTo({ top: 0, behavior: 'smooth' })));
}

/* conversões (beacon, não se perdem quando o WhatsApp abre) */
const S = window.SENP || {};
const track = (name, params = {}) => {
  if (window.gtag) {
    window.gtag('event', name, { ...params, transport_type: 'beacon' });
    if (S.ads && S.adsLabel) window.gtag('event', 'conversion', { send_to: `${S.ads}/${S.adsLabel}`, transport_type: 'beacon' });
  }
  if (window.fbq) window.fbq('track', name === 'whatsapp_click' ? 'Contact' : 'Lead');
};
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href*="wa.me"]');
  if (a) track('whatsapp_click', { secao: a.dataset.wa || (a.closest('[data-name]')?.dataset.name ?? 'site') });
});

/* formulário de orçamento */
const form = $('#form-orcamento');
if (form) form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('button[type=submit]', form), id = form.dataset.formspree;
  const fd = new FormData(form);
  if (fd.get('_gotcha')) return;
  btn.disabled = true; btn.textContent = 'Enviando...';
  track('generate_lead', { secao: 'orcamento' });
  if (!id) {
    const txt = `Olá! Sou ${fd.get('nome')} (${fd.get('contato')}). Pedido ${fd.get('para')}: ${fd.get('mensagem')}`;
    location.href = form.dataset.wa.replace('TEXTO', encodeURIComponent(txt));
    return;
  }
  try {
    const r = await fetch(`https://formspree.io/f/${id}`, { method: 'POST', body: fd, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error();
    location.href = '/obrigado/';
  } catch {
    btn.disabled = false; btn.textContent = 'Não foi possível enviar. Tente pelo WhatsApp.';
  }
});

/* telefone com máscara */
$$('input[data-mask=tel]').forEach((i) => i.addEventListener('input', () => {
  const d = i.value.replace(/\D/g, '');
  if (!/^\d/.test(i.value) && i.value.includes('@')) return;
  if (d.length >= 10 && !i.value.includes('@')) i.value = d.replace(/^(\d{2})(\d{4,5})(\d{4}).*/, '($1) $2-$3');
}));

/* aviso de cookies */
const ck = $('#cookie');
let saved = null; try { saved = localStorage.getItem('senp3d-consent'); } catch {}
if (ck && !saved) {
  ck.hidden = false;
  $$('button[data-c]', ck).forEach((b) => b.addEventListener('click', () => {
    const v = b.dataset.c;
    try { localStorage.setItem('senp3d-consent', v); } catch {}
    if (window.gtag) window.gtag('consent', 'update', { ad_storage: v, ad_user_data: v, ad_personalization: v, analytics_storage: v });
    if (window.fbq) window.fbq('consent', v === 'granted' ? 'grant' : 'revoke');
    ck.hidden = true;
  }));
}

addEventListener('load', () => ScrollTrigger.refresh());

/* submenu: fecha com atraso para dar tempo de chegar à caixa */
document.querySelectorAll('.dd').forEach((dd) => {
  let t;
  dd.addEventListener('mouseenter', () => { clearTimeout(t); dd.classList.add('open'); });
  dd.addEventListener('mouseleave', () => { t = setTimeout(() => dd.classList.remove('open'), 350); });
});
