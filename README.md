# Site SENP3D

Site institucional da SENP3D (Creator Lab de impressão 3D, Curitiba), com painel próprio em `/admin`.

- **Site:** Astro gerando páginas estáticas. Conteúdo em `src/data` (um JSON por item).
- **Painel:** `public/admin` (tela) + `functions/api/admin` (API em Cloudflare Pages Functions).
  Cada "Salvar" no painel vira um commit neste repositório, e a Cloudflare publica em cerca de 1 minuto.
- **Hospedagem:** Cloudflare Pages (grátis). Domínio: senp3d.com.br.

## Ligar na Cloudflare (uma vez só)

1. **Workers & Pages › Create › Pages › Connect to Git** e escolha este repositório.
   - Framework preset: **Astro**
   - Build command: `npm run build`
   - Build output directory: `dist`
2. **Criar o KV do painel:** Workers & Pages › KV › Create namespace › nome `senp3d-painel`.
3. No projeto do Pages, **Settings › Bindings › Add › KV namespace**:
   nome da variável `PAINEL`, namespace `senp3d-painel`.
4. **Settings › Variables and Secrets** (em Production):
   - `GITHUB_REPO` = `137pedro/senp3d`
   - `GITHUB_BRANCH` = `main`
   - `GITHUB_TOKEN` (tipo **Secret**): token fine-grained do GitHub só para este repositório,
     com permissão **Contents: Read and write**. Crie em GitHub › Settings › Developer settings ›
     Personal access tokens › Fine-grained tokens.
   - `SETUP_TOKEN` (tipo **Secret**): uma senha longa qualquer, usada só para criar o primeiro administrador.
5. **Deployments › Retry deployment** para as variáveis valerem.
6. **Custom domains › Set up a domain** › `senp3d.com.br` (e `www.senp3d.com.br`, se quiser).
7. Abra `https://senp3d.com.br/admin`, informe o `SETUP_TOKEN` e crie o seu acesso de administrador.
   Depois, ative a verificação em duas etapas em **Minha conta**.

Nunca coloque tokens ou senhas no código nem no chat: só nas variáveis secretas da Cloudflare.

## Painel

- **Conteúdo:** Página inicial, Produções (fotos que se revezam), Serviços (cada um gera `/servicos/<endereço>/`), Dúvidas e Avaliações.
- **Configurações:** Empresa (contatos, WhatsApp, formulário), SEO e Rastreamento (GA4, Google Ads, Pixel da Meta, aviso de cookies, verificação do Google e do Bing).
- **Conta:** troca de senha, verificação em duas etapas (QR code + códigos de recuperação), usuários (admin/editor) e histórico de publicações.
- Fotos são reduzidas (máx. 1800 px) e convertidas para WebP no navegador antes do envio.

Segurança: senhas com PBKDF2, sessão em cookie HttpOnly/Secure/SameSite=Strict, CSRF em toda alteração,
trava de login por IP e por conta, 2FA (TOTP), CSP `script-src 'self'` no painel, dados sensíveis só no KV da Cloudflare.

## Formulário de orçamento

Sem código do Formspree, o formulário abre o WhatsApp com a mensagem pronta. Para receber por e-mail,
crie um formulário grátis em formspree.io com o e-mail senp3d@gmail.com e cole o código em **Painel › Empresa**.

## Rodar localmente

```bash
npm install
npm run dev
```

## Google (SEO e indexação)

O site já sai pronto para o Google: título, descrição e imagem de compartilhamento em cada página, dados estruturados (empresa, serviços, FAQ), `robots.txt` e `sitemap-index.xml` gerados no build. O endereço `senp3d.pages.dev` é marcado como `noindex` para não competir com o domínio.

1. **Endereço único:** na Cloudflare, em *senp3d.com.br › Rules › Redirect Rules*, criar a regra pelo modelo *Redirect from WWW to Root* (301). Assim `www.senp3d.com.br` passa a levar para `senp3d.com.br`, que é o endereço oficial (canonical).
2. **Search Console:** em search.google.com/search-console, *Adicionar propriedade › Domínio › senp3d.com.br*. Como o DNS está na Cloudflare, a verificação é automática (botão *Verificar com a Cloudflare*). Se preferir a verificação por tag HTML, cole o código em *Painel › Configurações › Rastreamento › Verificação do Google*.
3. **Sitemap:** no Search Console, *Sitemaps › enviar* `https://senp3d.com.br/sitemap-index.xml`.
4. **Pedir indexação:** em *Inspeção de URL*, colar `https://senp3d.com.br/` e clicar em *Solicitar indexação* (repetir para as páginas de serviço, se quiser acelerar).
5. **Bing (opcional):** bing.com/webmasters › importar do Search Console.
