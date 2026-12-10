// Painel SENP3D (front). Sem scripts inline: compatível com CSP script-src 'self'.
import qrcode from './vendor/qrcode.mjs';

const API = '/api/admin';
const app = document.getElementById('app');
let CSRF = null, EU = null, SCHEMA = null, atual = null;

/* ---------- utilidades ---------- */
const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};
const toast = (t, ok = true) => { const el = document.getElementById('toast'); el.textContent = t; el.style.borderColor = ok ? '' : 'rgba(255,90,90,.5)'; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 4200); };
async function api(rota, metodo = 'GET', corpo) {
  const r = await fetch(API + rota, { method: metodo, credentials: 'same-origin', headers: { 'content-type': 'application/json', ...(CSRF ? { 'x-csrf': CSRF } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const d = await r.json().catch(() => ({ erro: 'Resposta inválida do servidor.' }));
  if (r.status === 401 && rota !== '/login' && EU) { EU = null; CSRF = null; telaLogin('Sua sessão expirou. Entre de novo.'); throw new Error('sessão'); }
  if (!r.ok) throw new Error(d.erro || 'Erro inesperado.');
  return d;
}
const logo = () => h('img', { class: 'logo', src: '/admin/logo.svg', alt: 'SENP3D' });
const msg = (t, ok) => h('p', { class: 'msg' + (ok ? ' ok' : '') }, t);
const slugify = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const imgSrc = (v, previa) => previa || v;

/* ---------- início ---------- */
async function iniciar() {
  try {
    const [e, s] = await Promise.all([api('/estado'), fetch('/admin/schema.json').then((r) => r.json())]);
    SCHEMA = s;
    if (!e.configurado) return telaSetup();
    if (!e.usuario) return telaLogin();
    EU = e.usuario; CSRF = e.csrf;
    painel();
  } catch (err) {
    app.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'box' }, logo(), h('h1', {}, 'Painel indisponível'), msg(err.message))));
  }
}

function telaSetup() {
  const f = h('form', { class: 'box' }, logo(), h('h1', {}, 'Criar o primeiro administrador'),
    h('p', { class: 'help' }, 'Use o código de configuração cadastrado na Cloudflare (SETUP_TOKEN). Isso só aparece uma vez.'),
    h('label', {}, 'Código de configuração', h('input', { name: 'token', type: 'password', required: true })),
    h('label', {}, 'Seu nome', h('input', { name: 'nome', required: true })),
    h('label', {}, 'E-mail', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'username' })),
    h('label', {}, 'Senha (mín. 10 caracteres, letras e números)', h('input', { name: 'senha', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
    h('div', { id: 'm' }), h('button', { class: 'btn', type: 'submit' }, 'Criar acesso'));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const d = Object.fromEntries(new FormData(f));
    try { await api('/setup', 'POST', d); telaLogin('Administrador criado. Agora é só entrar.', true); }
    catch (e) { f.querySelector('#m').replaceChildren(msg(e.message)); }
  });
  app.replaceChildren(h('div', { class: 'center' }, f));
}

function telaLogin(aviso, ok) {
  let precisa2fa = false;
  const cod = h('label', { class: 'hide' }, 'Código do aplicativo autenticador (ou código de recuperação)', h('input', { name: 'codigo', inputmode: 'numeric', autocomplete: 'one-time-code' }));
  const f = h('form', { class: 'box' }, logo(), h('h1', {}, 'Entrar no painel'),
    aviso ? msg(aviso, ok) : null,
    h('label', {}, 'E-mail', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'username' })),
    h('label', {}, 'Senha', h('input', { name: 'senha', type: 'password', required: true, autocomplete: 'current-password' })),
    cod, h('div', { id: 'm' }), h('button', { class: 'btn', type: 'submit' }, 'Entrar'));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); const b = f.querySelector('button'); b.disabled = true;
    const d = Object.fromEntries(new FormData(f)); if (!precisa2fa) delete d.codigo;
    try {
      const r = await api('/login', 'POST', d);
      if (r.precisa2fa) { precisa2fa = true; cod.classList.remove('hide'); cod.querySelector('input').focus(); f.querySelector('#m').replaceChildren(msg('Digite o código de 6 dígitos do seu aplicativo.', true)); }
      else { CSRF = r.csrf; EU = r.usuario; painel(r.configurar2fa ? 'conta' : null); if (r.configurar2fa) toast('O administrador exige verificação em duas etapas. Configure agora.'); }
    } catch (e) { f.querySelector('#m').replaceChildren(msg(e.message)); }
    b.disabled = false;
  });
  app.replaceChildren(h('div', { class: 'center' }, f));
}

