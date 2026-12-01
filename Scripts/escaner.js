// =====================================================================
//  LoEntrego · Escáner del código del repartidor (cámara del celular)
//  Usa el lector de códigos que trae el navegador (BarcodeDetector: Chrome y Edge en Android, Samsung Internet).
//  Donde no existe (iPhone, algunos computadores) se digita la cédula y el código de 6 dígitos,
//  o se usa un lector USB de código de barras, que escribe solo en la casilla y da Enter.
// =====================================================================
(() => {
  'use strict';
  const disponible = () => 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

  /** Abre la cámara en <video> y llama alLeer(texto) con el primer código leído. Devuelve una función para parar. */
  async function escanear(video, alLeer) {
    if (!disponible()) throw new Error('Este celular no puede escanear desde aquí: escribe la cédula y el código');
    const formatos = await BarcodeDetector.getSupportedFormats();
    if (!formatos.includes('code_128')) throw new Error('Este celular no lee este código: escribe la cédula y el código');
    const lector = new BarcodeDetector({ formats: ['code_128'] });
    const flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    video.srcObject = flujo; video.setAttribute('playsinline', ''); await video.play();
    let vivo = true;
    const parar = () => { vivo = false; flujo.getTracks().forEach((t) => t.stop()); video.srcObject = null; };
    const buscar = async () => {
      if (!vivo) return;
      try {
        const c = await lector.detect(video);
        const t = c.find((x) => /^\d{12,16}$/.test(x.rawValue));
        if (t) { navigator.vibrate?.(40); parar(); alLeer(t.rawValue); return; }
      } catch { /* cuadro sin código */ }
      setTimeout(buscar, 180);
    };
    buscar();
    return parar;
  }
  window.LEEscaner = { disponible, escanear };
})();
