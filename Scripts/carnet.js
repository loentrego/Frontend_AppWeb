// =====================================================================
//  LoEntrego · Carnet del repartidor: código que cambia cada 30 s + código de barras
//  · totp(secretoHex): 6 dígitos (TOTP, RFC 6238, HMAC-SHA1), igual que el servidor (api/carnet.js).
//    Se calcula en el celular, sin internet.
//  · barras(texto): SVG Code 128. Para números usa el juego C (dos dígitos por barra): el código sale
//    corto y se lee fácil desde la pantalla de un celular o con un lector USB de supermercado.
// =====================================================================
(() => {
  'use strict';
  const PASO = 30;

  async function totp(secretoHex, ms = Date.now()) {
    const llave = new Uint8Array(secretoHex.match(/../g).map((h) => parseInt(h, 16)));
    const contador = new ArrayBuffer(8);
    new DataView(contador).setBigUint64(0, BigInt(Math.floor(ms / 1000 / PASO)));
    const k = await crypto.subtle.importKey('raw', llave, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, contador));
    const o = h[h.length - 1] & 0x0f;
    const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
    return String(n % 1e6).padStart(6, '0');
  }
  const segundosRestantes = (ms = Date.now()) => PASO - (Math.floor(ms / 1000) % PASO);

  // Code 128: anchos de barra/espacio de cada símbolo
  const P = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232').split(' ');
  const PARADA = '2331112';
  function simbolos(texto) {
    const t = String(texto);
    if (/^\d+$/.test(t)) {   // juego C; si son impares, el primer dígito va en B
      const s = [];
      let i = 0;
      // Siempre empieza en B (uno o dos dígitos) y pasa a C: el lector de los navegadores (ZXing) lee mal el inicio en C
      const enB = t.length % 2 ? 1 : 2;
      s.push(104); for (; i < enB; i++) s.push(t.charCodeAt(i) - 32); s.push(99);
      for (; i < t.length; i += 2) s.push(Number(t.slice(i, i + 2)));
      return s;
    }
    return [104, ...[...t].map((c) => c.charCodeAt(0) - 32)];
  }
  function barras(texto, { alto = 80, modulo = 2, margen = 10 } = {}) {
    const s = simbolos(texto);
    const control = s.reduce((a, v, i) => a + v * (i === 0 ? 1 : i), 0) % 103;
    const patron = [...s, control].map((v) => P[v]).join('') + PARADA;
    let x = margen, rects = '';
    [...patron].forEach((w, i) => { const a = Number(w) * modulo; if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${a}" height="${alto}"/>`; x += a; });
    const ancho = x + margen;
    return `<svg class="barras" viewBox="0 0 ${ancho} ${alto}" width="${ancho}" height="${alto}" role="img" aria-label="Código de barras ${texto}" preserveAspectRatio="none"><rect width="${ancho}" height="${alto}" fill="#fff"/><g fill="#000">${rects}</g></svg>`;
  }

  window.LECarnet = { totp, barras, segundosRestantes, PASO };
})();