/* ---------- estrutura ---------- */
let main;
function painel(inicial) {
  const navs = [];
  const nav = (id, t) => { const b = h('button', { class: 'nav', onclick: () => abrir(id) }, t); b.dataset.id = id; navs.push(b); return b; };
  const grupos = {};
  for (const m of SCHEMA.modulos) (grupos[m.grupo] ||= []).push(m);
  const aside = h('aside', {}, logo(),
    ...Object.entries(grupos).map(([g, ms]) => [h('p', { class: 'mono grp' }, g), ...ms.map((m) => nav(m.id, m.titulo))]),
    h('p', { class: 'mono grp' }, 'Conta'), nav('conta', 'Minha conta'), EU.perfil === 'admin' ? nav('usuarios', 'Usuários') : null, nav('historico', 'Histórico'),
    h('div', { class: 'me' }, h('span', {}, `${EU.nome} · ${EU.perfil === 'admin' ? 'Administrador' : 'Editor'}`),
      h('a', { href: '/', target: '_blank', rel: 'noopener' }, 'Ver o site ↗'),
      h('button', { class: 'btn sec sm', onclick: async () => { await api('/logout', 'POST').catch(() => {}); EU = null; CSRF = null; telaLogin('Você saiu do painel.', true); } }, 'Sair')));
  main = h('main');
  app.replaceChildren(h('div', { class: 'layout' }, aside, main));
  abrir.navs = navs;
  abrir(inicial || 'producoes');
}
function abrir(id) {
  atual = id;
  abrir.navs.forEach((b) => b.classList.toggle('on', b.dataset.id === id));
  main.replaceChildren(h('p', { class: 'mono' }, 'Carregando…'));
  if (id === 'conta') return telaConta();
  if (id === 'usuarios') return telaUsuarios();
  if (id === 'historico') return telaHistorico();
  const m = SCHEMA.modulos.find((x) => x.id === id);
  return m.tipo === 'unico' ? editarUnico(m) : listar(m);
}
const topo = (t, sub, ...acoes) => h('div', { class: 'top' }, h('div', {}, h('p', { class: 'mono' }, sub || 'Painel SENP3D'), h('h2', {}, t)), h('div', { style: 'display:flex;gap:8px' }, ...acoes));
const publicando = () => toast('Salvo. O site atualiza sozinho em cerca de 1 minuto.');

