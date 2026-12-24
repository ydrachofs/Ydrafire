// Bootstrap: registra abas, gerencia ciclo de vida (mount/unmount),
// botão voltar do Android (history) e toast global via event-bus.
import { bus, EVENTS } from './core/event-bus.js';
import { store } from './core/store.js';
import { iaTab } from './tabs/ia/index.js';
import { comandosTab } from './tabs/comandos/index.js';
import { scannerTab } from './tabs/scanner/index.js';
import { configTab } from './tabs/config/index.js';

const TABS = [iaTab, scannerTab, comandosTab, configTab]; // novas abas: importar e acrescentar aqui
const mountEl = document.getElementById('tab-mount');
const barEl = document.getElementById('tab-bar');
const toastEl = document.getElementById('toast');
let active = null, unmount = null, toastTimer = null;

document.getElementById('shell-header').innerHTML =
  '<div class="logo"><img class="logo-icon" src="./assets/icon.svg" alt="">' +
  'ydra<b>fire</b><small>app modular</small></div>';

barEl.innerHTML = TABS.map((t) =>
  `<button data-tab="${t.id}"><span class="ico">${t.icon}</span>${t.label}</button>`).join('');
barEl.addEventListener('click', (e) => {
  const id = e.target.closest('[data-tab]')?.dataset.tab;
  if (id) activate(id, { push: true });
});

bus.on(EVENTS.TOAST, (msg) => {
  toastEl.textContent = msg; toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
});

function activate(id, { push = false } = {}) {
  const tab = TABS.find((t) => t.id === id) ?? TABS[0];
  if (active?.id === tab.id) return;
  unmount?.(); // limpa listeners, timers e requisições da aba anterior
  active = tab;
  unmount = tab.mount(mountEl);
  for (const b of barEl.children) b.classList.toggle('active', b.dataset.tab === tab.id);
  store.set('shell.activeTab', tab.id);
  if (push) history.pushState({ tab: tab.id }, '', '#' + tab.id);
  bus.emit(EVENTS.TAB_CHANGED, { id: tab.id });
  window.scrollTo(0, 0);
}

// Botão voltar: volta de aba sem perder estado; na primeira aba, sai do app.
window.addEventListener('popstate', (e) => activate(e.state?.tab ?? TABS[0].id));

const initial = location.hash.slice(1) || store.get('shell.activeTab', TABS[0].id);
history.replaceState({ tab: initial }, '', '#' + initial);
activate(initial);
