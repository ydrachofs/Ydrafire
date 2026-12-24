// Configuração padrão da aba IA (o usuário pode trocar o endpoint na tela;
// o valor escolhido fica salvo no store).
export const IA_CONFIG = {
  defaultEndpoint: '', // ex.: https://seu-proxy.exemplo.com/persona
  timeoutMs: 30000,
  retries: 2,
  maxHistory: 100, // mensagens guardadas localmente
};