/* ---------- campos ---------- */
const cache = {};
async function opcoesDe(modId) {
  if (!cache[modId]) cache[modId] = (await api('/conteudo?modulo=' + modId)).itens;
  return cache[modId];
}
function campo(c, valor, mudou, contexto = {}) {
  const ajuda = c.ajuda ? h('span', { class: 'help' }, c.ajuda) : null;
  switch (c.tipo) {
    case 'textarea': { const i = h('textarea', { maxlength: c.max || 5000 }); i.value = valor ?? ''; i.addEventListener('input', () => mudou(i.value)); return h('label', {}, c.rotulo, ajuda, i); }
    case 'numero': { const i = h('input', { type: 'number', min: c.min, max: c.maxValor }); i.value = valor ?? 0; i.addEventListener('input', () => mudou(Number(i.value))); return h('label', {}, c.rotulo, ajuda, i); }
    case 'selecao': { const s = h('select', {}, ...c.opcoes.map((o) => h('option', { value: o.valor }, o.rotulo))); s.value = valor || c.opcoes[0].valor; s.addEventListener('change', () => mudou(s.value)); return h('label', {}, c.rotulo, ajuda, s); }
    case 'toggle': {
      const i = h('input', { type: 'checkbox' }); i.checked = !!valor;
      const st = h('span', { class: 'st' });
      const extra = h('span', { class: 'help' });
      const pinta = () => {
        st.textContent = i.checked ? 'LIGADO' : 'DESLIGADO'; st.classList.toggle('on', i.checked);
        extra.textContent = contexto.endereco ? (i.checked ? `No ar em: ${location.origin}${contexto.endereco()}` : 'Fora do ar.') : '';
      };
      i.addEventListener('change', () => { mudou(i.checked); pinta(); }); pinta();
      contexto.repinta = pinta;
      return h('label', { class: 'tog' }, i, h('span', { class: 'sw' }), h('span', {}, h('b', {}, c.rotulo), ' ', st, h('br'), h('span', { class: 'help' }, c.ajuda || ''), h('br'), extra));
    }
    case 'slug': {
      const i = h('input', { pattern: '[a-z0-9-]+' }); i.value = valor || '';
      const prev = h('span', { class: 'help' });
      const pinta = () => { prev.textContent = `Endereço: ${location.origin}${c.prefixo || '/'}${i.value || '…'}/`; };
      i.addEventListener('input', () => { i.value = slugify(i.value); mudou(i.value); pinta(); contexto.repinta?.(); });
      contexto.slugInput = i; pinta();
      if (contexto.travado) i.disabled = true;
      return h('label', {}, c.rotulo, h('span', { class: 'help' }, contexto.travado ? 'O endereço não muda depois de criado.' : 'Gerado a partir do nome. Pode ajustar.'), i, prev);
    }
    case 'imagem': {
      let v = valor || '', previa = null;
      const box = h('div', { class: 'img' });
      const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'hide' });
      const pinta = () => box.replaceChildren(
        v ? h('img', { src: imgSrc(v, previa), alt: '', onerror: (e) => { e.target.onerror = null; e.target.src = '/favicon.svg'; } }) : h('div', { class: 'ph' }, 'Sem foto'),
        h('div', { style: 'display:grid;gap:8px' }, h('button', { type: 'button', class: 'btn sec sm', onclick: () => file.click() }, v ? 'Trocar foto' : 'Enviar foto'),
          v ? h('button', { type: 'button', class: 'btn bad sm', onclick: () => { v = ''; mudou(''); pinta(); } }, 'Remover') : null,
          h('span', { class: 'help' }, 'A foto é reduzida e convertida para WebP antes de enviar.')), file);
      file.addEventListener('change', async () => {
        const f = file.files[0]; if (!f) return;
        try { toast('Enviando foto…'); const r = await enviarFoto(f); v = r.caminho; previa = r.previa; mudou(v); pinta(); toast('Foto enviada.'); }
        catch (e) { toast(e.message, false); }
        file.value = '';
      });
      pinta();
      return h('div', { style: 'display:grid;gap:6px' }, h('b', { style: 'font-weight:500;font-size:14px' }, c.rotulo), box);
    }
    case 'lista': {
      let arr = Array.isArray(valor) ? structuredClone(valor) : [];
      const wrap = h('div', { class: 'sub' });
      const pinta = () => {
        wrap.replaceChildren(h('b', {}, c.rotulo), ...arr.map((it, idx) => h('div', { class: 'subi' },
          h('div', { class: 'bar' }, h('span', { class: 'mono' }, `#${idx + 1}`), h('span', { style: 'display:flex;gap:6px' },
            idx > 0 ? h('button', { type: 'button', class: 'btn sec sm', onclick: () => { [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]]; mudou(arr); pinta(); } }, '↑') : null,
            h('button', { type: 'button', class: 'btn bad sm', onclick: () => { arr.splice(idx, 1); mudou(arr); pinta(); } }, 'Remover'))),
          ...c.campos.map((sc) => campo(sc, it[sc.id], (nv) => { it[sc.id] = nv; mudou(arr); })))),
          arr.length < (c.max || 30) ? h('button', { type: 'button', class: 'btn sec sm', onclick: () => { arr.push({}); mudou(arr); pinta(); } }, '+ Adicionar') : '');
      };
      pinta();
      return wrap;
    }
    case 'referencias': {
      const sel = new Set(valor || []);
      const wrap = h('div', { class: 'refs' }, h('span', { class: 'help' }, 'Carregando…'));
      opcoesDe(c.modulo).then((ops) => wrap.replaceChildren(...ops.map((o) => {
        const i = h('input', { type: 'checkbox' }); i.checked = sel.has(o.id);
        i.addEventListener('change', () => { i.checked ? sel.add(o.id) : sel.delete(o.id); mudou([...sel]); });
        return h('label', {}, i, o.dados.titulo || o.id);
      })));
      return h('div', { style: 'display:grid;gap:8px' }, h('b', { style: 'font-weight:500;font-size:14px' }, c.rotulo), wrap);
    }
    default: {
      const i = h('input', { maxlength: c.max || 300 }); i.value = valor ?? '';
      const aviso = h('span', { class: 'help' });
      const confere = () => {
        if (c.extrair && i.value && c.padrao && !new RegExp(c.padrao).test(i.value)) {
          const m = i.value.match(new RegExp(c.extrair));
          if (m) { i.value = m[1] || m[0]; mudou(i.value); }
        }
        const ok = !i.value || !c.padrao || new RegExp(c.padrao).test(i.value);
        aviso.textContent = ok ? (c.max ? `${i.value.length}/${c.max}` : '') : 'Formato inválido.';
        aviso.style.color = ok ? '' : 'var(--bad)';
      };
      i.addEventListener('input', () => { mudou(i.value); confere(); });
      i.addEventListener('blur', confere);
      if (contexto.fonteSlug && c.id === contexto.fonteSlug) i.addEventListener('input', () => { if (contexto.slugInput && !contexto.travado) { contexto.slugInput.value = slugify(i.value); contexto.slugInput.dispatchEvent(new Event('input')); } });
      return h('label', {}, c.rotulo, ajuda, i, aviso);
    }
  }
}

