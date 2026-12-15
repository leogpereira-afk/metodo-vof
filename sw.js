// Service worker do Método V.O.F.
//
// REDE PRIMEIRO, cache como reserva. Os outros apps da casa servem o cache
// primeiro e dependem de alguém lembrar de subir a versão a cada publicação;
// quando esquece, a equipe fica presa na versão velha (já aconteceu: o dono
// via a v76 com a v79 no ar). Aqui a versão do servidor sempre ganha quando há
// internet, e o cache só entra sem sinal ou quando a rede demora mais de 4 s.
// Mesmo assim, suba CACHE ao mudar a lista SHELL ou a autenticação.
//
// A API NUNCA passa por aqui (supabase.co vai direto) e só o GET do próprio
// site é tratado: fontes e qualquer outro endereço seguem o caminho normal.
const CACHE = 'vof-shell-v7';
const SHELL = ['./', './index.html', './styles.css', './metodo.css', './config.js', './auth.js', './entrada-google.js',
  './store.js', './jornada-conteudo.js', './jornada-sync.js', './metodo.js', './app.js', './manifest.webmanifest', './favicon.svg', './icone-192.png', './icone-512.png',
  './assets/vof/conquista-primeiro.webp', './assets/vof/conquista-ritmo.webp', './assets/vof/conquista-base.webp', './assets/vof/conquista-trilha.webp',
  // As duas marcas da capa e da sala: sem elas, fora do ar a capa perde a logo.
  // As páginas do caderno (p0xx.jpg) carregam sob demanda e entram no cache ao abrir.
  './assets/vof/logo-vof.png', './assets/vof/logo-leonardo-goncalves.png',
  './assets/vof/jornada-equipe.webp', './assets/vof/jornada-metodo.webp', './assets/vof/jornada-pessoas.webp',
  './assets/vof/jornada-comercial.webp', './assets/vof/jornada-operacao.webp', './assets/vof/jornada-financas.webp',
  './assets/vof/nav-apostila.svg',
  './assets/vof/nav-apresentacao.svg',
  './assets/vof/nav-conquista.svg',
  './assets/vof/nav-diagnostico.svg',
  './assets/vof/nav-dinamicas.svg',
  './assets/vof/nav-financas.svg',
  './assets/vof/nav-gestores.svg',
  './assets/vof/nav-inicio.svg',
  './assets/vof/nav-metodo.svg',
  './assets/vof/nav-operacao.svg',
  './assets/vof/nav-pessoas.svg',
  './assets/vof/nav-plano.svg',
  './assets/vof/nav-turmas.svg',
  './assets/vof/nav-venda.svg'];

// O build preenche os hashes dos arquivos estáticos. Em desenvolvimento,
// sem hashes, a instalação continua buscando cada arquivo atualizado.
const INTEGRIDADE = {};
async function instalar() {
  const cache = await caches.open(CACHE);
  // O cache HTTP pode poupar a segunda transferência. A integridade é
  // conferida pelo navegador até para respostas locais e para o HTML.
  const verificar = Object.keys(INTEGRIDADE).length && 'integrity' in Request.prototype;
  const pedidos = await Promise.all(SHELL.map(async url => {
    if (!verificar) return new Request(url, {cache:'reload'});
    const integrity = INTEGRIDADE[url];
    if (!integrity) throw Error('Recurso sem integridade: ' + url);
    // Conferir sem rede antes de começar o lote. Um recurso antigo não
    // interrompe transferências já iniciadas dos demais arquivos.
    try {
      const local = await fetch(new Request(url, {integrity, mode:'same-origin', cache:'only-if-cached'}));
      if (local.ok && !local.redirected && local.status !== 206) {
        return new Request(url, {integrity, cache:'force-cache'});
      }
    } catch { /* Ausente ou divergente. Buscar da origem. */ }
    return new Request(url, {integrity, cache:'reload'});
  }));
  // addAll revalida os bytes e grava tudo ou nada. Mesmo sem espaço em
  // disco a versão ativa continua com os arquivos de um único pacote.
  await cache.addAll(pedidos);
  await self.skipWaiting();
}
self.addEventListener('install', e=>e.waitUntil(instalar()));


// Apaga versões velhas DESTE sistema, e só delas. O cache é por endereço, e
// os sistemas da casa moram todos em leogpereira-afk.github.io: apagar o que
// não é meu zeraria o disco dos vizinhos.
const MEU_PREFIXO = 'vof-';
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(
    ks.filter(k => k !== CACHE && k.startsWith(MEU_PREFIXO)).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});

function daRede(req, paginaCaderno) {
  // no-cache revalida com o servidor (ETag): barato e sempre atual. A
  // navegação vai como veio: ela não aceita opções novas e não pode receber
  // resposta redirecionada de um fetch feito aqui.
  const pedido = req.mode === 'navigate' ? fetch(req) : fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
  return pedido.then(resp => {
    // O instalador é o único responsável por substituir a casca inteira.
    if (paginaCaderno && resp && resp.ok && resp.status !== 206 && resp.type === 'basic' && !resp.redirected) {
      const copia = resp.clone();
      caches.open(CACHE).then(c => c.put(req, copia)).catch(() => {});
    }
    return resp;
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('supabase.co')) return;   // API sempre fresca, nunca do cache
  if (url.origin !== self.location.origin) return;    // só o próprio site
  const base = new URL('./', self.location.href);
  if (!url.pathname.startsWith(base.pathname)) return;
  const caminho = url.pathname.slice(base.pathname.length);
  const paginaCaderno = /^assets\/vof\/p\d+\.jpg$/.test(caminho);
  if (!paginaCaderno && !SHELL.includes('./' + caminho)) return;
  e.respondWith(new Promise(resolve => {
    let respondido = false;
    const responder = r => { if (!respondido && r) { respondido = true; resolve(r); } };
    const doCache = () => caches.match(req, { cacheName:CACHE, ignoreSearch: true });
    const lenta = setTimeout(() => { doCache().then(responder); }, 4000);
    daRede(req, paginaCaderno).then(r => { clearTimeout(lenta); responder(r); })
      .catch(() => { clearTimeout(lenta); doCache().then(hit => responder(hit || Response.error())); });
  }));
});
