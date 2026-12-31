// QR miniaturizado para consoles estreitos (ex.: Enzonic).
//
// O qrcode-terminal com { small: true } so reduz a altura: a largura
// continua 1 caractere por modulo, entao num console pequeno a linha
// quebra, o desenho desloca e o QR fica corrompido/ilegivel.
//
// Aqui cada caractere representa um bloco 2x2 de modulos (quadrantes
// Unicode), cortando largura E altura pela metade: um QR de 57 modulos
// vira ~31 colunas, que cabe em qualquer console.

const QUADRANTS = [
  " ", // 0000
  "▘", // TL
  "▝", // TR
  "▀", // TL+TR
  "▖", // BL
  "▌", // TL+BL
  "▞", // TR+BL
  "▛", // TL+TR+BL
  "▗", // BR
  "▚", // TL+BR
  "▐", // TR+BR
  "▜", // TL+TR+BR
  "▄", // BL+BR
  "▙", // TL+BL+BR
  "▟", // TR+BL+BR
  "█", // todos
];

// modules: { size, data } no formato do pacote `qrcode`
// (qrcode.create(texto).modules), data[y * size + x] = 1 p/ modulo preto.
export function renderMiniQr(modules, { quietZone = 2 } = {}) {
  const size = modules?.size;
  const data = modules?.data;
  if (!Number.isInteger(size) || size <= 0 || !data) {
    throw new Error("renderMiniQr: modules invalido");
  }
  const total = size + quietZone * 2;
  const isBlack = (x, y) => {
    const mx = x - quietZone;
    const my = y - quietZone;
    if (mx < 0 || my < 0 || mx >= size || my >= size) return false;
    return Boolean(data[my * size + mx]);
  };

  const lines = [];
  for (let y = 0; y < total; y += 2) {
    let line = "";
    for (let x = 0; x < total; x += 2) {
      const bits =
        (isBlack(x, y) ? 1 : 0) |
        (isBlack(x + 1, y) ? 2 : 0) |
        (isBlack(x, y + 1) ? 4 : 0) |
        (isBlack(x + 1, y + 1) ? 8 : 0);
      line += QUADRANTS[bits];
    }
    lines.push(line);
  }
  return lines.join("\n");
}