async function enviarFoto(file) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/webp', 0.85));
  if (!blob || blob.type !== 'image/webp') throw new Error('Seu navegador não conseguiu converter a foto. Tente pelo Chrome.');
  const buf = new Uint8Array(await blob.arrayBuffer()); let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return api('/upload', 'POST', { nome: file.name.replace(/\.[^.]+$/, ''), base64: btoa(bin) });
}

/* ---------- módulos ---------- */
async function editarUnico(m) {
  const { dados, sha } = await api('/conteudo?modulo=' + m.id);
  const d = structuredClone(dados);
  let s = sha;
  const salvar = h('button', { class: 'btn', type: 'submit' }, 'Salvar e publicar');
  const f = h('form', { class: 'card' }, ...m.campos.map((c) => campo(c, d[c.id], (v) => (d[c.id] = v))), h('div', { class: 'actions' }, salvar));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); salvar.disabled = true;
    try { const r = await api('/conteudo', 'PUT', { modulo: m.id, dados: d, sha: s }); s = r.sha; publicando(); }
    catch (e) { toast(e.message, false); }
    salvar.disabled = false;
  });
  main.replaceChildren(topo(m.titulo, m.grupo), f);
}

async function listar(m) {
  const { itens } = await api('/conteudo?modulo=' + m.id);
  cache[m.id] = itens;
  const foto = (d) => d.fotos?.[0]?.imagem || d.imagem;
  main.replaceChildren(topo(m.titulo, `${m.grupo} · ${itens.length} itens`, h('button', { class: 'btn', onclick: () => editarItem(m, null) }, '+ Novo')),
    h('div', { class: 'items' }, ...itens.map((it) => h('div', { class: 'item' },
      foto(it.dados) ? h('img', { src: foto(it.dados), alt: '' }) : null,
      h('div', { class: 't' }, h('b', {}, it.dados[m.campoTitulo] || it.id), h('span', { class: 'help' }, m.idCampo ? `/servicos/${it.id}/` : `Ordem ${it.dados.ordem ?? '-'}`)),
      h('span', { class: 'tag' + (it.dados.status !== false ? ' on' : '') }, it.dados.status !== false ? 'No ar' : 'Oculto'),
      h('button', { class: 'btn sec sm', onclick: () => editarItem(m, it) }, 'Editar')))),
    itens.length ? '' : h('p', { class: 'help' }, 'Nenhum item ainda.'));
}

function editarItem(m, it) {
  const d = it ? structuredClone(it.dados) : { status: true, ordem: (cache[m.id]?.length || 0) + 1 };
  const ctx = { travado: !!it, fonteSlug: m.campos.find((c) => c.tipo === 'slug')?.de };
  if (m.idCampo) ctx.endereco = () => `/servicos/${d.slug || '…'}/`;
  const salvar = h('button', { class: 'btn', type: 'submit' }, 'Salvar e publicar');
  const f = h('form', { class: 'card' }, ...m.campos.map((c) => campo(c, d[c.id], (v) => (d[c.id] = v), ctx)),
    h('div', { class: 'actions' }, salvar, h('button', { type: 'button', class: 'btn sec', onclick: () => listar(m) }, 'Voltar'),
      it ? h('button', { type: 'button', class: 'btn bad', onclick: async () => {
        if (!confirm(`Remover "${d[m.campoTitulo] || it.id}" de vez? Dica: para só esconder, desligue "Publicado".`)) return;
        try { await api('/conteudo', 'DELETE', { modulo: m.id, id: it.id }); toast('Removido. O site atualiza em cerca de 1 minuto.'); listar(m); } catch (e) { toast(e.message, false); }
      } }, 'Remover') : null));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); salvar.disabled = true;
    try { await api('/conteudo', 'PUT', { modulo: m.id, id: it?.id, sha: it?.sha, dados: d }); publicando(); delete cache[m.id]; listar(m); }
    catch (e) { toast(e.message, false); salvar.disabled = false; }
  });
  main.replaceChildren(topo(it ? 'Editar' : 'Novo item', m.titulo), f);
}

