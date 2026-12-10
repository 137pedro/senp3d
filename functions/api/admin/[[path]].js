// Painel SENP3D: API do painel em Cloudflare Pages Functions.
// Variáveis (Cloudflare > Pages > Settings): GITHUB_TOKEN (secreta), GITHUB_REPO, GITHUB_BRANCH, SETUP_TOKEN (secreta).
// Vínculo KV: PAINEL (usuários, sessões, travas de login e 2FA). Nada sensível vai para o GitHub.
import schema from '../../../public/admin/schema.json';

const SESSAO_H = 8;
const enc = new TextEncoder();

/* ---------- utilidades ---------- */
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
const erro = (msg, status = 400) => json({ erro: msg }, status);
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rand = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' }[c]));
const utf8b64 = (str) => { const b = enc.encode(str); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const b64utf8 = (s) => new TextDecoder().decode(unb64(s.replace(/\n/g, '')));
const igual = (a, b) => { if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
const emailOk = (e) => typeof e === 'string' && /^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$/.test(e);
const slugify = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'item';

/* ---------- senhas (PBKDF2-SHA256) ---------- */
async function hashSenha(senha, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}
const senhaForte = (s) => typeof s === 'string' && s.length >= 10 && /[a-zA-Z]/.test(s) && /\d/.test(s);

/* ---------- 2FA (TOTP) ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = (bytes) => { let bits = 0, val = 0, out = ''; for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } } if (bits > 0) out += B32[(val << (5 - bits)) & 31]; return out; };
const b32dec = (s) => { let bits = 0, val = 0; const out = []; for (const c of s.replace(/=+$/, '').toUpperCase()) { const i = B32.indexOf(c); if (i < 0) continue; val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(out); };
async function totp(secret, step) {
  const key = await crypto.subtle.importKey('raw', b32dec(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const msg = new ArrayBuffer(8); new DataView(msg).setUint32(4, step);
  const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const o = h[19] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0');
}
async function totpOk(secret, codigo) {
  if (!/^\d{6}$/.test(codigo || '')) return false;
  const s = Math.floor(Date.now() / 30000);
  for (const d of [-1, 0, 1]) if (igual(await totp(secret, s + d), codigo)) return true;
  return false;
}
const sha = async (t) => b64(await crypto.subtle.digest('SHA-256', enc.encode(t)));

/* ---------- KV ---------- */
const kvGet = async (env, k) => { const v = await env.PAINEL.get(k); return v ? JSON.parse(v) : null; };
const kvPut = (env, k, v, ttl) => env.PAINEL.put(k, JSON.stringify(v), ttl ? { expirationTtl: ttl } : undefined);
const listaUsuarios = async (env) => (await kvGet(env, 'usuarios')) || [];
const usuario = (env, email) => kvGet(env, 'u:' + email.toLowerCase());
const publico = (u) => ({ nome: u.nome, email: u.email, perfil: u.perfil, ativo: u.ativo !== false, tem2fa: !!u.totp });

/* ---------- sessão ---------- */
const cookie = (req, n) => (req.headers.get('cookie') || '').split(/;\s*/).map((c) => c.split('=')).find(([k]) => k === n)?.[1];
const COOKIE = '__Host-senp3d';
const setCookie = (v, maxAge) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
async function sessao(req, env) {
  const id = cookie(req, COOKIE);
  if (!id || !/^[\w-]{20,80}$/.test(id)) return null;
  const s = await kvGet(env, 's:' + id);
  if (!s) return null;
  const u = await usuario(env, s.email);
  if (!u || u.ativo === false) return null;
  return { id, ...s, u };
}

/* ---------- trava de login (IP e conta) ---------- */
async function travado(env, ip, email) {
  const [a, b] = await Promise.all([kvGet(env, 'rl:ip:' + ip), kvGet(env, 'rl:c:' + email)]);
  return (a?.n || 0) >= 20 || (b?.n || 0) >= 6;
}
async function falha(env, ip, email) {
  for (const k of ['rl:ip:' + ip, 'rl:c:' + email]) { const v = (await kvGet(env, k)) || { n: 0 }; v.n++; await kvPut(env, k, v, 900); }
}

/* ---------- GitHub ---------- */
async function gh(env, path, init = {}) {
  const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'painel-senp3d', 'x-github-api-version': '2022-11-28', ...(init.headers || {}) },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('GitHub ' + r.status);
  return r.status === 204 ? {} : r.json();
}
const branch = (env) => env.GITHUB_BRANCH || 'main';
const lerArquivo = async (env, path) => { const f = await gh(env, `contents/${path}?ref=${branch(env)}`); return f ? { sha: f.sha, dados: JSON.parse(b64utf8(f.content)) } : null; };
const gravar = (env, path, conteudoB64, sha, msg) =>
  gh(env, `contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: msg, content: conteudoB64, sha, branch: branch(env) }) });

/* ---------- validação pelo esquema ---------- */
const modulo = (id) => schema.modulos.find((m) => m.id === id);
function validar(campos, dados, idsRef = {}) {
  const out = {};
  for (const c of campos) {
    let v = dados?.[c.id];
    switch (c.tipo) {
      case 'toggle': v = v === true; break;
      case 'numero': v = Number(v); if (!Number.isFinite(v)) v = 0; if (c.min != null) v = Math.max(c.min, v); if (c.maxValor != null) v = Math.min(c.maxValor, v); break;
      case 'selecao': v = c.opcoes.some((o) => o.valor === v) ? v : c.opcoes[0].valor; break;
      case 'imagem': v = typeof v === 'string' && /^\/(img|uploads)\/[\w.-]+\.(webp|jpg|jpeg|png|svg)$/.test(v) ? v : ''; break;
      case 'lista': v = Array.isArray(v) ? v.slice(0, c.max || 30).map((i) => validar(c.campos, i)) : []; break;
      case 'referencias': v = Array.isArray(v) ? v.filter((x) => typeof x === 'string' && (idsRef[c.modulo] || []).includes(x)) : []; break;
      case 'slug': v = slugify(v || dados?.[c.de]); break;
      default: {
        v = typeof v === 'string' ? v.trim().slice(0, c.max || (c.tipo === 'textarea' ? 5000 : 300)) : '';
        if (v && c.padrao && !new RegExp(c.padrao).test(v)) throw new Error(`"${c.rotulo}" está num formato inválido.`);
      }
    }
    if (c.obrigatorio && (v === '' || v == null)) throw new Error(`Preencha "${c.rotulo}".`);
    out[c.id] = v;
  }
  return out;
}
async function idsDe(env, m) {
  const lst = await gh(env, `contents/${m.pasta}?ref=${branch(env)}`);
  return (lst || []).filter((f) => f.name.endsWith('.json')).map((f) => f.name.replace(/\.json$/, ''));
}

/* ---------- rotas ---------- */
export async function onRequest(ctx) {
  const { request: req, env, params } = ctx;
  const rota = '/' + (params.path || []).join('/');
  const met = req.method;
  const ip = req.headers.get('cf-connecting-ip') || '0';
  if (!env.PAINEL) return erro('Painel ainda não configurado: falta o vínculo KV "PAINEL".', 503);

  try {
    const corpo = met === 'GET' ? {} : await req.json().catch(() => ({}));

    /* públicas */
    if (rota === '/estado' && met === 'GET') {
      const s = await sessao(req, env);
      return json({ configurado: (await listaUsuarios(env)).length > 0, usuario: s ? publico(s.u) : null, csrf: s?.csrf || null, exigir2fa: !!(await kvGet(env, 'config'))?.exigir2fa });
    }

    if (rota === '/setup' && met === 'POST') {
      if ((await listaUsuarios(env)).length) return erro('O painel já foi configurado.', 403);
      if (!env.SETUP_TOKEN || !igual(corpo.token || '', env.SETUP_TOKEN)) { await falha(env, ip, 'setup'); return erro('Código de configuração inválido.', 403); }
      if (!emailOk(corpo.email) || !corpo.nome) return erro('Informe nome e e-mail válidos.');
      if (!senhaForte(corpo.senha)) return erro('A senha precisa ter pelo menos 10 caracteres, com letras e números.');
      const email = corpo.email.toLowerCase();
      await kvPut(env, 'u:' + email, { nome: String(corpo.nome).slice(0, 80), email, perfil: 'admin', ativo: true, ...(await hashSenha(corpo.senha)) });
      await kvPut(env, 'usuarios', [email]);
      return json({ ok: true });
    }

    if (rota === '/login' && met === 'POST') {
      const email = String(corpo.email || '').toLowerCase();
      if (await travado(env, ip, email)) return erro('Muitas tentativas. Aguarde 15 minutos e tente de novo.', 429);
      const u = emailOk(email) ? await usuario(env, email) : null;
      const h = await hashSenha(String(corpo.senha || ''), u?.salt || b64(new Uint8Array(16)));
      if (!u || u.ativo === false || !igual(h.hash, u.hash)) { await falha(env, ip, email); return erro('E-mail ou senha incorretos.', 401); }
      if (u.totp) {
        if (!corpo.codigo) return json({ precisa2fa: true });
        let ok = await totpOk(u.totp, corpo.codigo);
        if (!ok && u.recuperacao?.length) {
          const hc = await sha(String(corpo.codigo).trim().toUpperCase());
          const i = u.recuperacao.indexOf(hc);
          if (i >= 0) { u.recuperacao.splice(i, 1); await kvPut(env, 'u:' + email, u); ok = true; }
        }
        if (!ok) { await falha(env, ip, email); return erro('Código de verificação incorreto.', 401); }
      }
      await env.PAINEL.delete('rl:c:' + email);
      const id = rand(32), csrf = rand(24);
      await kvPut(env, 's:' + id, { email, csrf, criado: Date.now() }, SESSAO_H * 3600);
      const cfg = (await kvGet(env, 'config')) || {};
      return json({ ok: true, csrf, usuario: publico(u), configurar2fa: !!cfg.exigir2fa && !u.totp }, 200, { 'set-cookie': setCookie(id, SESSAO_H * 3600) });
    }

    /* daqui em diante: só com sessão + CSRF */
    const s = await sessao(req, env);
    if (!s) return erro('Sessão expirada. Entre de novo.', 401);
    if (met !== 'GET' && !igual(req.headers.get('x-csrf') || '', s.csrf)) return erro('Requisição recusada (CSRF).', 403);
    const admin = s.u.perfil === 'admin';

    if (rota === '/logout' && met === 'POST') {
      await env.PAINEL.delete('s:' + s.id);
      return json({ ok: true }, 200, { 'set-cookie': setCookie('', 0) });
    }

    if (rota === '/senha' && met === 'POST') {
      const h = await hashSenha(String(corpo.atual || ''), s.u.salt);
      if (!igual(h.hash, s.u.hash)) return erro('Senha atual incorreta.', 401);
      if (!senhaForte(corpo.nova)) return erro('A nova senha precisa ter pelo menos 10 caracteres, com letras e números.');
      await kvPut(env, 'u:' + s.u.email, { ...s.u, ...(await hashSenha(corpo.nova)) });
      return json({ ok: true });
    }

    /* 2FA */
    if (rota === '/2fa/iniciar' && met === 'POST') {
      const secret = b32enc(crypto.getRandomValues(new Uint8Array(20)));
      await kvPut(env, 'p2fa:' + s.u.email, { secret }, 600);
      return json({ secret, uri: `otpauth://totp/SENP3D:${encodeURIComponent(s.u.email)}?secret=${secret}&issuer=SENP3D&digits=6&period=30` });
    }
    if (rota === '/2fa/confirmar' && met === 'POST') {
      const p = await kvGet(env, 'p2fa:' + s.u.email);
      if (!p || !(await totpOk(p.secret, corpo.codigo))) return erro('Código incorreto. Confira o horário do celular e tente de novo.');
      const codigos = Array.from({ length: 8 }, () => rand(6).toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 8));
      await kvPut(env, 'u:' + s.u.email, { ...s.u, totp: p.secret, recuperacao: await Promise.all(codigos.map(sha)) });
      await env.PAINEL.delete('p2fa:' + s.u.email);
      return json({ ok: true, codigos });
    }
    if (rota === '/2fa/desativar' && met === 'POST') {
      const alvo = admin && corpo.email ? String(corpo.email).toLowerCase() : s.u.email;
      if (alvo === s.u.email && !(await totpOk(s.u.totp || '', corpo.codigo))) return erro('Informe o código atual do aplicativo.');
      const u = await usuario(env, alvo); if (!u) return erro('Usuário não encontrado.', 404);
      delete u.totp; delete u.recuperacao; await kvPut(env, 'u:' + alvo, u);
      return json({ ok: true });
    }

    /* conteúdo */
    if (rota === '/conteudo') {
      const m = modulo(new URL(req.url).searchParams.get('modulo') || corpo.modulo);
      if (!m) return erro('Módulo inválido.', 404);
      if (met === 'GET') {
        if (m.tipo === 'unico') { const f = await lerArquivo(env, m.arquivo); return json({ dados: f?.dados || {}, sha: f?.sha || null }); }
        const lst = (await gh(env, `contents/${m.pasta}?ref=${branch(env)}`)) || [];
        const itens = await Promise.all(lst.filter((f) => f.name.endsWith('.json')).map(async (f) => {
          const a = await lerArquivo(env, `${m.pasta}/${f.name}`);
          return { id: f.name.replace(/\.json$/, ''), sha: a.sha, dados: a.dados };
        }));
        itens.sort((a, b) => (a.dados.ordem ?? 0) - (b.dados.ordem ?? 0));
        return json({ itens });
      }
      const refs = {};
      for (const c of m.campos) if (c.tipo === 'referencias') refs[c.modulo] = await idsDe(env, modulo(c.modulo));
      if (met === 'PUT') {
        const dados = validar(m.campos, corpo.dados || {}, refs);
        let path, sha = corpo.sha || undefined, msg;
        if (m.tipo === 'unico') { path = m.arquivo; msg = `Painel: ${m.titulo} (${s.u.nome})`; }
        else {
          const existentes = await idsDe(env, m);
          let id = corpo.id && /^[a-z0-9-]{1,60}$/.test(corpo.id) ? corpo.id : null;
          if (m.idCampo) {
            const novoId = dados[m.idCampo];
            if (id && id !== novoId) return erro('Para mudar o endereço, crie um item novo e desligue o antigo.');
            if (!id) { if (existentes.includes(novoId)) return erro('Já existe um item com esse endereço.'); id = novoId; }
          }
          if (!id) { const base = slugify(dados[m.campoTitulo]); id = base; let n = 2; while (existentes.includes(id)) id = `${base}-${n++}`; }
          if (!corpo.id && existentes.includes(id)) return erro('Já existe um item com esse nome.');
          path = `${m.pasta}/${id}.json`; msg = `Painel: ${m.titulo} › ${dados[m.campoTitulo] || id} (${s.u.nome})`;
          if (!corpo.id) sha = undefined;
          corpo.id = id;
        }
        const r = await gravar(env, path, utf8b64(JSON.stringify(dados, null, 2) + '\n'), sha, msg);
        return json({ ok: true, id: corpo.id || null, sha: r.content.sha });
      }
      if (met === 'DELETE') {
        if (m.tipo !== 'lista' || !/^[a-z0-9-]{1,60}$/.test(corpo.id || '')) return erro('Item inválido.');
        const f = await lerArquivo(env, `${m.pasta}/${corpo.id}.json`);
        if (!f) return erro('Item não encontrado.', 404);
        await gh(env, `contents/${m.pasta}/${corpo.id}.json`, { method: 'DELETE', body: JSON.stringify({ message: `Painel: removeu ${m.titulo} › ${corpo.id} (${s.u.nome})`, sha: f.sha, branch: branch(env) }) });
        return json({ ok: true });
      }
    }

    /* foto (já reduzida e convertida para WebP no navegador) */
    if (rota === '/upload' && met === 'POST') {
      const data = String(corpo.base64 || '');
      if (data.length > 4_500_000) return erro('Foto grande demais.');
      const bytes = unb64(data);
      const webp = bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
      if (!webp) return erro('Formato inválido. Envie JPG, PNG ou WebP.');
      const nome = `${slugify(corpo.nome).slice(0, 40)}-${Date.now().toString(36)}.webp`;
      await gravar(env, `public/uploads/${nome}`, data, undefined, `Painel: foto ${nome} (${s.u.nome})`);
      return json({ ok: true, caminho: `/uploads/${nome}`, previa: `https://raw.githubusercontent.com/${env.GITHUB_REPO}/${branch(env)}/public/uploads/${nome}` });
    }

    /* histórico de publicações */
    if (rota === '/historico' && met === 'GET') {
      const c = (await gh(env, `commits?sha=${branch(env)}&per_page=12`)) || [];
      return json({ itens: c.map((x) => ({ msg: x.commit.message.split('\n')[0], data: x.commit.author.date, url: x.html_url })) });
    }

    /* usuários e configurações: só admin */
    if (rota.startsWith('/usuarios') || rota === '/config') {
      if (!admin) return erro('Só administradores podem fazer isso.', 403);
      if (rota === '/config' && met === 'POST') { await kvPut(env, 'config', { exigir2fa: corpo.exigir2fa === true }); return json({ ok: true }); }
      const lst = await listaUsuarios(env);
      if (met === 'GET') return json({ itens: (await Promise.all(lst.map((e) => usuario(env, e)))).filter(Boolean).map(publico) });
      const email = String(corpo.email || '').toLowerCase();
      if (!emailOk(email)) return erro('E-mail inválido.');
      const perfil = corpo.perfil === 'admin' ? 'admin' : 'editor';
      if (met === 'POST') {
        if (lst.includes(email)) return erro('Esse e-mail já tem acesso.');
        if (!senhaForte(corpo.senha)) return erro('A senha precisa ter pelo menos 10 caracteres, com letras e números.');
        await kvPut(env, 'u:' + email, { nome: String(corpo.nome || email).slice(0, 80), email, perfil, ativo: true, ...(await hashSenha(corpo.senha)) });
        await kvPut(env, 'usuarios', [...lst, email]);
        return json({ ok: true });
      }
      const u = await usuario(env, email); if (!u) return erro('Usuário não encontrado.', 404);
      const admins = (await Promise.all(lst.map((e) => usuario(env, e)))).filter((x) => x && x.perfil === 'admin' && x.ativo !== false);
      const ultimoAdmin = admins.length === 1 && admins[0].email === email;
      if (met === 'PUT') {
        if (ultimoAdmin && (perfil !== 'admin' || corpo.ativo === false)) return erro('É preciso manter pelo menos um administrador ativo.');
        Object.assign(u, { nome: String(corpo.nome || u.nome).slice(0, 80), perfil, ativo: corpo.ativo !== false });
        if (corpo.senha) { if (!senhaForte(corpo.senha)) return erro('A senha precisa ter pelo menos 10 caracteres, com letras e números.'); Object.assign(u, await hashSenha(corpo.senha)); }
        await kvPut(env, 'u:' + email, u);
        return json({ ok: true });
      }
      if (met === 'DELETE') {
        if (ultimoAdmin || email === s.u.email) return erro('Você não pode remover a si mesmo nem o último administrador.');
        await env.PAINEL.delete('u:' + email);
        await kvPut(env, 'usuarios', lst.filter((e) => e !== email));
        return json({ ok: true });
      }
    }

    return erro('Rota não encontrada.', 404);
  } catch (e) {
    return erro(e.message && !e.message.startsWith('GitHub') ? e.message : 'Não foi possível concluir. Tente de novo em instantes.', e.message?.startsWith('GitHub') ? 502 : 400);
  }
}
