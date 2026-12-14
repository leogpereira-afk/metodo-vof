// Entrada com Google no Método V.O.F.
//
// O trecho compartilhado (entrada-google.js) pede o crachá do sistema "vof"
// e grava em vof_cracha. A senha continua na equipe-auth. Nomes e tokens
// daqui são inventados: nenhum client id real, nenhum JWT de produção.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { montar, crachaFalso, servidorFalso, assentar, ler } from './helpers/casca.mjs';

const CLIENT = 'cliente-teste.apps.googleusercontent.com';
const AVISO_BOTAO = /Não consegui carregar o botão do Google/;

function json(status, corpo) {
  return { ok: status >= 200 && status < 300, status, json: async () => JSON.parse(JSON.stringify(corpo)) };
}
function servidorGoogle(hooks) {
  const base = servidorFalso({ dados: { turmas: [], empresas: [], planos: [], diagnosticos: [] } });
  const original = base.fetch;
  base.fetch = async (url, init) => {
    const corpo = JSON.parse(init && init.body ? init.body : '{}');
    if (String(url).includes('/acesso-entrar')) {
      if (corpo.action === 'entrarGoogle') return hooks.entrarGoogle(corpo);
      return hooks.config ? hooks.config(corpo) : json(200, { clientId: CLIENT });
    }
    if (hooks.equipe && String(url).endsWith('/equipe-auth')) return hooks.equipe(corpo);
    return original(url, init);
  };
  return base;
}
function googleFalso(opcoes = {}) {
  const gis = {
    inits: [],
    render: null,
    desligou: false,
    botao: null,
    initialize(op) {
      gis.inits.push({ auto: op.auto_select === true, id: op.client_id });
      if (op.auto_select && opcoes.credencial) queueMicrotask(() => op.callback({ credential: opcoes.credencial }));
      else gis.botao = op.callback;
    },
    prompt(fn) {
      if (!opcoes.dispensar) return;
      fn({
        isNotDisplayed() { return true; },
        isSkippedMoment() { return false; },
        isDismissedMoment() { return false; },
        getNotDisplayedReason() { return 'opt_out_or_no_session'; },
      });
    },
    cancel() {},
    disableAutoSelect() { gis.desligou = true; },
    renderButton(el, op) { gis.render = op; el.setAttribute('data-botao-google', 'sim'); },
  };
  return { accounts: { id: gis }, gis };
}
function falharScript(document) {
  const head = document.head;
  const original = head.appendChild.bind(head);
  head.appendChild = el => {
    const posto = original(el);
    const src = el && el.getAttribute && el.getAttribute('src');
    if (src && src.includes('accounts.google.com') && typeof el.onerror === 'function') {
      queueMicrotask(() => el.onerror());
    }
    return posto;
  };
}

test('o trecho pede o sistema vof, grava vof_cracha e tem teto de 8 segundos', () => {
  const fonte = ler('entrada-google.js');
  assert.match(fonte, /entrarSistema/);
  assert.match(fonte, /aoSair/);
  assert.match(fonte, /acesso-entrar/);
  assert.match(fonte, /8000/);
  assert.match(fonte, /impresilk_google_sem_auto/);
  assert.doesNotMatch(fonte, /eyJ[A-Za-z0-9_-]{20,}/);
  assert.match(ler('app.js'), /EntradaGoogle\.entrarSistema\('vof', AUTH\.CHAVE\)/);
  assert.match(ler('app.js'), /EntradaGoogle\.aoSair\(\)/);
  assert.match(ler('index.html'), /entrada-google\.js/);
});

