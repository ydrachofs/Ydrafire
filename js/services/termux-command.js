// Bloco único e completo do Termux: instala todas as ferramentas,
// protege contra o Android matar o processo e sobe o servidor do Buscador
// com reinício automático se cair.
export const TERMUX_FULL_COMMAND = [
  '# ===== Ydrafire: instalação completa no Termux =====',
  'pkg update -y && pkg upgrade -y',
  'pkg install -y git python curl wget unzip zip jq termux-tools termux-api',
  'termux-setup-storage',
  '# Impede o Android de matar o Termux em segundo plano:',
  'termux-wake-lock',
  'am start -a android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS -d package:com.termux 2>/dev/null || true',
  '# Baixa ou atualiza o projeto:',
  'cd ~',
  'if [ -d Ydrafire/.git ]; then cd Ydrafire && git pull; else git clone https://github.com/ydrachofs/Ydrafire.git && cd Ydrafire; fi',
  'python --version && git --version',
  '# Sobe o servidor do Buscador com reinício automático:',
  'while true; do python termux/scanner_server.py; echo "Servidor caiu, reiniciando em 3s..."; sleep 3; done',
].join('\n');

export const TERMUX_BATTERY_TIP =
  'Se o Android ainda matar o Termux: Configurações > Apps > Termux > Bateria > ' +
  '"Sem restrições" e permita "Executar em segundo plano". Em Samsung/Xiaomi, ' +
  'também tire o Termux da lista de apps em suspensão.';
