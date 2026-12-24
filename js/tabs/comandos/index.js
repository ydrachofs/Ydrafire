import { store } from '../../core/store.js';
import { bus, EVENTS } from '../../core/event-bus.js';
import { copyText } from '../../core/clipboard.js';
import { buildCloneCommand } from '../../services/command-builder.js';
import { renderComandosView } from './view.js';

export const comandosTab = {
  id: 'comandos', label: 'Comandos', icon: '⌨️',
  mount(root) {
    const state = { url: store.get('comandos.url', ''), command: '' };
    const view = renderComandosView(root, state, {
      onUrl(v) { state.url = v; store.set('comandos.url', v); },
      onBuild() {
        try { state.command = buildCloneCommand(state.url); view.showCommand(state.command); }
        catch (e) { state.command = ''; view.showCommand(''); bus.emit(EVENTS.TOAST, e.message); }
      },
      async onCopy() {
        if (!state.command) return;
        bus.emit(EVENTS.TOAST, await copyText(state.command)
          ? 'Comando copiado! Cola no Termux.' : 'Não consegui copiar — seleciona o texto manualmente.');
      },
    });
    if (state.url) { try { state.command = buildCloneCommand(state.url); view.showCommand(state.command); } catch {} }
    return () => view.destroy();
  },
};
