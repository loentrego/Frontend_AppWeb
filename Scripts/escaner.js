// =====================================================================
//  LoEntrego · Escáner de códigos de barras (cámara del celular o del computador)
//  · Por defecto lee el código del repartidor (6 números). Con { validar } lee otra cosa, p. ej. la guía de 10 números.
//  · Si el navegador trae lector de códigos (BarcodeDetector: Chrome y Edge en Android) se usa ese.
//  · Si no (iPhone, computadores), se usa ZXing (libs/zxing, licencia Apache 2.0), que lee desde la cámara
//    en cualquier navegador.
//  · Siempre queda digitar los 6 números del código, o un lector USB de código de barras
//    (escribe solo en la casilla y da Enter).
// =====================================================================
(() => {
  'use strict';
  const camara = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false;
  const nativo = () => 'BarcodeDetector' in window;
  const disponible = () => camara() && (nativo() || !!window.ZXing);
  const valido = (t) => /^(\d{6}|\d{12,16})$/.test(String(t || ''));   // 6 números (o el formato viejo: cédula + 6)

  async function conNativo(video, alLeer, valido) {
    const formatos = await BarcodeDetector.getSupportedFormats();
    if (!formatos.includes('code_128')) return null;
    const lector = new BarcodeDetector({ formats: ['code_128'] });
    const flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    video.srcObject = flujo; video.setAttribute('playsinline', ''); await video.play();
    let vivo = true;
    const parar = () => { vivo = false; flujo.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
    const buscar = async () => {
      if (!vivo) return;
      try { const c = await lector.detect(video); const t = c.find((x) => valido(x.rawValue)); if (t) { navigator.vibrate?.(40); parar(); alLeer(t.rawValue); return; } } catch { /* cuadro sin código */ }
      setTimeout(buscar, 180);
    };
    buscar();
    return parar;
  }

  async function conZxing(video, alLeer, valido) {
    const Z = window.ZXing;
    const pistas = new Map();
    pistas.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_128]);
    pistas.set(Z.DecodeHintType.TRY_HARDER, true);
    const lector = new Z.BrowserMultiFormatReader(pistas, 150);
    let hecho = false;
    video.setAttribute('playsinline', '');
    await lector.decodeFromConstraints({ video: { facingMode: 'environment' }, audio: false }, video, (r) => {
      if (hecho || !r || !valido(r.getText())) return;
      hecho = true; navigator.vibrate?.(40); lector.reset(); alLeer(r.getText());
    });
    return () => { hecho = true; lector.reset(); };
  }

  /** Abre la cámara en <video> y llama alLeer(texto) con el primer código válido que lea (por defecto, el del repartidor).
   *  opciones.validar(texto) → true si sirve; opciones.manual: lo que se le pide escribir si la cámara falla. Devuelve una función para parar. */
  async function escanear(video, alLeer, { validar = valido, manual = 'los 6 números del código' } = {}) {
    if (!camara()) throw new Error(`Este dispositivo no deja usar la cámara aquí: escribe ${manual}`);
    try {
      if (nativo()) { const p = await conNativo(video, alLeer, validar); if (p) return p; }
      if (window.ZXing) return await conZxing(video, alLeer, validar);
    } catch (e) {
      if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw new Error(`Da permiso para usar la cámara, o escribe ${manual}`);
      if (e && e.name === 'NotFoundError') throw new Error(`No se encontró una cámara: escribe ${manual}`);
      throw e;
    }
    throw new Error(`No se pudo abrir el lector: escribe ${manual}`);
  }
  window.LEEscaner = { disponible, escanear };
})();