test('com Google aprovado, a abertura entra sem mostrar o login e grava vof_cracha', async () => {
  const token = crachaFalso({ nome: 'Facilitadora de Teste', papel: 'facilitador' });
  let idToken = '';
  const servidor = servidorGoogle({
    entrarGoogle(corpo) {
      idToken = corpo.idToken;
      return json(200, { ok: true, crachas: { vof: { token }, painel: { token: 'outro-sistema' } } });
    },
  });
  const p = montar({ servidor });
  assert.match(p.texto(), /Entrando…/);
  assert.equal(p.document.querySelector('#form-login'), null);
  assert.equal(p.document.querySelector('#lg-u'), null);
  p.sandbox.google = googleFalso({ credencial: 'credencial-teste' });
  await assentar();
  assert.equal(idToken, 'credencial-teste');
  assert.equal(p.memoria.get('vof_cracha'), token, 'só o crachá do vof, no lugar de sempre');
  assert.equal(p.memoria.has('impresilk_google_sem_auto'), false);
  assert.equal(p.document.querySelector('#form-login'), null);
  assert.equal(p.document.querySelector('[data-quem-nome]').textContent, 'Facilitadora de Teste');
  assert.equal(JSON.parse(p.memoria.get('vof_user')).via, 'painel');
  assert.equal(p.servidor.doSync('rev').length > 0, true, 'entrou de verdade e pediu os dados');
});

test('sem sessão Google, a senha fica recolhida e o botão é a porta da frente', async () => {
  const p = montar({ servidor: servidorGoogle({ entrarGoogle: () => json(401, { motivo: 'nao_vinculada' }) }) });
  p.sandbox.google = googleFalso({ dispensar: true });
  await assentar();
  const form = p.document.querySelector('#form-login');
  const abrir = p.document.querySelector('#lg-abrir-senha');
  assert.equal(form.hasAttribute('hidden'), true);
  assert.equal(abrir.tagName, 'BUTTON');
  assert.equal(abrir.getAttribute('type'), 'button');
  assert.equal(abrir.getAttribute('aria-expanded'), 'false');
  assert.equal(abrir.getAttribute('aria-controls'), 'form-login');
  assert.match(abrir.textContent, /Não tem Google\? Entrar com usuário e senha/);
  assert.equal(p.document.querySelector('#lg-google-botao').getAttribute('data-botao-google'), 'sim');
  assert.equal(p.sandbox.google.gis.inits.some(i => i.auto === true), true);
  assert.equal(p.sandbox.google.gis.render.locale, 'pt-BR');
  abrir.click();
  assert.equal(form.hasAttribute('hidden'), false);
  assert.equal(abrir.getAttribute('aria-expanded'), 'true');
  assert.equal(p.document.activeElement, p.document.querySelector('#lg-u'));
  abrir.click();
  assert.equal(form.hasAttribute('hidden'), true);
  assert.equal(abrir.getAttribute('aria-expanded'), 'false');
});

test('vínculo pendente não grava crachá, mostra o recado e abre a senha', async () => {
  const p = montar({ servidor: servidorGoogle({
    entrarGoogle: () => json(403, { ok: false, motivo: 'pendente', erro: 'Seu vínculo com o Google aguarda aprovação.' }),
  }) });
  p.sandbox.google = googleFalso({ credencial: 'credencial-pendente' });
  await assentar();
  assert.equal(p.memoria.has('vof_cracha'), false);
  assert.match(p.texto(), /aguarda aprovação/);
  assert.equal(p.document.querySelector('#form-login').hasAttribute('hidden'), false);
  assert.equal(p.document.querySelector('#lg-abrir-senha').getAttribute('aria-expanded'), 'true');
  assert.equal(p.document.querySelector('[data-quem-nome]'), null);
});

