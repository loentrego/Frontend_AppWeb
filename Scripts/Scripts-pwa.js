// ============ PWA: registro del Service Worker ============
// Funciona desde cualquier carpeta: calcula la ruta de sw.js a partir
// de la ubicación de este script (Scripts/ → raíz del proyecto).
(() => {
  'use strict';
  if (!('serviceWorker' in navigator)) return;

  const script = document.currentScript;
  const swUrl = new URL('../sw.js', script ? script.src : location.href);

  // Cuando entra un service worker nuevo (se publicó una versión), la página se recarga una vez para usarla.
  //  Solo si ya había uno controlando: la primera instalación no recarga.
  const habia = !!navigator.serviceWorker.controller;
  let recargo = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!habia || recargo) return;
    if (document.querySelector('.sheet-overlay[data-state="open"]')) return;   // no cortar a alguien llenando un formulario
    recargo = true; location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register(swUrl.href)
      .then((reg) => {
        // al volver a la app (desde otra app o la pantalla de inicio) se revisa si hay versión nueva
        document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
      })
      .catch((err) => console.warn('No se pudo registrar el Service Worker:', err));
  });
})();
