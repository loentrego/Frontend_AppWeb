// =====================================================================
//  LoEntrego · AppWeb — Núcleo compartido (comercio y repartidor)
//
//  ⚠️ DATOS DE PRUEBA: mientras no exista el backend, los pedidos viven
//  en el navegador (localStorage) y los comparten el panel del comercio y
//  el del repartidor. Al conectar la API, reemplazar `store` por llamadas
//  a los endpoints; el resto de la interfaz no necesita cambiar.
// =====================================================================
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // ---------- Sesión ----------
  // En app.loentrego.com se pregunta al servidor quién entró (GET /api/yo, cookie de sesión).
  // Sin sesión vuelve al login; si es de otro rol, va a su propia pantalla. En GitHub Pages: modo prueba.
  const REAL = /(^|\.)loentrego\.com$/.test(location.hostname);
  const ROL_PAGINA = /Pages-repartidor/.test(location.pathname) ? 'repartidor' : 'comercio';
  const PAGINA = { repartidor: 'Pages-repartidor.html', comercio: 'Pages-stores.html' };
  const iniciales = (n) => String(n || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();
  const celularBonito = (v) => String(v || '').replace(/\D/g, '').replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3');
  const YO = REAL
    ? (document.documentElement.style.visibility = 'hidden',
      fetch('/api/yo', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((yo) => {
          if (yo.rol !== ROL_PAGINA) { location.replace(PAGINA[yo.rol] || '../index.html'); return new Promise(() => {}); }
          return yo;
        })
        .catch(() => { location.replace('../index.html'); return new Promise(() => {}); }))
    : Promise.resolve({ nombre: ROL_PAGINA === 'repartidor' ? 'Repartidor de prueba' : 'Comercio de prueba', usuario: 'prueba', celular: '', correo: '' });
  // Mis datos tal como vienen del servidor (para editarlos) y pintados en cada [data-yo]
  let yoActual = {};
  function pintarYo(yo) {
    yoActual = { ...yoActual, ...yo };
    const u = yoActual;
    const v = { nombre: u.nombre, iniciales: iniciales(u.nombre), usuario: '@' + u.usuario, celular: celularBonito(u.celular) || '—', correo: u.correo || '—',
      direccion: [u.direccion, u.detalle].filter(Boolean).join(' · ') || '—' };
    $$('[data-yo]').forEach((el) => { if (v[el.dataset.yo] !== undefined) el.textContent = v[el.dataset.yo]; });
  }
  // Cómo imprime sus guías (Mi cuenta → Guías e impresión): se guarda en la cuenta; sin servidor (modo prueba) en este navegador
  const K_PREFS = 'loentrego-guia-prefs';
  function prefsGuia() {
    let local = {};
    try { local = JSON.parse(localStorage.getItem(K_PREFS)) || {}; if (localStorage.getItem('loentrego-guia-version') === 'color' && !local.version) local.version = 'color'; } catch { /* modo privado */ }
    const version = yoActual.guia_version || local.version || 'tinta';
    const columnas = Number(yoActual.guia_columnas || local.columnas || 2) === 1 ? 1 : 2;
    return { version, columnas };
  }
  const qsGuia = (pr) => `version=${pr.version === 'color' ? 'color' : 'tinta'}&columnas=${pr.columnas === 1 ? 1 : 2}`;
  async function guardarPrefsGuia(cambio) {   // cambio: { version } o { columnas }
    const antes = prefsGuia(), nuevo = { ...antes, ...cambio };
    try { localStorage.setItem(K_PREFS, JSON.stringify(nuevo)); } catch { /* modo privado */ }
    yoActual = { ...yoActual, guia_version: nuevo.version, guia_columnas: nuevo.columnas };
    document.dispatchEvent(new CustomEvent('le:prefs-guia', { detail: nuevo }));
    if (!REAL) return nuevo;
    try { pintarYo(await apiPedir('PATCH', '/api/yo', { guia_version: nuevo.version, guia_columnas: nuevo.columnas })); }
    catch (e) {   // no se pudo guardar: vuelve a como estaba
      yoActual = { ...yoActual, guia_version: antes.version, guia_columnas: antes.columnas };
      document.dispatchEvent(new CustomEvent('le:prefs-guia', { detail: antes }));
      throw e;
    }
    return nuevo;
  }
  document.addEventListener('DOMContentLoaded', () => YO.then((yo) => {
    pintarYo(yo);
    document.dispatchEvent(new CustomEvent('le:prefs-guia', { detail: prefsGuia() }));
    document.documentElement.style.visibility = '';
  }));

  // ---------- Catálogos ----------
  // Zonas y tarifas: mismas que publica la web (Frontend_MainWeb)
  const ZONAS = {
    bogota: { nombre: 'Bogotá', tarifa: 10000 },
    funza: { nombre: 'Funza', tarifa: 10000 },
    soacha: { nombre: 'Soacha', tarifa: 10000 },
  };
  // En el servidor: las áreas activas de la base con su tarifa (las de arriba son solo para GitHub Pages)
  const ZONAS_LISTAS = !REAL ? Promise.resolve() : fetch('/api/publico/info?sitio=app').then((r) => (r.ok ? r.json() : null)).then((d) => {
    if (!d || !Array.isArray(d.areas) || !d.areas.length) return;
    Object.keys(ZONAS).forEach((k) => delete ZONAS[k]);
    d.areas.forEach((a) => { ZONAS['a' + a.id] = { nombre: a.nombre, tarifa: Number(a.tarifa) || 0 }; });
  }).catch(() => {});

  // Ciclo de vida del pedido (cadena de custodia). `paso` = posición en la mini-ruta (0..4)
  const ESTADOS = {
    por_recoger:  { label: 'Por recoger',  paso: 0, tono: 'wait' },
    recogido:     { label: 'Recogido',     paso: 1, tono: 'move' },
    en_bodega:    { label: 'En bodega',    paso: 2, tono: 'wait' },
    en_reparto:   { label: 'En reparto',   paso: 3, tono: 'move' },
    devolucion:   { label: 'Devolución',   paso: 3, tono: 'fail' },
    entregado:    { label: 'Entregado',    paso: 4, tono: 'ok' },
    no_entregado: { label: 'Devuelto al comercio', paso: -1, tono: 'fail' },
    cancelado:    { label: 'Cancelado',    paso: -1, tono: 'fail' },
  };
  const FLUJO = ['por_recoger', 'recogido', 'en_bodega', 'en_reparto', 'entregado'];
  const FINALES = ['entregado', 'no_entregado', 'cancelado'];
  const FALLIDOS = ['no_entregado', 'cancelado'];
  // Guía de 10 dígitos en bloques, como un celular: 100 000 0008
  const formatGuia = (g) => (/^\d{10}$/.test(String(g)) ? `${String(g).slice(0, 3)} ${String(g).slice(3, 6)} ${String(g).slice(6)}` : String(g || ''));

  // Mismos motivos que la base (motivo_evento); "otro" exige escribir qué pasó
  const MOTIVOS = {
    no_contesta: 'No contesta',
    direccion_errada: 'Dirección errada',
    rechazado: 'Rechazó el pedido',
    ausente: 'No había nadie',
    reprogramado: 'Pidió otro día',
    otro: 'Otro motivo',
  };

  // ---------- Utilidades ----------
  const money = (n) => '$' + Number(n || 0).toLocaleString('es-CO');
  const parseMoney = (v) => Number(String(v).replace(/\D/g, '')) || 0;
  const digits = (v) => String(v).replace(/\D/g, '');
  const formatPhone = (v) => {
    const d = digits(v).slice(0, 10);
    return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 10)].filter(Boolean).join(' ');
  };
  const isPhoneCO = (v) => /^3\d{9}$/.test(digits(v)); // celular colombiano
  const initials = (name) => String(name).trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const escapeHTML = (str) => String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => new Date().toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false });
  // Fecha de entrega: la programada; si ya se entregó, el día en que se entregó de verdad
  const fechaTxt = (d) => d.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' });
  const fechaEntrega = (o) => (o.estado === 'entregado' && o.cerrado_en ? fechaTxt(new Date(Date.parse(o.cerrado_en) - 2 * 3600e3)) : o.fecha_entrega ? fechaTxt(new Date(o.fecha_entrega + 'T12:00:00-05:00')) : '—');
  // Cómo llegar: abre Google Maps (la app del celular, o maps.google.com en el computador) con la ruta hasta la dirección
  const mapsUrl = (o) => 'https://maps.google.com/?daddr=' + encodeURIComponent([o.direccion, ZONAS[o.zona]?.nombre, 'Colombia'].filter(Boolean).join(', '));

  // ---------- Pedidos ----------
  // Sin datos de ejemplo: la app arranca vacía. Con la API, los pedidos llegan de GET /api/pedidos.
  const KEY = 'loentrego-pedidos-v3';   // v3: sin datos de ejemplo (lo guardado antes se ignora)
  const SEED = [];

  // Pedidos guardados con el formato viejo (LE-1042) pasan a 3 letras + 7 números (LOE-0001042)
  const migrarCodigo = (o) => (o && /^LE-\d+$/.test(o.codigo) ? { ...o, codigo: 'LOE-' + o.codigo.slice(3).padStart(7, '0') } : o);

  // ---------- Pedidos reales (app.loentrego.com) ----------
  // La lista vive en memoria y se pide a la API: GET /api/comercio/pedidos o /api/repartidor/pedidos.
  // Cada cambio va a la API y la respuesta (lo que quedó en la base) reemplaza al pedido en la lista.
  const API_ROL = ROL_PAGINA;   // 'comercio' | 'repartidor'
  let CACHE = [];
  const HISTORIAL = new Map();   // pedidos que se han consultado en el historial
  // Hora de un paso del pedido: "14:05" si fue hoy; "dom 20 dic · 14:05" si fue otro día (así un pedido que cruza
  //  días nunca parece ir hacia atrás en el tiempo). Todo en hora de Bogotá.
  const diaBog = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  const hora = (iso) => {
    if (!iso) return null;
    const d = new Date(iso), hh = d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
    return diaBog(d) === diaBog(new Date()) ? hh : `${d.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/Bogota' }).replace(',', '').replace(' de ', ' ')} · ${hh}`;
  };
  function aUI(p) {
    const h = [['por_recoger', hora(p.creado)]];
    if (p.recogido_en) h.push(['recogido', hora(p.recogido_en)]);
    if (p.en_bodega_en) h.push(['en_bodega', hora(p.en_bodega_en)]);
    if (p.en_camino_en) h.push(['en_reparto', hora(p.en_camino_en)]);
    if (p.estado === 'devolucion' && p.novedad) h.push(['devolucion', hora(p.novedad.ocurrido)]);
    if (FINALES.includes(p.estado)) h.push([p.estado, hora(p.cerrado_en)]);
    return {
      ...p, historial: h, nombre: p.destinatario_nombre, telefono: p.destinatario_telefono, zona: '',
      motivo: p.novedad ? p.novedad.motivo : null, nota: p.novedad ? p.novedad.nota : null,
    };
  }
  async function apiPedir(metodo, ruta, cuerpo) {
    const res = await fetch(ruta, { method: metodo, credentials: 'same-origin', headers: cuerpo ? { 'Content-Type': 'application/json' } : {}, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    const j = await res.json().catch(() => ({}));
    if (res.status === 401) { location.replace('../index.html'); throw new Error('Tu sesión terminó'); }
    if (!res.ok) { const e = new Error(j.mensaje || `Error ${res.status}`); e.campos = j.campos || {}; e.estado = res.status; throw e; }
    return j;
  }
  // Descarga un PDF de la API; si algo falla, se muestra el mensaje del servidor
  async function descargar(ruta, nombre) {
    const res = await fetch(ruta, { credentials: 'same-origin' });
    if (res.status === 401) { location.replace('../index.html'); throw new Error('Tu sesión terminó'); }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).mensaje || `Error ${res.status}`);
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: (/filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '') || [])[1] || nombre });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // ---------- Imprimir: abre directo la ventana de impresión del sistema (AirPrint en iPhone) ----------
  //  En computador se imprime el PDF tal cual (vectorial). En celular/tablet los navegadores no imprimen un PDF
  //  dentro de la página, así que se pasa cada hoja a imagen (pdf.js, 200 ppp: códigos nítidos) y se imprime eso.
  //  La web no puede imprimir sin confirmar: siempre queda un toque en "Imprimir" (por seguridad del navegador).
  const esMovil = () => /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let pdfjs = null;
  async function cargarPdfjs() {
    if (pdfjs) return pdfjs;
    const base = new URL('../libs/pdfjs/', location.href).href;
    pdfjs = await import(base + 'pdf.min.js');
    pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
    return pdfjs;
  }
  function marcoDeImpresion() {
    document.getElementById('le-imprimir')?.remove();
    const f = Object.assign(document.createElement('iframe'), { id: 'le-imprimir', title: 'Impresión' });
    f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    return f;
  }
  // Computador: el visor de PDF del navegador dentro de un marco oculto. Si el navegador no lo muestra (lo descarga
  //  o tarda), devuelve false y se usa el camino de imágenes, que sirve en todos.
  async function imprimirPdfNativo(datos) {
    const marco = marcoDeImpresion(), url = URL.createObjectURL(new Blob([datos], { type: 'application/pdf' }));
    const cargo = await new Promise((ok) => { const t = setTimeout(() => ok(false), 4000); marco.onload = () => { clearTimeout(t); ok(true); }; marco.src = url; document.body.append(marco); });
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (!cargo) { marco.remove(); return false; }
    await new Promise((r) => setTimeout(r, 300));   // el visor termina de pintar
    try { marco.contentWindow.focus(); marco.contentWindow.print(); return true; }
    catch { marco.remove(); return false; }
  }
  // iPhone/iPad: Safari y sobre todo la app instalada en la pantalla de inicio no dejan usar window.print().
  //  Ahí se abre la hoja de compartir con el PDF, que trae "Imprimir" (AirPrint). Safari exige que compartir salga
  //  directo de un toque: si traer el PDF tardó y lo rechaza, queda listo y el siguiente toque lo abre al instante.
  const esIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const LISTOS = new Map();   // ruta → { archivo, hasta }
  async function compartirParaImprimir(ruta, nombre) {
    const listo = LISTOS.get(ruta);
    let archivo = listo && listo.hasta > Date.now() ? listo.archivo : null;
    if (!archivo) {
      const res = await fetch(ruta, { credentials: 'same-origin' });
      if (res.status === 401) { location.replace('../index.html'); throw new Error('Tu sesión terminó'); }
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).mensaje || `Error ${res.status}`);
      archivo = new File([await res.blob()], nombre, { type: 'application/pdf' });
      LISTOS.set(ruta, { archivo, hasta: Date.now() + 120000 });
    }
    if (!navigator.canShare?.({ files: [archivo] })) return false;
    try { await navigator.share({ files: [archivo], title: 'Guías LoEntrego' }); LISTOS.delete(ruta); }
    catch (e) {
      if (e.name === 'AbortError') { LISTOS.delete(ruta); return true; }   // la cerró sin imprimir
      if (e.name === 'NotAllowedError') { const err = new Error('Guías listas: toca imprimir otra vez'); err.reintentar = true; throw err; }
      throw e;
    }
    return true;
  }
  async function imprimir(ruta, nombre = 'guias.pdf') {
    if (esIOS() && navigator.canShare && await compartirParaImprimir(ruta, nombre)) return;
    const res = await fetch(ruta, { credentials: 'same-origin' });
    if (res.status === 401) { location.replace('../index.html'); throw new Error('Tu sesión terminó'); }
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).mensaje || `Error ${res.status}`);
    const datos = await res.arrayBuffer();
    if (!esMovil() && await imprimirPdfNativo(datos)) return;
    const marco = marcoDeImpresion();
    const lib = await cargarPdfjs();
    const doc = await lib.getDocument({ data: datos }).promise;
    const hojas = [];
    let tam = null;
    for (let i = 1; i <= doc.numPages; i++) {
      const pag = await doc.getPage(i), base = pag.getViewport({ scale: 1 }), vista = pag.getViewport({ scale: 200 / 72 });
      tam ||= `${(base.width / 72).toFixed(3)}in ${(base.height / 72).toFixed(3)}in`;
      const lienzo = Object.assign(document.createElement('canvas'), { width: Math.round(vista.width), height: Math.round(vista.height) });
      const ctx = lienzo.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, lienzo.width, lienzo.height);
      await pag.render({ canvasContext: ctx, viewport: vista }).promise;
      hojas.push(URL.createObjectURL(await new Promise((r) => lienzo.toBlob(r, 'image/png'))));
      lienzo.width = lienzo.height = 0;   // libera memoria en celulares
    }
    doc.destroy();
    marco.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><title>Guías LoEntrego</title><style>@page{size:${tam};margin:0}html,body{margin:0}
      img{display:block;width:100%;height:auto;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style></head>
      <body>${hojas.map((u) => `<img src="${u}" alt="">`).join('')}</body></html>`;
    await new Promise((ok) => { marco.onload = ok; document.body.append(marco); });
    await Promise.all([...marco.contentDocument.images].map((im) => im.decode().catch(() => {})));
    marco.contentWindow.focus(); marco.contentWindow.print();
    setTimeout(() => hojas.forEach((u) => URL.revokeObjectURL(u)), 60000);
  }
  const avisar = () => document.dispatchEvent(new CustomEvent('le:orders', { detail: CACHE }));
  const poner = (p) => { const o = aUI(p); const i = CACHE.findIndex((x) => x.id === o.id); if (i >= 0) CACHE[i] = o; else CACHE.unshift(o); avisar(); return o; };
  async function cargar() {
    CACHE = (await apiPedir('GET', `/api/${API_ROL}/pedidos`)).pedidos.map(aUI);
    avisar();
  }

  const store = {
    real: REAL,
    cargar,
    // Comercio
    async crear(d) { return poner(await apiPedir('POST', '/api/comercio/pedidos', d)); },
    async cotizar(direccion, municipio) { return apiPedir('POST', '/api/comercio/cotizar', { direccion, municipio }); },
    async diasConPedidos(mes) { return (await apiPedir('GET', `/api/comercio/historial/dias?mes=${mes}`)).dias; },
    // version: 'tinta' (blanco y negro) o 'color'
    async descargarGuia(id, pr = prefsGuia()) { return descargar(`/api/comercio/pedidos/${id}/guia?${qsGuia(pr)}`, 'guia.pdf'); },
    async descargarGuiasDelDia(pr = prefsGuia()) { return descargar(`/api/comercio/guias?${qsGuia(pr)}`, 'guias.pdf'); },
    async imprimirGuia(id, pr = prefsGuia()) { return imprimir(`/api/comercio/pedidos/${id}/guia?${qsGuia(pr)}`, 'guia.pdf'); },
    async imprimirGuiasDelDia(pr = prefsGuia()) { return imprimir(`/api/comercio/guias?${qsGuia(pr)}`, 'guias-de-hoy.pdf'); },
    // Historial: todos los pedidos, de a 30; dia (AAAA-MM-DD) deja solo los creados ese día
    async historial({ dia = '', ver = '', buscar = '', despuesDe = '' } = {}) {
      const r = await apiPedir('GET', `/api/comercio/historial?${new URLSearchParams({ dia, ver, buscar, despues_de: despuesDe })}`);
      const pedidos = r.pedidos.map(aUI);
      pedidos.forEach((o) => HISTORIAL.set(o.id, o));
      return { pedidos, hayMas: r.hay_mas };
    },
    async cancelar(id) { return poner(await apiPedir('POST', `/api/comercio/pedidos/${id}/cancelar`)); },
    // Editar un pedido mientras está por recoger: { direccion | destinatario_telefono | notas }
    async editarPedido(id, cambios) {
      if (REAL) return poner(await apiPedir('PATCH', `/api/comercio/pedidos/${id}`, cambios));
      const list = this.all(), o = list.find((x) => x.id === id);
      if (o) { if ('direccion' in cambios) o.direccion = cambios.direccion; if ('destinatario_telefono' in cambios) o.telefono = cambios.destinatario_telefono; if ('notas' in cambios) o.notas = cambios.notas; this.save(list); }
      return o;
    },
    // Mis datos de contacto (y, el comercio, dónde le recogen)
    async editarYo(cambios) { return REAL ? apiPedir('PATCH', '/api/yo', cambios) : { ...cambios }; },
    // Entregar al repartidor: ver a quién y cuántos, y confirmar con un toque
    // codigo: los 6 números que se escanean; pase: lo que devuelve la verificación (20 min para confirmar con calma)
    async verRepartidor({ codigo, pase }) { return apiPedir('GET', `/api/comercio/repartidor?${pase ? 'pase=' + encodeURIComponent(pase) : 'codigo=' + encodeURIComponent(codigo)}`); },
    async entregarARepartidor(pase, ids) { const r = await apiPedir('POST', '/api/comercio/entregar', { pase, ids }); await cargar(); return r; },
    async carnet() { return apiPedir('GET', '/api/repartidor/carnet'); },
    // Repartidor
    async cambiarEstado(id, estado, extra = {}) { return poner(await apiPedir('POST', `/api/repartidor/pedidos/${id}/estado`, { estado, ...extra })); },
    async subirFoto(id, tipo, imagen) { return apiPedir('POST', `/api/repartidor/pedidos/${id}/foto`, { tipo, imagen }); },
    async novedad(id, motivo, nota) { return poner(await apiPedir('POST', `/api/repartidor/pedidos/${id}/novedad`, { motivo, nota })); },
    // Fase de entrega: escanea la guía del paquete en bodega y queda a su nombre, en reparto (en el orden de escaneo)
    async tomar(codigo) { return REAL ? poner(await apiPedir('POST', '/api/repartidor/tomar', { codigo })) : this.tomarPrueba(codigo); },
    all() {
      if (REAL) return CACHE.slice();
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) {
          const list = JSON.parse(raw);
          if (Array.isArray(list) && list.some((o) => /^LE-\d+$/.test(o?.codigo))) { const m = list.map(migrarCodigo); localStorage.setItem(KEY, JSON.stringify(m)); return m; }
          return list;
        }
      } catch { /* sin almacenamiento */ }
      return structuredClone(SEED);
    },
    save(list) {
      try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* modo privado */ }
      document.dispatchEvent(new CustomEvent('le:orders', { detail: list }));
    },
    get(id) { return this.all().find((o) => o.id === id) || HISTORIAL.get(id); },
    add(order) {
      const list = this.all();
      const n = String(100000000 + list.length + 1), dv = (10 - [...n].reverse().reduce((s, c, i) => { let d = Number(c); if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } return s + d; }, 0) % 10) % 10;
      const full = { id: 'p' + Date.now(), codigo: n + dv, estado: 'por_recoger', historial: [['por_recoger', now()]], ...order };
      list.unshift(full);
      this.save(list);
      return full;
    },
    setEstado(id, estado, extra = {}) {
      const list = this.all();
      const o = list.find((x) => x.id === id);
      if (!o) return null;
      o.estado = estado;
      o.historial = [...(o.historial || []), [estado, now()]];
      Object.assign(o, extra);
      this.save(list);
      return o;
    },
    // Modo prueba: lo mismo que la API, con los pedidos del navegador
    tomarPrueba(codigo) {
      const o = this.all().find((x) => x.codigo === codigo);
      if (!o) throw new Error('No hay un pedido con esa guía');
      if (o.estado === 'en_reparto') throw new Error('Ese pedido ya está en tu ruta');
      if (o.estado !== 'en_bodega') throw new Error('Ese pedido no está en bodega');
      return this.setEstado(o.id, 'en_reparto', { repartidor: 'r1', entrega_asignado_en: new Date().toISOString() });
    },
    remove(id) { this.save(this.all().filter((o) => o.id !== id)); },
    reset() {
      try { localStorage.removeItem('loentrego-demo-extras-v1'); } catch { /* */ } // el admin vuelve a cargar sus pedidos extra
      this.save(structuredClone(SEED));
    },
  };

  // En el servidor: primera carga al saber quién entró, y luego cada 30 s mientras la app esté a la vista
  if (REAL) {
    YO.then(() => cargar().catch((e) => toast(e.message, 'error')));
    setInterval(() => { if (!document.hidden) cargar().catch(() => {}); }, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) cargar().catch(() => {}); });
  }

  // Otra pestaña (p. ej. el repartidor) cambió los pedidos
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) document.dispatchEvent(new CustomEvent('le:orders', { detail: store.all() }));
  });

  // ¿Hay una versión nueva publicada? Se baja esta misma página sin ninguna caché y se comparan las versiones
  //  (?v=…) de sus scripts y estilos con las que tiene cargadas la página. También se pide al service worker revisar.
  async function hayVersionNueva() {
    try {
      navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
      const res = await fetch(location.pathname, { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) return false;
      const html = await res.text();
      const versiones = (txt) => [...txt.matchAll(/[\w-]+\.(?:js|css)\?v=[\w.-]+/g)].map((m) => m[0]).sort().join('|');
      const actuales = versiones([...document.querySelectorAll('script[src],link[rel="stylesheet"][href]')].map((el) => el.getAttribute('src') || el.getAttribute('href')).join(' '));
      return !!actuales && versiones(html) !== actuales;
    } catch { return false; }
  }

  // ---------- Arrastrar hacia abajo para actualizar (celular y tablet) ----------
  //  Desde arriba de la lista, se arrastra: aparece un círculo con la flecha que gira según cuánto bajes;
  //  al pasar el punto (UMBRAL) vibra y se pone verde; al soltar gira mientras trae los pedidos y muestra ✓.
  //  Perillas: UMBRAL (px reales de arrastre para actualizar), TOPE (lo máximo que baja el círculo), RESISTE (0–1).
  (() => {
    const UMBRAL = 72, TOPE = 120, RESISTE = 0.5;
    const zona = document.querySelector('.app-scroll');
    if (!zona || !(navigator.maxTouchPoints > 0 || 'ontouchstart' in window)) return;
    const ptr = document.createElement('div');
    ptr.className = 'ptr'; ptr.setAttribute('aria-hidden', 'true');
    ptr.innerHTML = `<svg viewBox="0 0 24 24"><path class="ptr-arco" d="M20 12a8 8 0 1 1-2.34-5.66"/><path class="ptr-punta" d="M20 3.5v4.8h-4.8"/><path class="ptr-ok" d="M7.5 12.5l3 3 6-6.5"/></svg>`;
    document.body.append(ptr);
    const vivo = document.createElement('p'); vivo.className = 'visually-hidden'; vivo.setAttribute('aria-live', 'polite'); document.body.append(vivo);
    let y0 = null, dy = 0, ocupado = false, paso = false;
    const bloqueado = () => document.documentElement.dataset.disp === 'escritorio' || ocupado
      || document.querySelector('.sheet-overlay[data-state="open"]') || (document.getElementById('foco') && !document.getElementById('foco').hidden);
    const pintar = (d, giro) => {
      const r = zona.getBoundingClientRect(), k = Math.min(1, d / UMBRAL);
      ptr.style.setProperty('--top', `${r.top}px`);
      ptr.style.setProperty('--y', `${Math.min(TOPE, d) - 46}px`);
      ptr.style.setProperty('--k', k.toFixed(3));
      ptr.style.setProperty('--giro', `${giro ?? d * 2.6}deg`);
      ptr.classList.toggle('listo', d >= UMBRAL);
    };
    const soltar = () => { ptr.classList.remove('activo', 'listo', 'girando', 'hecho'); ptr.classList.add('vuelve'); pintar(0, 0);
      setTimeout(() => ptr.classList.remove('vuelve'), 320); };
    zona.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || zona.scrollTop > 0 || bloqueado()) { y0 = null; return; }
      y0 = e.touches[0].clientY; dy = 0; paso = false;
    }, { passive: true });
    zona.addEventListener('touchmove', (e) => {
      if (y0 == null) return;
      const bruto = e.touches[0].clientY - y0;
      if (bruto <= 0 || zona.scrollTop > 0) { if (dy) { dy = 0; soltar(); } return; }
      e.preventDefault();                       // que no rebote la página mientras se tira
      dy = Math.min(TOPE * 1.4, bruto * RESISTE + Math.max(0, bruto - UMBRAL * 2) * 0.1);
      ptr.classList.add('activo'); ptr.classList.remove('vuelve');
      pintar(dy);
      if (dy >= UMBRAL && !paso) { paso = true; navigator.vibrate?.(8); }
      if (dy < UMBRAL) paso = false;
    }, { passive: false });
    const fin = async () => {
      if (y0 == null) return;
      y0 = null;
      if (dy < UMBRAL) { if (dy) soltar(); dy = 0; return; }
      dy = 0; ocupado = true;
      ptr.classList.add('girando'); pintar(UMBRAL, 0); vivo.textContent = 'Actualizando…';
      const t0 = performance.now();
      // Primero: ¿hay una versión nueva de la app? Si la hay, se recarga la página entera (trae el código nuevo).
      if (await hayVersionNueva()) { vivo.textContent = 'Actualizando la app…'; location.reload(); return; }
      try { if (REAL) await store.cargar(); else document.dispatchEvent(new CustomEvent('le:orders', { detail: store.all() })); }
      catch (e) { toast(e.message || 'No se pudo actualizar', 'error'); }
      await new Promise((r) => setTimeout(r, Math.max(0, 650 - (performance.now() - t0))));   // que el giro alcance a verse
      ptr.classList.remove('girando'); ptr.classList.add('hecho'); vivo.textContent = 'Pedidos actualizados';
      await new Promise((r) => setTimeout(r, 380));
      soltar(); ocupado = false;
    };
    zona.addEventListener('touchend', fin);
    zona.addEventListener('touchcancel', fin);
  })();

  // ---------- Piezas de interfaz ----------
  function statusPill(estado) {
    const e = ESTADOS[estado] || ESTADOS.por_recoger;
    return `<span class="status-pill" data-tono="${e.tono}">${e.label}</span>`;
  }

  // Mini-ruta de 5 paradas: por recoger → recogido → en bodega → en reparto → entregado
  function trackHTML(o) {
    const fail = FALLIDOS.includes(o.estado);
    const reached = fail
      ? Math.max(0, ...(o.historial || []).map(([e]) => ESTADOS[e]?.paso ?? 0))
      : ESTADOS[o.estado]?.paso ?? 0;
    const nodes = FLUJO.map((_, i) => {
      let cls = i <= reached ? 'done' : '';
      if (!fail && i === reached && o.estado !== 'entregado') cls += ' current';
      const ult = FLUJO.length - 1;
      if ((fail && i === ult) || (o.estado === 'devolucion' && i === reached)) cls = 'fail';
      return `<span class="track-node ${cls}" style="--i:${i}"></span>`;
    }).join('');
    return `<span class="track" data-estado="${o.estado}" style="--progress:${reached / (FLUJO.length - 1)}" aria-hidden="true">
      <span class="track-fill"></span>${nodes}
    </span>`;
  }

  // Línea de tiempo vertical (detalle del pedido)
  function timelineHTML(o) {
    const hist = Object.fromEntries((o.historial || []).map(([e, h]) => [e, h]));
    const steps = FALLIDOS.includes(o.estado)
      ? [...FLUJO.slice(0, 4).filter((e) => hist[e]), o.estado]
      : o.estado === 'devolucion' ? [...FLUJO.slice(0, 4), 'devolucion'] : FLUJO;
    return `<ol class="timeline">${steps.map((e) => {
      const done = Boolean(hist[e]);
      const cls = FALLIDOS.includes(e) ? 'fail' : done ? 'done' : 'todo';
      const extra = ['no_entregado', 'devolucion'].includes(e) && o.motivo ? ` · ${MOTIVOS[o.motivo] || ''}${o.nota ? ` (${escapeHTML(o.nota)})` : ''}` : '';
      return `<li class="tl-step ${cls}"><span class="tl-dot" aria-hidden="true"></span>
        <span class="tl-label">${ESTADOS[e].label}${extra}</span>
        <span class="tl-time">${done ? hist[e] : '—'}</span></li>`;
    }).join('')}</ol>`;
  }

  // ---------- Toast ----------
  function toast(msg, type = 'ok') {
    const region = $('#toast-region');
    if (!region) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.dataset.type = type;
    el.textContent = msg;
    region.append(el);
    setTimeout(() => {
      el.dataset.leaving = '';
      el.addEventListener('animationend', () => el.remove(), { once: true });
    }, 2600);
  }

  // ---------- Hojas inferiores ----------
  let lastFocus = null;
  // En laptop las hojas son un panel fijo a la derecha: la lista se corre para dejarle espacio (nada queda tapado)
  // En laptop las hojas son paneles a la derecha, en mosaico: el más nuevo pegado al borde y el anterior a su lado.
  //  Caben dos; si se abre un tercero, se cierra el más viejo. La lista se corre para dejarles espacio.
  const esLaptop = () => document.documentElement.dataset.disp === 'escritorio' && matchMedia('(min-width: 768px)').matches;
  // Cuántos paneles caben uno al lado del otro sin que la lista quede de menos de 380 px (cada panel, mínimo 300 px):
  //  pantalla grande (1920) → 4 · laptop o tablet horizontal (1280–1600) → 2 o 3 · tablet vertical → 1
  const RIELES = () => ($('.rail-mini') ? 84 : Math.round($('.app-hero')?.getBoundingClientRect().width || 0));   // el riel del comercio o el recuadro fijo del repartidor
  const maxPaneles = (extra = 0) => Math.max(1, Math.min(4, Math.floor((document.documentElement.clientWidth - RIELES() - extra - 380) / 300)));
  const anchoPanel = (k, extra = 0) => Math.round(Math.min(480, Math.max(300, (document.documentElement.clientWidth - RIELES() - extra - Math.max(380, 620 - 80 * k)) / k)));
  // Apilar (laptop y tablet, al estilo de Obsidian): cada ventana se puede plegar en un lomo delgado con su nombre en
  //  vertical (botón arriba a la izquierda de la ventana); tocar el lomo la despliega. Caben hasta 8 abiertas.
  //  Lo que no cabe lado a lado se pliega solo en un lomo (no se cierra).
  const K_PILA = 'loentrego-apilar';
  try { if (localStorage.getItem(K_PILA) === 'si') document.documentElement.dataset.apilar = 'si'; } catch { /* modo privado */ }
  const LOMO = 48;
  const ICONO_PLEGAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="10" y="4" width="10" height="16" rx="2.5"/><path d="M6.5 6v12M3 8v8"/></svg>';
  const tituloDe = (o) => ({
    nombre: $('.ticket-name', o)?.textContent || $('.account-name', o)?.textContent || $('.sheet-title', o)?.textContent || 'Ventana',
    guia: $('.ticket-code', o)?.textContent || '',
  });
  // Lomo: número arriba, el nombre, una línea fina y la guía en lima; la × abajo
  function piezasDe(o, num) {
    let l = $(':scope > .lomo', o);
    if (!l) {
      l = document.createElement('div');
      l.className = 'lomo';
      l.innerHTML = '<button type="button" class="lomo-abrir" data-action="enfocar-panel"><span class="lomo-n"></span><span class="lomo-nombre"></span><i class="lomo-linea" aria-hidden="true"></i><span class="lomo-guia"></span></button><button type="button" class="lomo-x" data-action="close-sheet" aria-label="Cerrar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg></button>';
      o.prepend(l);
    }
    const sh = $('.sheet', o);
    if (sh && !$(':scope > .panel-apilar', sh)) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'panel-apilar'; btn.dataset.action = 'plegar-panel';
      btn.title = 'Apilar esta ventana'; btn.setAttribute('aria-label', 'Apilar esta ventana'); btn.innerHTML = ICONO_PLEGAR;
      sh.prepend(btn);
    }
    const t = tituloDe(o);
    $('.lomo-n', l).textContent = num || '';
    $('.lomo-nombre', l).textContent = t.nombre;
    $('.lomo-guia', l).textContent = t.guia;
    l.toggleAttribute('data-sin-guia', !t.guia);
    $('.lomo-abrir', l).setAttribute('aria-label', `Ver ${t.nombre}${t.guia ? ' · ' + t.guia : ''}`);
  }
  let preferida = null;   // la que se acaba de abrir o desplegar: no se pliega para hacerle espacio a otra
  function marcarPanel() {
    let abiertas = $$('.sheet-overlay[data-state="open"]:not(.pantalla)').sort((a, b) => (a._abierta || 0) - (b._abierta || 0));
    const raiz = document.documentElement.style, app = $('.app');
    $$('.sheet-overlay[data-state="closed"]').forEach((o) => { o._plegada = false; o.removeAttribute('data-lomo'); });
    if (!esLaptop()) {
      abiertas.forEach((o) => { o.style.removeProperty('--tx'); o.style.zIndex = ''; o.removeAttribute('data-lomo'); });
      ['--panel-w', '--pila-w', '--paneles'].forEach((k) => raiz.removeProperty(k));
      app?.classList.toggle('panel-abierto', false);
      return;
    }
    if (abiertas.length > 8) { closeSheet(abiertas[0]); return; }   // closeSheet vuelve a llamar aquí
    const rielDer = 0;
    raiz.setProperty('--riel-der', rielDer + 'px');
    // Lo que no cabe desplegado: se pliega si se está apilando (o ya hay algo plegado); si no, se cierra el más viejo
    const plegando = () => true;   // siempre se apila: cada ventana tiene su botón y lo que no cabe se pliega solo (nunca se cierra)
    const lomos = () => abiertas.filter((o) => o._plegada).length;
    let desplegadas = abiertas.filter((o) => !o._plegada);
    while (desplegadas.length > maxPaneles(lomos() * LOMO)) {
      const o = desplegadas.find((x) => x !== preferida) || desplegadas[0];
      if (plegando()) { o._plegada = true; desplegadas = desplegadas.filter((x) => x !== o); } else { closeSheet(o); return; }
    }
    const vw = document.documentElement.clientWidth, n = lomos();
    const W = desplegadas.length ? anchoPanel(desplegadas.length, n * LOMO) : 0;
    raiz.setProperty('--panel-w', (W || 400) + 'px');
    const vis = abiertas.map((o) => (o._plegada ? LOMO : W)), total = vis.reduce((x, y) => x + y, 0);
    let x = vw - rielDer - total;
    let nLomo = 0;
    abiertas.forEach((o, i) => {
      piezasDe(o, o._plegada ? ++nLomo : 0);
      o.style.setProperty('--tx', `${x - (vw - rielDer - (W || 400))}px`);
      o.style.zIndex = String(300 + i);
      o.toggleAttribute('data-lomo', !!o._plegada);
      x += vis[i];
    });
    raiz.setProperty('--pila-w', `${total + rielDer}px`);
    raiz.setProperty('--paneles', String(abiertas.length));
    app?.classList.toggle('panel-abierto', abiertas.length > 0);
    app?.classList.toggle('paneles-2', abiertas.length > 1);
    app?.classList.toggle('paneles-3', desplegadas.length > 2 || (desplegadas.length > 1 && n > 0) || n > 2);
    $('.pila-btn')?.setAttribute('aria-pressed', String(document.documentElement.dataset.apilar === 'si'));
    if (!abiertas.length) $$('[data-activo]').forEach((el) => el.removeAttribute('data-activo'));
  }
  function enfocarPanel(o) { o._plegada = false; preferida = o; marcarPanel(); $('.sheet', o)?.focus({ preventScroll: true }); }
  addEventListener('resize', () => { if (esLaptop()) marcarPanel(); });

  function openSheet(id) {
    const overlay = document.getElementById(id);
    if (!overlay) return;
    lastFocus = document.activeElement;
    if (overlay.dataset.state !== 'open') overlay._abierta = performance.now();
    overlay.dataset.state = 'open';
    overlay._plegada = false; preferida = overlay;
    $('.sheet', overlay)?.focus({ preventScroll: true });
    window.LoEntregoMotion?.sheetOpened(overlay);
    marcarPanel();
    document.dispatchEvent(new CustomEvent('le:sheet-open', { detail: overlay }));
  }
  function closeSheet(overlay) {
    if (!overlay || overlay.dataset.state !== 'open') return;
    overlay.dataset.state = 'closed';
    marcarPanel();
    document.dispatchEvent(new CustomEvent('le:sheet-close', { detail: overlay }));
    lastFocus?.focus?.({ preventScroll: true });
  }
  const closeAllSheets = () => $$('.sheet-overlay[data-state="open"]').forEach(closeSheet);

  // ---------- Acciones por delegación (data-action) ----------
  const actions = {
    'open-sheet': (el) => openSheet(el.dataset.target),
    'close-sheet': (el) => closeSheet(el.closest('.sheet-overlay')),
    'close-sheet-bg': (el, e) => { if (e.target === el) closeSheet(el); },
    // Lápiz de Mi cuenta: edita ahí mismo (el del detalle del pedido lo maneja cada página)
    'edit-field': (el) => editarCuenta(el),
    'edit-cancel': (el) => cerrarEdicion(el.closest('.detail-row')),
    'enfocar-panel': (el) => enfocarPanel(el.closest('.sheet-overlay')),
    'plegar-panel': (el) => { const o = el.closest('.sheet-overlay'); o._plegada = true; if (preferida === o) preferida = null; marcarPanel(); },
    apilar: () => {
      const si = document.documentElement.dataset.apilar !== 'si';
      if (si) document.documentElement.dataset.apilar = 'si'; else delete document.documentElement.dataset.apilar;
      try { localStorage.setItem(K_PILA, si ? 'si' : 'no'); } catch { /* modo privado */ }
      const abiertas = $$('.sheet-overlay[data-state="open"]:not(.pantalla)').sort((a, b) => (a._abierta || 0) - (b._abierta || 0));
      abiertas.forEach((o, i) => { o._plegada = si && i < abiertas.length - 1; });   // apilar: todas menos la última · desapilar: todas abiertas
      marcarPanel();
      toast(si ? 'Ventanas apiladas: toca un lomo para verlo' : 'Ventanas lado a lado');
    },
    'reset-demo': () => { store.reset(); toast('Datos de prueba restablecidos'); },
    logout: () => {
      localStorage.removeItem('auth_token');
      const ir = () => { window.location.href = '../index.html'; };
      if (/(^|\.)loentrego\.com$/.test(location.hostname)) fetch('/api/salir', { method: 'POST', credentials: 'same-origin' }).finally(ir); else ir();
    },
  };
  const on = (name, fn) => { actions[name] = fn; };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const fn = actions[el.dataset.action];
    if (fn) fn(el, e);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = $$('.sheet-overlay[data-state="open"]').pop();
    if (open) closeSheet(open);
  });

  // Carruseles de filtros: el degradado aparece solo del lado donde hay más contenido
  function bindFades(el) {
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      el.toggleAttribute('data-scrolled', el.scrollLeft > 2);
      el.toggleAttribute('data-end', el.scrollLeft >= max - 2);
    };
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }
  document.addEventListener('DOMContentLoaded', () => $$('.filters').forEach(bindFades));

  // ---------- Editar en línea (el renglón se vuelve un campo con Guardar / Cancelar) ----------
  //  op: { valor, tipo: 'text' | 'tel' | 'email' | 'area', max, ayuda, guardar(v) → promesa (lanza con e.campos o e.message) }
  function editarEnLinea(btn, op) {
    const row = btn.closest('.detail-row');
    if (!row || row.classList.contains('editando')) return;
    $$('.detail-row.editando').forEach(cerrarEdicion);
    const etiqueta = $('dt', row)?.textContent || '';
    const campo = op.tipo === 'area'
      ? `<textarea class="edit-input" rows="2" maxlength="${op.max || 300}" aria-label="${escapeHTML(etiqueta)}">${escapeHTML(op.valor || '')}</textarea>`
      : `<input class="edit-input" type="${op.tipo || 'text'}" ${op.tipo === 'tel' ? 'inputmode="numeric" autocomplete="tel"' : ''} maxlength="${op.max || 120}" value="${escapeHTML(op.valor || '')}" aria-label="${escapeHTML(etiqueta)}">`;
    const form = document.createElement('form');
    form.className = 'edit-form';
    form.noValidate = true;
    form.innerHTML = `<label class="edit-label">${escapeHTML(etiqueta)}</label>${campo}
      ${op.ayuda ? `<p class="edit-ayuda">${escapeHTML(op.ayuda)}</p>` : ''}
      <p class="edit-error" role="alert" hidden></p>
      <div class="edit-acciones"><button type="button" class="btn btn-ghost" data-action="edit-cancel">Cancelar</button><button type="submit" class="btn btn-primary">Guardar</button></div>`;
    row.classList.add('editando');
    row.append(form);
    const input = $('.edit-input', form);
    input.focus();
    try { input.setSelectionRange(input.value.length, input.value.length); } catch { /* email no deja mover el cursor */ }
    form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); cerrarEdicion(row); btn.focus(); } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = input.value.trim(), enviar = $('[type=submit]', form), err = $('.edit-error', form);
      if (v === String(op.valor || '').trim()) { cerrarEdicion(row); return; }
      enviar.disabled = true; enviar.setAttribute('aria-busy', 'true'); err.hidden = true;
      try { await op.guardar(v); cerrarEdicion(row); toast('Cambio guardado'); }
      catch (x) {
        err.textContent = Object.values(x.campos || {})[0] || x.message || 'No se pudo guardar';
        err.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus();
      } finally { enviar.disabled = false; enviar.removeAttribute('aria-busy'); }
    });
  }
  function cerrarEdicion(row) {
    if (!row) return;
    row.classList.remove('editando');
    $('.edit-form', row)?.remove();
  }
  // Mi cuenta: dirección de recogida (comercio), celular y correo
  function editarCuenta(btn) {
    const campo = btn.dataset.campo;
    const op = {
      direccion: { valor: yoActual.direccion, max: 120, ayuda: 'Aquí te recogen los pedidos. Los que ya creaste conservan su tarifa.' },
      celular: { valor: yoActual.celular, tipo: 'tel', max: 14 },
      correo: { valor: yoActual.correo, tipo: 'email', max: 120 },
    }[campo];
    if (!op) return;
    editarEnLinea(btn, { ...op, guardar: async (v) => {
      const c = campo === 'celular' ? { celular: v.replace(/\D/g, '') } : { [campo]: v };
      if (c.celular !== undefined && !/^3\d{9}$/.test(c.celular)) throw Object.assign(new Error('Celular de 10 dígitos que empiece por 3'), { campos: {} });
      pintarYo(await store.editarYo(c));
    } });
  }

  // Mi cuenta (comercio y repartidor): menú → submenús (Mis datos, Guías e impresión…) y de vuelta
  const NIVEL = (v) => ({ menu: 0, ajustes: 1 }[v] ?? 2);   // menú → ajustes → cada tipo de ajuste
  function irCuenta(vista) {
    $$('#sheet-account .cuenta-vista').forEach((v) => {
      const es = v.dataset.vista === vista;
      v.hidden = !es;
      if (es) { v.classList.remove('entra-der', 'entra-izq'); void v.offsetWidth; v.classList.add(NIVEL(vista) < NIVEL(irCuenta.antes) ? 'entra-izq' : 'entra-der'); }
    });
    irCuenta.antes = vista;
    $('#sheet-account .sheet')?.scrollTo?.(0, 0);
  }
  actions['cuenta-ir'] = (el) => irCuenta(el.dataset.vista);
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-target="sheet-account"]')) irCuenta('menu'); }, true);
  // Riel izquierdo en laptop y tablet (comercio y repartidor): se abre encima de la lista solo con la flecha de abajo
  const abrirHero = (si) => { $('.app-hero')?.classList.toggle('abierta', si); $('.rail-abrir')?.setAttribute('aria-expanded', String(si)); };
  actions['hero-toggle'] = () => abrirHero(!$('.app-hero')?.classList.contains('abierta'));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('.app-hero.abierta')) abrirHero(false); });

  // ---------- Celebraciones: viven en celebra.js (el mismo archivo de los formularios de registro) ----------
  const celebrar = (op) => (window.Celebra ? window.Celebra.fiesta(op) : Promise.resolve());
  const chispa = (op) => window.Celebra?.chispa(op);

  window.LE = {
    $, $$, ZONAS, ZONAS_LISTAS, ESTADOS, FLUJO, FINALES, FALLIDOS, MOTIVOS, REAL, YO, formatGuia,
    money, parseMoney, digits, formatPhone, isPhoneCO, initials, escapeHTML, now, mapsUrl, fechaEntrega, fechaTxt,
    store, statusPill, trackHTML, timelineHTML, toast, openSheet, closeSheet, closeAllSheets, on, editarEnLinea, cerrarEdicion, esLaptop, enfocarPanel, celebrar, chispa,
    prefsGuia, guardarPrefsGuia,
  };
})();