test('sem client id, ou com o script do Google bloqueado, a senha abre com um aviso', async () => {
  const semId = montar({ servidor: servidorGoogle({ config: () => json(200, { clientId: '' }) }) });
  await assentar();
  assert.match(semId.texto(), AVISO_BOTAO);
  assert.equal(semId.document.querySelector('#form-login').hasAttribute('hidden'), false);
  assert.equal(semId.document.querySelector('#lg-u') !== null, true);
  assert.equal(semId.document.querySelector('#lg-google').hasAttribute('hidden'), true);
  assert.equal(semId.servidor.doSync().length, 0);

  const bloqueado = montar({ servidor: servidorGoogle({ entrarGoogle: () => json(401, {}) }) });
  falharScript(bloqueado.document);
  await assentar();
  assert.match(bloqueado.texto(), AVISO_BOTAO);
  assert.equal(bloqueado.document.querySelector('#form-login').hasAttribute('hidden'), false);
  assert.equal(bloqueado.document.querySelector('#lg-abrir-senha').getAttribute('aria-expanded'), 'true');
  assert.equal(bloqueado.memoria.has('vof_cracha'), false);
});

test('depois do Sair a próxima abertura não entra sozinha, e a senha continua valendo', async () => {
  const tokenSenha = crachaFalso({ exp: Math.floor(Date.now() / 1000) + 7200 });
  const logins = [];
  const servidor = servidorGoogle({
    entrarGoogle: () => json(200, { ok: true, crachas: { vof: { token: crachaFalso() } } }),
    equipe(corpo) {
      if (corpo.acao !== 'login') return json(200, { ok: true, usuario: 'zz_facilitadora', nome: 'Facilitadora de Teste', papel: 'facilitador' });
      logins.push(corpo);
      return json(200, { token: tokenSenha, usuario: 'zz_facilitadora', nome: 'Facilitadora de Teste', papel: 'facilitador', trocarSenha: false });
    },
  });
  const p = montar({ cracha: crachaFalso(), servidor });
  await assentar();
  const g = googleFalso();
  p.sandbox.google = g;
  p.run('STORE.contarRascunhos = () => 1');
  p.document.querySelector('[data-sair]').click();
  await assentar();
  assert.equal(g.gis.desligou, false, 'cancelar a saída não desliga o automático');
  assert.equal(p.memoria.has('impresilk_google_sem_auto'), false);
  assert.equal(p.memoria.has('vof_cracha'), true);
  p.document.querySelector('#overlays [data-fechar]').click();
  await assentar();
  assert.equal(p.document.querySelector('#overlays dialog'), null, 'cancelar a saída fecha a pergunta');
  p.document.querySelector('[data-sair]').click();
  await assentar();
  p.document.querySelector('#overlays [data-sim]').click();
  await assentar();
  assert.equal(g.gis.desligou, true);
  assert.equal(p.memoria.get('impresilk_google_sem_auto'), '1');
  assert.equal(p.memoria.has('vof_cracha'), false);
  assert.equal(p.document.querySelector('#lg-u') !== null, true);

  const deNovo = montar({ servidor, memoria: p.memoria });
  deNovo.sandbox.google = googleFalso({ credencial: 'nao-deve-entrar' });
  assert.equal(deNovo.document.querySelector('#form-login') !== null, true);
  assert.doesNotMatch(deNovo.texto(), /Entrando/);
  await assentar();
  assert.equal(deNovo.sandbox.google.gis.inits.some(i => i.auto === true), false);
  assert.equal(deNovo.memoria.has('vof_cracha'), false);

  deNovo.document.querySelector('#lg-abrir-senha').click();
  const u = deNovo.document.querySelector('#lg-u');
  u.value = 'zz_facilitadora';
  deNovo.evento(u, 'input');
  deNovo.document.querySelector('#lg-s').value = 'senha-da-casa';
  deNovo.evento(deNovo.document.querySelector('#form-login'), 'submit');
  await assentar();
  assert.equal(logins.length, 1);
  assert.equal(logins[0].acao, 'login');
  assert.equal(logins[0].sistema, 'vof');
  assert.equal(logins[0].usuario, 'zz_facilitadora');
  assert.equal(deNovo.memoria.get('vof_cracha'), tokenSenha);
  assert.equal(JSON.parse(deNovo.memoria.get('vof_user')).via, 'login');
  assert.equal(deNovo.document.querySelector('#form-login'), null);
});