/* ---------- conta e 2FA ---------- */
async function telaConta() {
  const e = await api('/estado'); EU = e.usuario;
  const fs = h('form', { class: 'card' }, h('h3', {}, 'Trocar senha'),
    h('label', {}, 'Senha atual', h('input', { name: 'atual', type: 'password', required: true, autocomplete: 'current-password' })),
    h('label', {}, 'Nova senha (mín. 10, letras e números)', h('input', { name: 'nova', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
    h('div', {}, h('button', { class: 'btn', type: 'submit' }, 'Salvar nova senha')));
  fs.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await api('/senha', 'POST', Object.fromEntries(new FormData(fs))); fs.reset(); toast('Senha alterada.'); } catch (er) { toast(er.message, false); } });

  const c2 = h('div', { class: 'card' }, h('h3', {}, 'Verificação em duas etapas'));
  if (EU.tem2fa) {
    const cod = h('input', { placeholder: 'Código atual de 6 dígitos', inputmode: 'numeric' });
    c2.append(msg('Ativada. Seu login pede o código do aplicativo autenticador.', true), cod,
      h('div', {}, h('button', { class: 'btn bad', onclick: async () => { try { await api('/2fa/desativar', 'POST', { codigo: cod.value }); toast('Verificação desativada.'); telaConta(); } catch (er) { toast(er.message, false); } } }, 'Desativar')));
  } else {
    c2.append(h('p', { class: 'help' }, 'Use um aplicativo como Google Authenticator ou Microsoft Authenticator. Além da senha, o login vai pedir um código que muda a cada 30 segundos.'),
      h('div', {}, h('button', { class: 'btn', onclick: async () => {
        const r = await api('/2fa/iniciar', 'POST');
        const q = qrcode(0, 'M'); q.addData(r.uri); q.make();
        const cod = h('input', { placeholder: 'Código de 6 dígitos', inputmode: 'numeric' });
        c2.replaceChildren(h('h3', {}, 'Escaneie o QR code'), h('div', { class: 'qr', html: q.createSvgTag(5, 2) }),
          h('p', { class: 'help' }, 'Sem câmera? Digite esta chave no aplicativo: ', h('b', { class: 'mono', style: 'color:var(--w)' }, r.secret)),
          cod, h('div', {}, h('button', { class: 'btn', onclick: async () => {
            try {
              const x = await api('/2fa/confirmar', 'POST', { codigo: cod.value });
              c2.replaceChildren(h('h3', {}, 'Pronto! Guarde seus códigos de recuperação'), h('p', { class: 'help' }, 'Cada código funciona uma vez, caso você perca o celular. Guarde num lugar seguro.'),
                h('div', { class: 'codes' }, ...x.codigos.map((k) => h('span', {}, k))), h('div', {}, h('button', { class: 'btn', onclick: telaConta }, 'Já guardei')));
            } catch (er) { toast(er.message, false); }
          } }, 'Confirmar')));
      } }, 'Ativar verificação')));
  }
  main.replaceChildren(topo('Minha conta', `${EU.nome} · ${EU.email}`), h('div', { style: 'display:grid;gap:18px' }, c2, fs));
}

/* ---------- usuários (admin) ---------- */
async function telaUsuarios() {
  const [{ itens }, e] = await Promise.all([api('/usuarios'), api('/estado')]);
  const exigir = h('input', { type: 'checkbox' }); exigir.checked = e.exigir2fa;
  exigir.addEventListener('change', async () => { try { await api('/config', 'POST', { exigir2fa: exigir.checked }); toast(exigir.checked ? 'Verificação em duas etapas obrigatória para todos.' : 'Verificação em duas etapas opcional.'); } catch (er) { toast(er.message, false); } });
  const novo = h('form', { class: 'card' }, h('h3', {}, 'Dar acesso a alguém'),
    h('label', {}, 'Nome', h('input', { name: 'nome', required: true })),
    h('label', {}, 'E-mail', h('input', { name: 'email', type: 'email', required: true })),
    h('label', {}, 'Senha inicial (a pessoa troca depois)', h('input', { name: 'senha', type: 'password', required: true, minlength: 10, autocomplete: 'new-password' })),
    h('label', {}, 'Perfil', h('select', { name: 'perfil' }, h('option', { value: 'editor' }, 'Editor: só conteúdo'), h('option', { value: 'admin' }, 'Administrador: tudo, inclusive usuários'))),
    h('div', {}, h('button', { class: 'btn', type: 'submit' }, 'Criar acesso')));
  novo.addEventListener('submit', async (ev) => { ev.preventDefault(); try { await api('/usuarios', 'POST', Object.fromEntries(new FormData(novo))); toast('Acesso criado.'); telaUsuarios(); } catch (er) { toast(er.message, false); } });
  const linha = (u) => h('tr', {}, h('td', {}, h('b', {}, u.nome), h('br'), h('span', { class: 'help' }, u.email)),
    h('td', {}, u.perfil === 'admin' ? 'Administrador' : 'Editor'), h('td', {}, h('span', { class: 'tag' + (u.ativo ? ' on' : '') }, u.ativo ? 'Ativo' : 'Bloqueado')),
    h('td', {}, u.tem2fa ? '2FA ✓' : '—'),
    h('td', {}, h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' },
      h('button', { class: 'btn sec sm', onclick: async () => { try { await api('/usuarios', 'PUT', { ...u, perfil: u.perfil === 'admin' ? 'editor' : 'admin' }); telaUsuarios(); } catch (er) { toast(er.message, false); } } }, u.perfil === 'admin' ? 'Tornar editor' : 'Tornar admin'),
      h('button', { class: 'btn sec sm', onclick: async () => { try { await api('/usuarios', 'PUT', { ...u, ativo: !u.ativo }); telaUsuarios(); } catch (er) { toast(er.message, false); } } }, u.ativo ? 'Bloquear' : 'Desbloquear'),
      u.tem2fa ? h('button', { class: 'btn sec sm', onclick: async () => { if (!confirm(`Remover a verificação em duas etapas de ${u.nome}? Use quando a pessoa perdeu o celular.`)) return; try { await api('/2fa/desativar', 'POST', { email: u.email }); telaUsuarios(); } catch (er) { toast(er.message, false); } } }, 'Remover 2FA') : null,
      u.email !== EU.email ? h('button', { class: 'btn bad sm', onclick: async () => { if (!confirm(`Remover o acesso de ${u.nome}?`)) return; try { await api('/usuarios', 'DELETE', { email: u.email }); telaUsuarios(); } catch (er) { toast(er.message, false); } } }, 'Remover') : null)));
  main.replaceChildren(topo('Usuários', 'Só administradores'),
    h('div', { style: 'display:grid;gap:18px' },
      h('div', { class: 'card' }, h('table', {}, h('tr', {}, h('th', {}, 'Pessoa'), h('th', {}, 'Perfil'), h('th', {}, 'Status'), h('th', {}, '2FA'), h('th', {}, '')), ...itens.map(linha))),
      h('label', { class: 'tog' }, exigir, h('span', { class: 'sw' }), h('span', {}, h('b', {}, 'Exigir verificação em duas etapas de todos'), h('br'), h('span', { class: 'help' }, 'Quem ainda não ativou será levado à tela de configuração no próximo login.'))),
      novo));
}

async function telaHistorico() {
  const { itens } = await api('/historico');
  main.replaceChildren(topo('Histórico', 'Cada "Salvar" vira uma versão. Dá para desfazer pelo GitHub.'),
    h('div', { class: 'items' }, ...itens.map((c) => h('div', { class: 'item' }, h('div', { class: 't' }, h('b', {}, c.msg), h('span', { class: 'help' }, new Date(c.data).toLocaleString('pt-BR'))), h('a', { class: 'btn sec sm', href: c.url, target: '_blank', rel: 'noopener' }, 'Ver')))));
}

iniciar();
