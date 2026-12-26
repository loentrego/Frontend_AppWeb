// ============ PANEL DEL REPARTIDOR ============
// Usa el núcleo compartido (Scripts-app.js → window.LE) y el carnet (carnet.js → window.LECarnet).
//
// Cadena de custodia: el repartidor no cambia los pasos de recogida y bodega; los confirma quien recibe
// escaneando SU CÓDIGO (comercio y bodega). Él solo marca, en reparto: entregado o no se pudo
// (novedad → devolución con un reintento). Si el cliente aparece después, lo entrega desde la devolución.
//
// Fase de entrega: cuando ya no tiene recogidas pendientes aparece "Escanear pedidos". En bodega escanea la guía de
// cada paquete: queda a su nombre y en reparto. Luego los entrega UNO POR UNO, en el orden en que los escaneó.
(() => {
  'use strict';
  const { $, $$, initials, ZONAS, ESTADOS, FINALES, MOTIVOS, REAL, money, formatPhone, escapeHTML, mapsUrl, formatGuia,
          store, statusPill, trackHTML, timelineHTML, toast, openSheet, closeSheet, on } = window.LE;

  const COMERCIO = { nombre: 'el comercio', direccion: '', zona: '', telefono: '' };
  const comercioDe = (o) => (o.comercio
    ? { nombre: o.comercio, direccion: [o.comercio_direccion, o.comercio_detalle].filter(Boolean).join(' · '), zona: '', telefono: o.comercio_celular || '' }
    : COMERCIO);
  // Un pedido puede tener dos repartidores: el que recoge y el que entrega. Cada uno ve su parte.
  const meToca = (o) => (!REAL ? { recoger: true, entregar: true } : { recoger: !!o.me_toca_recoger, entregar: !!o.me_toca_entregar });
  // ---------- Qué le toca a él con cada pedido (su parte del recorrido) ----------
  //  recoger → llevar (a la bodega) → recibir (en bodega, lo que va a repartir) → repartir → devolver.
  //  'esperar': lo va a repartir pero aún no llega a bodega. 'hecho': su parte ya terminó (p. ej. lo entregó en
  //  bodega y lo reparte otro): sale de sus pendientes.
  function tarea(o) {
    const t = meToca(o);
    if (t.recoger && o.estado === 'por_recoger') return 'recoger';
    if (t.recoger && o.estado === 'recogido') return 'llevar';
    if (t.entregar && o.estado === 'en_bodega') return 'recibir';
    if (t.entregar && o.estado === 'en_reparto') return 'repartir';
    if (t.entregar && o.estado === 'devolucion') return 'devolver';
    if (t.entregar && ['por_recoger', 'recogido'].includes(o.estado)) return 'esperar';
    return 'hecho';
  }
  const PASOS = [
    { k: 'recoger', corto: 'Recoger' },
    { k: 'llevar', corto: 'A bodega' },
    { k: 'recibir', corto: 'Recibir' },
    { k: 'repartir', corto: 'Repartir' },
    { k: 'devolver', corto: 'Devolver' },
  ];
  const ACTIVAS = ['recoger', 'llevar', 'recibir', 'repartir', 'devolver'];
  const mioRecoger = (o) => ['recoger', 'llevar'].includes(tarea(o));
  // Fase de entrega: sin recogidas pendientes (nada por recoger ni por llevar a bodega). Solo ahí puede escanear.
  const faseEntrega = (all) => !all.some(mioRecoger);
  // Su ruta: lo que tiene en reparto, en el orden en que lo escaneó
  const hora0 = (o) => (o.entrega_asignado_en ? Date.parse(o.entrega_asignado_en) : Infinity);
  const ruta = (all) => all.filter((o) => tarea(o) === 'repartir').sort((a, b) => (hora0(a) - hora0(b)) || a.codigo.localeCompare(b.codigo));

  const FASE = { repartir: 0, devolver: 1, recoger: 2, llevar: 3, recibir: 4, esperar: 5, hecho: 6 };
  const pendientes = (all) => ordenar(all.filter((o) => ACTIVAS.includes(tarea(o)) || tarea(o) === 'esperar'));
  const ordenar = (list) => [...list].sort((a, b) => (FASE[tarea(a)] - FASE[tarea(b)]) || (tarea(a) === 'repartir' ? hora0(a) - hora0(b) : 0) || a.codigo.localeCompare(b.codigo));

  const pl = (c, a, b) => `${c} ${c === 1 ? a : b}`;
  const cobroDe = (lista) => lista.reduce((t, o) => t + (o.cobro || 0), 0);
  const entregasHechas = (all) => all.filter((x) => meToca(x).entregar && (x.historial || []).some(([e]) => e === 'en_reparto') && ['entregado', 'devolucion', 'no_entregado'].includes(x.estado)).length;

  // Bodega: una tarjeta propia (oscura), con cuántos paquetes lleva y de qué comercios, y su código para que se los reciban
  function bodegaHTML(pedidos) {
    const por = new Map();
    pedidos.forEach((o) => { const c = comercioDe(o).nombre; por.set(c, (por.get(c) || 0) + 1); });
    return `
      <article class="bodega-card">
        <div class="bodega-top">
          <span class="bodega-ico" aria-hidden="true">${PASO_ICONO.bodega}</span>
          <div><span class="prep-kicker">Entrega en</span><b>Bodega LoEntrego</b></div>
        </div>
        <div class="bodega-cifra"><b>${pedidos.length}</b><span>${pedidos.length === 1 ? 'paquete contigo' : 'paquetes contigo'}</span></div>
        <ul class="bodega-de" role="list">${[...por].map(([c, k]) => `<li><span class="prep-avatar" aria-hidden="true">${initials(c)}</span><span>${escapeHTML(c)}</span><b>${k}</b></li>`).join('')}</ul>
        <button type="button" class="btn btn-primary bodega-codigo" data-action="ver-carnet">${icon.barras}<span>Mostrar mi código en bodega</span></button>
        <p class="bodega-ayuda">En la bodega escanean tu código y te reciben todos los paquetes con un toque.</p>
        <details class="grupo-lista bodega-lista">
          <summary>Ver ${pedidos.length === 1 ? 'la guía' : `las ${pedidos.length} guías`}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
          <ul role="list">${[...pedidos].sort((a, b) => a.codigo.localeCompare(b.codigo)).map((o) => `
            <li><button type="button" data-action="open-job" data-id="${o.id}"><span class="grupo-guia">${formatGuia(o.codigo)}</span><span class="grupo-para">${escapeHTML(comercioDe(o).nombre)}</span></button></li>`).join('')}</ul>
        </details>
      </article>`;
  }
  // ---------- El día en tres pestañas libres: Recoger · Bodega · Entregar ----------
  //  La app sugiere dónde seguir, pero el repartidor se mueve entre pestañas cuando quiera (no queda atrapado en un paso).
  //  La jornada va de 2:00 a. m. a 2:00 a. m. (Bogotá), igual que en la base
  const jornada = (t) => new Date(new Date(t).getTime() - 7 * 3600e3).toISOString().slice(0, 10);
  const esHoy = (iso) => !!iso && jornada(iso) === (store.all().find((o) => o.hoy)?.hoy || jornada(Date.now()));   // la jornada de hoy la dice el servidor
  const paso_ = (o, e) => (o.historial || []).some(([x]) => x === e);
  const PASO_ICONO = {
    recoger: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5 5.6 4h12.8L20 9.5"/><path d="M4 9.5c0 1.4 1.1 2.5 2.7 2.5S9.3 10.9 9.3 9.5c0 1.4 1.2 2.5 2.7 2.5s2.7-1.1 2.7-2.5c0 1.4 1.1 2.5 2.6 2.5S20 10.9 20 9.5"/><path d="M5.5 12v8h13v-8M10 20v-4.5h4V20"/></svg>',
    bodega: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9.5 12 4l9 5.5V20H3Z"/><path d="M7 20v-7h10v7M7 16.5h10"/></svg>',
    entregar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><path d="m9.5 9.8 2.5-1.4 2.5 1.4v2.8l-2.5 1.4-2.5-1.4Z"/></svg>',
  };
  const TABS = [['recoger', 'Recoger'], ['entregar', 'Entregar']];   // la bodega no es una pestaña: es el final de Recoger y el inicio de Entregar
  let rutaBusca = '', rutaAbierta = false;   // la ruta: panel a la derecha que se abre con «Ver ruta»   // buscar dentro de la ruta (laptop)
  let tab = '';          // la pestaña que eligió él ('' = la que sugiere la app)
  let elegida = null;    // la parada de entrega que eligió (por defecto, la primera de la ruta)
  const solCod = (c) => (c ? `${c.slice(0, 3)}·${c.slice(3)}` : '');

  // Lo de hoy, contado para las pestañas
  function diaDe(all) {
    const n = Object.fromEntries([...ACTIVAS, 'esperar', 'hecho'].map((k) => [k, all.filter((o) => tarea(o) === k)]));
    n.recogidosHoy = all.filter((o) => meToca(o).recoger && (o.recogido_en ? esHoy(o.recogido_en) : !REAL && paso_(o, 'recogido')));
    n.enBodegaHoy = all.filter((o) => meToca(o).recoger && !['por_recoger', 'recogido'].includes(o.estado) && (o.en_bodega_en ? esHoy(o.en_bodega_en) : !REAL && paso_(o, 'en_bodega')));
    n.entregadas = all.filter((o) => meToca(o).entregar && paso_(o, 'en_reparto') && ['entregado', 'devolucion', 'no_entregado'].includes(o.estado));
    return n;
  }
  // Dónde le conviene seguir (la que se abre si no ha elegido otra)
  const sugerida = (n) => (n.recoger.length || n.llevar.length ? 'recoger' : 'entregar');
  function tabsHTML(n, actual, sug) {
    const cuenta = { recoger: n.recoger.length + n.llevar.length, entregar: n.repartir.length + n.devolver.length };
    return `<nav class="tabs-dia" role="tablist" aria-label="Tu día">${TABS.map(([k, t]) => `
      <button type="button" role="tab" class="tab-dia" data-action="tab" data-tab="${k}" aria-selected="${actual === k}"${k === sug && k !== actual ? ' data-sugerida' : ''}>
        <span class="tab-ico">${PASO_ICONO[k]}</span><span class="tab-txt">${t}</span>${cuenta[k] ? `<span class="tab-n">${cuenta[k]}</span>` : ''}
      </button>`).join('')}</nav>`;
  }

  // ---------- Recoger: una tarjeta por solicitud (lo que el sistema le asignó) ----------
  function solicitudes(lista) {
    const m = new Map();
    lista.forEach((o) => {
      const k = o.solicitud || comercioDe(o).nombre, c = comercioDe(o);
      const g = m.get(k) || { codigo: o.solicitud || '', ...c, pedidos: [] };
      g.pedidos.push(o); m.set(k, g);
    });
    return [...m.values()];
  }
  function solicitudHTML(g) {
    const pend = g.pedidos.filter((o) => tarea(o) === 'recoger'), total = g.pedidos.length, cobro = cobroDe(g.pedidos);
    const hecha = !pend.length;
    return `
      <article class="sol" data-hecha="${hecha}">
        <header class="sol-cab">
          <span class="sol-cod"><small>Recoger en</small></span>
          <span class="sol-estado">${hecha ? `${icon.check}Recogida` : pend.length < total ? `${total - pend.length} de ${total} recogidos` : pl(total, 'paquete', 'paquetes')}</span>
        </header>
        <h3 class="sol-com">${escapeHTML(g.nombre)}</h3>
        ${g.direccion ? `<p class="sol-dir">${escapeHTML(g.direccion)}</p>` : ''}
        ${hecha ? '' : `
        <p class="sol-meta"><b>${pl(pend.length, 'paquete', 'paquetes')}</b>${cobro ? ` · ${money(cobro)} por cobrar al entregar` : ' · todos pagados'}</p>
        <div class="sol-acc">
          <button type="button" class="btn btn-primary sol-codigo" data-action="ver-carnet">${icon.barras}<span>Mi código</span></button>
          ${g.direccion ? `<a class="sol-ico" href="${mapsUrl(g)}" target="_blank" rel="noopener" aria-label="Abrir en Maps">${icon.map}<span>Maps</span></a>` : ''}
          ${g.telefono ? `<a class="sol-ico" href="tel:+57${g.telefono}" aria-label="Llamar a ${escapeHTML(g.nombre)}">${icon.phone}</a>` : ''}
        </div>`}
        <details class="sol-guias"><summary>Ver ${total === 1 ? 'la guía' : `las ${total} guías`}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
          <ul role="list">${[...g.pedidos].sort((a, b) => a.codigo.localeCompare(b.codigo)).map((o) => `
            <li><button type="button" data-action="open-job" data-id="${o.id}"><span class="grupo-guia">${formatGuia(o.codigo)}</span><span class="grupo-para">${escapeHTML(o.nombre)}</span><span class="grupo-valor">${tarea(o) === 'recoger' ? (o.cobro > 0 ? money(o.cobro) : 'Pagado') : `${icon.check}`}</span></button></li>`).join('')}</ul>
        </details>
      </article>`;
  }
  const nota = (titulo, texto, accion = '', tono = '') => `<div class="nota-dia"${tono ? ` data-tono="${tono}"` : ''}><span class="nota-ico">${PASO_ICONO[tono === 'bodega' ? 'bodega' : tono === 'entregar' ? 'entregar' : 'recoger']}</span><div><b>${titulo}</b>${texto ? `<p>${texto}</p>` : ''}${accion}</div></div>`;
  const irA = (k, txt) => `<button type="button" class="link-btn nota-ir" data-action="tab" data-tab="${k}">${txt}${icon.flecha}</button>`;

  // Recoger: las solicitudes asignadas; al terminar, el último paso es dejarlos en la bodega (dentro de esta misma pestaña)
  function recogerHTML(n) {
    const mias = [...n.recoger, ...n.llevar, ...n.recogidosHoy.filter((o) => !n.llevar.includes(o))];
    const unicas = [...new Map(mias.map((o) => [o.id, o])).values()];
    const grupos = solicitudes(unicas);
    const pend = grupos.filter((g) => g.pedidos.some((o) => tarea(o) === 'recoger')), hechas = grupos.filter((g) => !pend.includes(g));
    if (!grupos.length) return nota('Hoy no tienes recogidas', 'Ve directo a la bodega a cargar tus entregas.', irA('entregar', 'Ir a Entregar'), 'entregar');
    // Último paso: llevar a la bodega lo que ya recogió
    const aBodega = !pend.length && n.llevar.length ? bodegaHTML(n.llevar)
      : !pend.length ? nota('Recogidas listas', `Ya dejaste ${pl(n.enBodegaHoy.length || hechas.reduce((t, g) => t + g.pedidos.length, 0), 'paquete', 'paquetes')} en la bodega.`, irA('entregar', 'Ir a Entregar'), 'bodega') : '';
    return `
      ${pend.length ? `<p class="tab-resumen"><b>${pl(pend.length, 'recogida', 'recogidas')}</b> por recoger · ${pl(n.recoger.length, 'paquete', 'paquetes')}</p>` : ''}
      ${aBodega}
      <div class="sol-lista">${pend.map(solicitudHTML).join('')}</div>
      ${pend.length ? `<p class="tab-pie">${icon.flecha}Cuando termines, llévalos a la bodega${n.llevar.length ? ` (ya llevas ${pl(n.llevar.length, 'paquete', 'paquetes')})` : ''}.</p>` : ''}
      ${hechas.length ? `<h3 class="tab-sub">Recogidas hoy</h3><div class="sol-lista">${hechas.map(solicitudHTML).join('')}</div>` : ''}`;
  }

  // Devoluciones: lo que no se pudo entregar vuelve a la bodega (se muestra en Entregar)
  const devolucionesHTML = (n) => (n.devolver.length ? `<h3 class="tab-sub">Devolver en bodega · ${n.devolver.length}</h3><p class="tab-resumen">No se pudieron entregar: déjalos hoy en la bodega mostrando tu código. Si el cliente aparece, entrégalo desde el pedido.</p>
        <ul class="job-list" role="list">${n.devolver.map((o) => jobHTML(o)).join('')}</ul>` : '');
  const cargarHTML = (n) => `<article class="bodega-card bodega-ir">
        <div class="bodega-top"><span class="bodega-ico" aria-hidden="true">${PASO_ICONO.bodega}</span><div><span class="prep-kicker">En la bodega</span><b>Carga tus entregas</b></div></div>
        <p class="bodega-ayuda">${n.recibir.length ? `${pl(n.recibir.length, 'pedido tuyo ya está', 'pedidos tuyos ya están')} en bodega. ` : ''}Desplázate a la bodega y escanea cada paquete que vas a llevar.</p>
        <button type="button" class="btn btn-primary bodega-codigo" data-action="abrir-escaner">${icon.scan}<span>Escanear pedidos</span></button>
      </article>`;

  // ---------- Entregar: escanear en bodega y la ruta (cualquier parada, no solo la siguiente) ----------
  function entregarHTML(all, n) {
    const bloqueo = n.recoger.length + n.llevar.length;
    const lista = ruta(all);
    if (!lista.length) {
      if (bloqueo) return nota('Primero termina tus recogidas', `Te ${bloqueo === 1 ? 'falta 1 paquete' : `faltan ${bloqueo} paquetes`} por recoger o llevar a la bodega. Después cargas aquí lo que vas a entregar.`, irA('recoger', 'Ver recogidas'), 'entregar') + devolucionesHTML(n);
      if (n.entregadas.length) return `${nota('¡Terminaste tu ruta!', 'Si hay más paquetes en la bodega, escanéalos para seguir.', `<button type="button" class="btn btn-primary nota-btn" data-action="abrir-escaner">${icon.scan}<span>Escanear pedidos</span></button>`, 'entregar')}${devolucionesHTML(n)}${hechosHTML(n)}`;
      return cargarHTML(n) + devolucionesHTML(n);
    }
    const actual = lista.find((o) => o.id === elegida) || lista[0];
    const hechos = n.entregadas.length, total = hechos + lista.length;
    const nav = mapsUrl(actual), num = lista.indexOf(actual) + 1;
    const q = rutaBusca.trim().toLowerCase();
    const pasa = (x) => !q || [x.nombre, x.direccion, x.codigo, formatGuia(x.codigo)].some((v) => String(v || '').toLowerCase().includes(q));
    return `
      <div class="ruta-cab"><span><b>${pl(lista.length, 'parada', 'paradas')}</b> por entregar · ${hechos} de ${total} hechas</span>
        <button type="button" class="ruta-ver" data-action="ruta-toggle" aria-expanded="${rutaAbierta}" aria-controls="ruta-lado">${icon.lista}<span>Ver ruta</span><b>${lista.length + n.devolver.length}</b></button>
</div>
      <span class="ruta-barra entrega-barra" aria-hidden="true"><i style="--p:${total ? hechos / total : 0}"></i></span>
      <div class="ruta-grid">
      <article class="parada" data-id="${actual.id}">
        <div class="parada-cab"><span class="parada-num">${num}</span><span class="ticket-code">${formatGuia(actual.codigo)}</span>${actual.reintentos > 0 ? `<span class="ticket-intento">Intento ${actual.reintentos + 1}</span>` : ''}
          <span class="parada-cobro${actual.cobro > 0 ? '' : ' pagado'}">${actual.cobro > 0 ? `Cobrar <b>${money(actual.cobro)}</b>` : 'Ya pagado'}</span></div>
        <h3 class="parada-nombre">${escapeHTML(actual.nombre)}</h3>
        <p class="parada-dir">${escapeHTML(actual.direccion)}</p>
        ${actual.notas ? `<p class="parada-nota">${escapeHTML(actual.notas)}</p>` : ''}
        <div class="parada-acc">
          <a class="parada-mini parada-maps" href="${nav}" target="_blank" rel="noopener" aria-label="Abrir en Maps">${icon.map}<span>Maps</span></a>
          ${actual.telefono ? `<a class="parada-mini" href="tel:+57${actual.telefono}" aria-label="Llamar a ${escapeHTML(actual.nombre)}">${icon.phone}<span class="parada-mini-txt">Llamar</span></a>` : ''}
          <button type="button" class="parada-mini" data-action="open-job" data-id="${actual.id}" aria-label="Ver el detalle">${icon.info}<span class="parada-mini-txt">Detalle</span></button>
        </div>
        ${swipeHTML(actual)}
        <button type="button" class="btn btn-ghost btn-block fail-btn" data-action="ruta-fail" data-id="${actual.id}">No se pudo entregar</button>
      </article>
      ${(() => { const sig = lista.slice(num, num + 6); return sig.length ? `<section class="ruta-sig"><h3 class="tab-sub">Después</h3><div class="ruta-sig-lista">${sig.map((x) => `
        <button type="button" class="ruta-sig-item" data-action="elegir-parada" data-id="${x.id}">
          <span class="paradas-n">${lista.indexOf(x) + 1}</span>
          <span class="ruta-sig-txt"><b>${escapeHTML(x.nombre)}</b><small>${escapeHTML(x.direccion)}</small></span>
          <span class="ruta-sig-cobro${x.cobro > 0 ? '' : ' pagado'}">${x.cobro > 0 ? money(x.cobro) : 'Pagado'}</span>
        </button>`).join('')}</div></section>` : ''; })()}
      <div class="ruta-velo" data-action="ruta-toggle"></div>
      <div class="ruta-lado${rutaAbierta ? ' abierta' : ''}" id="ruta-lado" role="dialog" aria-label="Tu ruta">
      ${lista.length > 1 ? `<div class="ruta-lado-cab"><div class="ruta-lado-tit"><h3 class="tab-sub">Tu ruta · ${pl(lista.length, 'parada', 'paradas')}</h3><button type="button" class="ruta-cerrar" data-action="ruta-toggle" aria-label="Cerrar la ruta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
        ${lista.length > 5 ? `<label class="ruta-buscar">${icon.search}<input type="search" id="ruta-buscar" placeholder="Buscar cliente, dirección o guía" value="${escapeHTML(rutaBusca)}" autocomplete="off"></label>` : ''}</div>` : '<div class="ruta-lado-cab"><div class="ruta-lado-tit"><h3 class="tab-sub">Tu ruta</h3><button type="button" class="ruta-cerrar" data-action="ruta-toggle" aria-label="Cerrar la ruta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div></div>'}
      <div class="ruta-lado-scroll">
      ${lista.length > 1 ? `<ol class="paradas" role="list">${lista.map((x, i) => `
        <li${pasa(x) ? '' : ' hidden'} data-busca="${escapeHTML([x.nombre, x.direccion, x.codigo, formatGuia(x.codigo)].join(' ').toLowerCase())}"><button type="button" data-action="elegir-parada" data-id="${x.id}" aria-current="${x.id === actual.id}">
          <span class="paradas-n">${i + 1}</span>
          <span class="paradas-txt"><b>${escapeHTML(x.nombre)}</b><small>${escapeHTML(x.direccion)}</small></span>
          <span class="paradas-cobro${x.cobro > 0 ? '' : ' pagado'}">${x.cobro > 0 ? money(x.cobro) : 'Pagado'}</span>
        </button></li>`).join('')}</ol>` : ''}
      ${devolucionesHTML(n)}
      ${hechosHTML(n)}
      </div>
      </div>
      </div>`;
  }
  const hechosHTML = (n) => (n.hecho.length ? `<details class="hechos"><summary>Hechos hoy <span class="count-chip">${n.hecho.length}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
      <ul class="job-list" role="list">${ordenar(n.hecho).map((o) => jobHTML(o)).join('')}</ul></details>` : '');

  // ---------- Panel de la derecha (laptop): el día en tres pasos y la plata / las recogidas ----------
  function asideHTML(all, n, actual) {
    const lista = ruta(all), hechasEnt = n.entregadas.length, totalEnt = hechasEnt + lista.length;
    const misRec = [...new Map([...n.recoger, ...n.llevar, ...n.recogidosHoy].map((o) => [o.id, o])).values()];
    const recHechos = misRec.filter((o) => o.estado !== 'por_recoger').length;
    const enBodega = n.enBodegaHoy.length, porLlevar = n.llevar.length;
    const paso = (k, titulo, sub, estado) => `<li class="dia-paso" data-estado="${estado}"><span class="dia-paso-ico">${estado === 'hecho' ? icon.check : PASO_ICONO[k]}</span><span><b>${titulo}</b><small>${sub}</small></span></li>`;
    const estRec = !misRec.length ? 'hecho' : n.recoger.length ? 'actual' : 'hecho';
    const estBod = porLlevar ? 'actual' : (misRec.length && !n.recoger.length) || n.recibir.length || lista.length || hechasEnt ? 'hecho' : 'pendiente';
    const estEnt = lista.length ? 'actual' : hechasEnt ? 'hecho' : 'pendiente';
    const dia = `<section class="aside-card"><h3 class="aside-tit">Tu día</h3><ol class="dia-pasos" role="list">
      ${paso('recoger', 'Recoger', misRec.length ? `${recHechos} de ${misRec.length} paquetes` : 'Hoy no tienes', estRec)}
      ${paso('bodega', 'Bodega', porLlevar ? `Llevar ${pl(porLlevar, 'paquete', 'paquetes')}` : enBodega ? `Dejaste ${pl(enBodega, 'paquete', 'paquetes')}` : 'Cargar tus entregas', estBod)}
      ${paso('entregar', 'Entregar', totalEnt ? `${hechasEnt} de ${totalEnt} entregas` : 'Aún sin ruta', estEnt)}
    </ol></section>`;
    if (actual === 'recoger') {
      const comercios = new Set(misRec.map((o) => comercioDe(o).nombre)).size;
      const cobrar = misRec.filter((o) => o.estado !== 'cancelado').reduce((t, o) => t + (o.cobro || 0), 0);
      return dia + `<section class="aside-card"><h3 class="aside-tit">Tus recogidas</h3>
        <div class="aside-cifras"><div><b>${comercios}</b><small>${comercios === 1 ? 'comercio' : 'comercios'}</small></div><div><b>${misRec.length}</b><small>paquetes</small></div></div>
        <span class="ruta-barra" aria-hidden="true"><i style="--p:${misRec.length ? recHechos / misRec.length : 0}"></i></span>
        <dl class="aside-filas"><div><dt>Recogidos</dt><dd>${recHechos} de ${misRec.length}</dd></div><div><dt>Se cobra al entregar</dt><dd>${money(cobrar)}</dd></div></dl>
        <p class="aside-pie">${icon.flecha}Al terminar, todo va a la Bodega LoEntrego.</p></section>`;
    }
    const ent = all.filter((o) => o.estado === 'entregado' && meToca(o).entregar && o.cobro > 0);
    const efectivo = ent.filter((o) => o.metodo_pago !== 'virtual').reduce((t, o) => t + o.cobro, 0);
    const virtual = ent.filter((o) => o.metodo_pago === 'virtual').reduce((t, o) => t + o.cobro, 0);
    const conCobro = lista.filter((o) => o.cobro > 0);
    const pc = totalEnt ? hechasEnt / totalEnt : 0, R = 34, C = 2 * Math.PI * R;
    return dia + `<section class="aside-card"><h3 class="aside-tit">Tu ruta</h3>
      <div class="aside-anillo"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="${R}" class="fondo"/><circle cx="40" cy="40" r="${R}" class="avance" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - pc)}"/></svg>
        <span><b>${hechasEnt}<small>/${totalEnt}</small></b><small>entregadas</small></span></div>
      <dl class="aside-filas">
        <div><dt>Por cobrar en ruta</dt><dd>${money(conCobro.reduce((t, o) => t + o.cobro, 0))}<small>${pl(conCobro.length, 'parada', 'paradas')}</small></dd></div>
        <div><dt>Ya pagados</dt><dd>${lista.length - conCobro.length}</dd></div>
        ${n.devolver.length ? `<div><dt>Devolver en bodega</dt><dd class="alerta">${n.devolver.length}</dd></div>` : ''}
      </dl></section>
      <section class="aside-card"><h3 class="aside-tit">Plata de hoy</h3>
      <dl class="aside-filas">
        <div><dt>Efectivo en mano</dt><dd class="fuerte">${money(efectivo)}</dd></div>
        <div><dt>Transferencias</dt><dd>${money(virtual)}</dd></div>
      </dl>
      ${efectivo ? '<p class="aside-pie">El efectivo lo entregas en la bodega al cerrar el día.</p>' : ''}</section>`;
  }

  // ---------- Pintar la pestaña ----------
  let sugPrevia = '';
  function pintarMomento(all) {
    if (tab === 'bodega') tab = 'entregar';
    const n = diaDe(all), sug = sugerida(n), actual = tab || sug;
    // Cuando la app cambia lo que sugiere (p. ej. terminó de recoger), lo dice con un aviso y no lo saca de donde está
    if (sugPrevia && sugPrevia !== sug && tab && tab !== sug) toast({ entregar: 'Listo en bodega. Siguiente: Entregar', recoger: 'Tienes recogidas nuevas' }[sug] || 'Hay algo nuevo');
    sugPrevia = sug;
    const enRecuadro = window.LE.esLaptop(), tabs = tabsHTML(n, actual, sug);
    const ph = $('#pasos-hero');
    if (ph) ph.innerHTML = enRecuadro ? tabs : '';
    const cuerpo = actual === 'recoger' ? recogerHTML(n) : entregarHTML(all, n);
    const html = `${enRecuadro ? '' : tabs}<section class="tab-cuerpo" data-tab="${actual}"><div class="tab-layout"><div class="tab-main">${cuerpo}</div>${enRecuadro ? `<aside class="tab-aside">${asideHTML(all, n, actual)}</aside>` : ''}</div></section>`.replace(/__SCAN__/g, icon.scan);
    // Solo repinta si cambió: así no se corta el deslizar ni se cierran las listas abiertas
    const el = $('#momento');
    if (el._html === html) return;
    const panel = $('#ruta-panel') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'ruta-panel' }));
    const abiertos = $$('details[open]', el).concat($$('details[open]', panel)).map((d) => d.querySelector('summary')?.textContent);
    el._html = html; el.innerHTML = html;
    // El panel de la ruta vive fuera del contenido (a la derecha de la pantalla), no dentro de la tarjeta animada
    panel.replaceChildren(...[$('.ruta-velo', el), $('.ruta-lado', el)].filter(Boolean));
    $$('details', el).concat($$('details', panel)).forEach((d) => { if (abiertos.includes(d.querySelector('summary')?.textContent)) d.open = true; });
  }

  const icon = {
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5a7 7 0 1 1 14 0C19 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>',
    billete: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/></svg>',
    celular: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>',
    nav: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.6 3.4a1 1 0 0 0-1.06-.23l-16 6a1 1 0 0 0 .05 1.9l6.65 2.04 2.04 6.65a1 1 0 0 0 1.9.05l6-16a1 1 0 0 0-.23-1.06Z"/></svg>',
    flecha: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
    lista: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    camara: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.3-2h5.2l1.3 2h1.6A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5Z"/><circle cx="12" cy="12.5" r="3.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
    barras: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5v14M7 5v14M10 5v14M14 5v14M16 5v14M20 5v14"/></svg>',
  };

  let currentId = null;
  matchMedia('(min-width: 768px)').addEventListener('change', () => render());
  on('tab', (el) => {
    tab = el.dataset.tab;
    render({ animate: true });
    const nav = $('.tabs-dia'); if (nav && nav.getBoundingClientRect().top < 0) nav.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  on('elegir-parada', (el) => { elegida = el.dataset.id; if (!window.LE.esLaptop()) rutaAbierta = false; render({ animate: true }); $('.parada')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
  on('ruta-toggle', () => {
    rutaAbierta = !rutaAbierta;
    $('#ruta-lado')?.classList.toggle('abierta', rutaAbierta);
    $$('[data-action="ruta-toggle"][aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', String(rutaAbierta)));
    if (rutaAbierta) setTimeout(() => $('#ruta-lado [aria-current="true"]')?.scrollIntoView({ block: 'nearest' }), 280);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && rutaAbierta && !$$('.sheet-overlay[data-state="open"]').length) $('.ruta-cerrar')?.click(); });

  // ---------- Encabezado ----------
  function renderHero(all) {
    const done = all.filter((o) => o.estado === 'entregado' && meToca(o).entregar);
    const enMano = all.filter((o) => meToca(o).entregar && ['en_reparto', 'devolucion'].includes(o.estado));
    const v = {
      hechas: done.length,
      total: all.filter((o) => meToca(o).entregar && o.estado !== 'cancelado').length,
      cobrado: done.reduce((s, o) => s + (o.cobro || 0), 0),
      pendiente: enMano.reduce((s, o) => s + (o.cobro || 0), 0),
    };
    $$('[data-stat]').forEach((el) => { el.textContent = v[el.dataset.stat] ?? 0; });
    $$('[data-money]').forEach((el) => { el.textContent = money(v[el.dataset.money]); });
    // En el riel: $45 mil, $1,2 M
    const corto = (n) => (n >= 1e6 ? `$${(n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `$${Math.round(n / 1e3)} mil` : money(n));
    $$('[data-money-corto]').forEach((el) => { el.textContent = corto(v[el.dataset.moneyCorto] || 0); });
  }

  // ---------- Lista de pedidos ----------
  function pista(o) {
    if (tarea(o) === 'hecho' && meToca(o).recoger && !meToca(o).entregar && !FINALES.includes(o.estado)) return 'Entregado en bodega · tu parte terminó';
    if (o.estado === 'entregado') return 'Entregado';
    if (FINALES.includes(o.estado)) return ESTADOS[o.estado]?.label || '';
    if (o.estado === 'por_recoger') return meToca(o).recoger ? `Recoger en ${comercioDe(o).nombre}` : `Lo recoge ${o.repartidor_recoge || 'otro repartidor'}`;
    if (o.estado === 'recogido') return meToca(o).recoger ? 'Llevar a la bodega' : 'Va camino a la bodega';
    if (o.estado === 'en_bodega') return meToca(o).entregar ? 'En bodega: recógelo con tu código' : 'En bodega';
    if (o.estado === 'en_reparto') return 'Entregar al cliente';
    if (o.estado === 'devolucion') return 'Devolver a la bodega';
    return '';
  }
  function jobHTML(o, num) {
    const cobro = o.cobro > 0 ? `<span class="job-amount">${money(o.cobro)}</span>` : '<span class="job-amount paid">Pagado</span>';
    const intento = o.reintentos > 0 ? `<span class="job-intento">Intento ${o.reintentos + 1}</span>` : '';
    const recoger = mioRecoger(o);
    return `
      <li>
        <button type="button" class="order-item job-item" data-action="open-job" data-id="${o.id}" data-estado="${o.estado}" aria-haspopup="dialog">
          ${num ? `<span class="job-num" aria-label="Pedido ${num}">${num}</span>` : ''}
          <span class="job-main">
            <span class="job-hint">${pista(o)}${intento}</span>
            <span class="job-name">${escapeHTML(recoger ? comercioDe(o).nombre : o.nombre)}</span>
            <span class="job-sub">${escapeHTML(recoger ? comercioDe(o).direccion : o.direccion)}</span>
          </span>
          <span class="job-side">${cobro}<span class="job-code">${formatGuia(o.codigo)}</span></span>
          <span class="job-track">${trackHTML(o)}${statusPill(o.estado)}</span>
        </button>
      </li>`;
  }

  function render({ animate = false } = {}) {
    const all = REAL ? store.all() : store.all().filter((o) => (o.repartidor || 'r1') === 'r1');
    renderHero(all);
    pintarMomento(all);
    if (animate) window.LoEntregoMotion?.listChanged($$('.sol, .parada, .nota-dia, .bodega-card', $('#momento')));
    if (currentId && $('#sheet-job').dataset.state === 'open') renderJob(currentId);
    pintarFab(all);
  }

  // ---------- Hoja del pedido ----------
  function renderJob(id) {
    const o = store.get(id);
    if (!o) return;
    const recoger = mioRecoger(o) || (o.estado === 'por_recoger' && !meToca(o).entregar);
    const com = comercioDe(o);
    const destino = recoger ? com : o;
    const tel = recoger ? com.telefono : o.telefono;
    const finalizado = FINALES.includes(o.estado);
    const enReparto = o.estado === 'en_reparto' && meToca(o).entregar;
    const devolucion = o.estado === 'devolucion' && meToca(o).entregar;
    const guia = {
      por_recoger: meToca(o).recoger ? 'Muestra tu código en el comercio: ellos confirman que te lo entregaron.' : `Lo recoge ${escapeHTML(o.repartidor_recoge || 'otro repartidor')}.`,
      recogido: meToca(o).recoger ? 'Llévalo a la bodega. Allá muestran tu código y lo reciben con un toque.' : 'Va camino a la bodega.',
      en_bodega: meToca(o).entregar ? 'Está en bodega. Cuando estén todos te avisamos: muestra tu código y te los entregan.' : 'Está en bodega.',
      devolucion: 'No se pudo entregar: devuélvelo hoy en la bodega mostrando tu código. Si el cliente aparece, entrégalo aquí abajo.',
    }[o.estado];
    const kicker = recoger ? 'Recoger en' : enReparto ? 'Entregar a' : (ESTADOS[o.estado]?.label || '') + ' ·';

    // Ficha del pedido: cada dato una sola vez — quién y dónde, cuánto cobrar, qué hacer, y el seguimiento
    const nombreLugar = recoger ? com.nombre : o.nombre;
    const meta = [
      ['Entrega', window.LE.fechaEntrega(o)],
      !recoger && com.nombre ? ['Comercio', escapeHTML(com.nombre)] : null,
      o.reintentos > 0 ? ['Intento', String(o.reintentos + (o.estado === 'devolucion' ? 0 : 1))] : null,
      o.motivo ? ['Última novedad', `${MOTIVOS[o.motivo] || '—'}${o.nota ? ' · ' + escapeHTML(o.nota) : ''}`] : null,
    ].filter(Boolean);
    $('#job-detail').innerHTML = `
      <header class="jd-cab">
        <div class="jd-chips">${statusPill(o.estado)}<span class="jd-guia">${formatGuia(o.codigo)}</span></div>
        <p class="jd-kicker">${kicker}</p>
        <h2 class="jd-nombre" id="job-name">${escapeHTML(nombreLugar)}</h2>
      </header>
      <section class="jd-lugar">
        <div class="jd-fila">
          <span class="jd-fila-ico">${icon.map}</span>
          <div class="jd-fila-txt"><small>${recoger ? 'Recoger en' : 'Dirección'}</small><b>${escapeHTML(destino.direccion || '—')}</b></div>
          ${finalizado ? '' : `<a class="jd-btn" href="${mapsUrl(destino)}" target="_blank" rel="noopener">Maps</a>`}
        </div>
        ${tel ? `<div class="jd-fila">
          <span class="jd-fila-ico">${icon.phone}</span>
          <div class="jd-fila-txt"><small>Celular</small><b>${formatPhone(tel)}</b></div>
          ${finalizado ? '' : `<a class="jd-btn" href="tel:+57${tel}">Llamar</a>`}
        </div>` : ''}
        ${!recoger && o.notas ? `<div class="jd-fila jd-fila-nota">
          <span class="jd-fila-ico">${icon.info}</span>
          <div class="jd-fila-txt"><small>Nota del cliente</small><p>${escapeHTML(o.notas)}</p></div>
        </div>` : ''}
        ${recoger ? `<div class="jd-fila jd-fila-nota">
          <span class="jd-fila-ico">${icon.flecha}</span>
          <div class="jd-fila-txt"><small>Va para</small><p><b>${escapeHTML(o.nombre)}</b> · ${escapeHTML(o.direccion)}</p></div>
        </div>` : ''}
      </section>
      <div class="jd-cobro${o.cobro > 0 ? '' : ' pagado'}"><span>${o.cobro > 0 ? (o.estado === 'entregado' ? 'Cobrado' : recoger ? 'Se cobra al entregar' : 'Cobrar al cliente') : 'Pedido ya pagado'}</span><strong>${o.cobro > 0 ? money(o.cobro) : 'No cobrar'}</strong></div>
      ${guia ? `<p class="jd-guia-txt">${guia}</p>` : ''}
      <div class="jd-acciones">
        ${['por_recoger', 'recogido', 'en_bodega', 'devolucion'].includes(o.estado) && (meToca(o).recoger || meToca(o).entregar) ? `<button type="button" class="btn btn-primary btn-block" data-action="ver-carnet">${icon.barras} Mostrar mi código</button>` : ''}
        ${!finalizado && enReparto ? `${swipeHTML(o)}<button type="button" class="btn btn-ghost btn-block fail-btn" data-action="open-fail">No se pudo entregar</button>` : ''}
        ${!finalizado && devolucion ? '<button type="button" class="btn btn-ghost btn-block" data-action="entregar-al-final">El cliente apareció: entregado</button>' : ''}
      </div>
      ${meta.length ? `<dl class="jd-meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
      <details class="jd-seg"${finalizado ? ' open' : ''}><summary>Seguimiento<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
        <div class="detail-list">${timelineHTML(o)}</div></details>`;
  }
  function openJob(id) {
    currentId = id; renderJob(id); openSheet('sheet-job');
    $$('[data-action="open-job"]').forEach((b) => b.toggleAttribute('data-activo', b.dataset.id === id && !b.classList.contains('quick')));
  }

  // ---------- Prueba de entrega: foto del lugar, de quien recibe y del pago (si había que cobrar) ----------
  const FOTOS = [
    { k: 'lugar', t: 'Lugar de entrega', h: 'La puerta, la portería o el sitio donde lo dejaste' },
    { k: 'persona', t: 'Quién recibió', h: 'La persona que recibió el paquete' },
    { k: 'pago', t: 'El pago', h: { efectivo: 'Los billetes que te dieron', virtual: 'El comprobante en el celular del cliente', '': 'El efectivo o el comprobante de la transferencia' } },
  ];
  let prueba = null;   // { id, metodo, fotos: { k: { estado: vacia|subiendo|lista|error, url } } }
  const pideFoto = (o, k) => k !== 'pago' || o.cobro > 0;
  function abrirPrueba(order) {
    const o = store.get(order.id) || order;
    if (!prueba || prueba.id !== o.id) {
      prueba = { id: o.id, metodo: '', fotos: {} };
      // Si ya había subido alguna (se cerró la app en la mitad), se muestran
      FOTOS.forEach(({ k }) => { prueba.fotos[k] = o[`foto_${k}`] ? { estado: 'lista', url: `/api/pedidos/${o.id}/foto/${k}` } : { estado: 'vacia' }; });
    }
    closeSheet($('#sheet-job'));
    pintarPrueba();
    openSheet('sheet-prueba');
  }
  // Efectivo: cuánto le dio el cliente → cuánto devolver. Botones rápidos con el valor exacto y billetes comunes.
  function efectivoHTML(o) {
    const r = prueba.recibido || 0, vuelto = r - o.cobro;
    const redondeos = [...new Set([10000, 20000, 50000, 100000].map((b) => Math.ceil(o.cobro / b) * b).filter((v) => v > o.cobro))].slice(0, 3);
    return `<div class="efectivo">
      <label class="efectivo-campo"><span>¿Cuánto te dio el cliente?</span>
        <input id="efectivo-recibido" inputmode="numeric" autocomplete="off" placeholder="${money(o.cobro)}" value="${r ? money(r) : ''}" aria-describedby="efectivo-vuelto"></label>
      <div class="efectivo-rapidos">
        <button type="button" data-action="efectivo-rapido" data-valor="${o.cobro}" aria-pressed="${r === o.cobro}">Exacto</button>
        ${redondeos.map((v) => `<button type="button" data-action="efectivo-rapido" data-valor="${v}" aria-pressed="${r === v}">${money(v)}</button>`).join('')}
      </div>
      <p class="efectivo-vuelto" id="efectivo-vuelto" data-estado="${!r ? 'vacio' : vuelto < 0 ? 'falta' : 'ok'}" aria-live="polite">${!r ? 'Escribe lo que recibiste para calcular el vuelto' : vuelto < 0 ? `Faltan <b>${money(-vuelto)}</b>` : vuelto === 0 ? 'Exacto: no hay vuelto' : `Devuelves <b>${money(vuelto)}</b>`}</p>
    </div>`;
  }
  const soloPesos = (v) => Number(String(v).replace(/\D/g, '')) || 0;
  function pintarPrueba() {
    const o = store.get(prueba.id); if (!o) return;
    const cobra = o.cobro > 0;
    const listas = FOTOS.filter(({ k }) => pideFoto(o, k)).every(({ k }) => prueba.fotos[k].estado === 'lista');
    const efectivoOk = prueba.metodo !== 'efectivo' || (prueba.recibido >= o.cobro);
    const ok = listas && (!cobra || (prueba.metodo && efectivoOk));
    const faltan = FOTOS.filter(({ k }) => pideFoto(o, k) && prueba.fotos[k].estado !== 'lista').length;
    $('#prueba-cuerpo').innerHTML = `
      <span class="prep-kicker">Prueba de entrega · ${formatGuia(o.codigo)}</span>
      <h2 class="sheet-title" id="prueba-titulo">${escapeHTML(o.nombre)}</h2>
      <p class="sheet-sub">${escapeHTML(o.direccion)}</p>
      ${cobra ? `
      <div class="prueba-pago">
        <p><span>Cobrar al cliente</span><b>${money(o.cobro)}</b></p>
        <div class="prueba-metodo" role="radiogroup" aria-label="¿Cómo pagó?">
          ${[['efectivo', 'Efectivo', icon.billete], ['virtual', 'Virtual', icon.celular]].map(([v, t, ic]) => `<button type="button" role="radio" aria-checked="${prueba.metodo === v}" data-action="prueba-metodo" data-metodo="${v}">${ic}<span>${t}</span></button>`).join('')}
        </div>
        ${prueba.metodo === 'efectivo' ? efectivoHTML(o) : ''}
      </div>` : '<p class="prueba-pagado">Pedido ya pagado: no cobres nada.</p>'}
      <div class="prueba-fotos">${FOTOS.filter(({ k }) => pideFoto(o, k)).map(({ k, t, h }, i) => {
        const f = prueba.fotos[k];
        return `<button type="button" class="foto-slot" data-action="prueba-foto" data-tipo="${k}" data-estado="${f.estado}">
          ${f.url ? `<img src="${f.url}" alt="">` : `<span class="foto-ico">${icon.camara}</span>`}
          <span class="foto-n">${f.estado === 'lista' ? icon.check : i + 1}</span>
          <span class="foto-txt"><b>${t}</b><small>${f.estado === 'subiendo' ? 'Subiendo…' : f.estado === 'error' ? 'No se subió: toca para intentar de nuevo' : f.estado === 'lista' ? 'Toca para tomarla de nuevo' : (typeof h === 'string' ? h : h[prueba.metodo])}</small></span>
        </button>`;
      }).join('')}</div>
      <button type="button" class="btn btn-primary btn-block sheet-action prueba-ok" data-action="prueba-ok"${ok ? '' : ' disabled'}>${ok ? `${icon.check}<span>Confirmar entrega</span>` : `<span>${faltan ? `Falta${faltan === 1 ? '' : 'n'} ${faltan} foto${faltan === 1 ? '' : 's'}` : !prueba.metodo ? 'Elige cómo pagó' : 'Escribe cuánto recibiste'}</span>`}</button>`;
  }
  // Reduce la foto a 1280 px y JPEG (unos 200 KB) antes de subirla
  async function reducir(archivo) {
    let img;
    try { img = await createImageBitmap(archivo, { imageOrientation: 'from-image' }); }
    catch { img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = URL.createObjectURL(archivo); }); }
    const k = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  }
  let tipoFoto = '';
  async function subirFoto(archivo) {
    const id = prueba.id, k = tipoFoto, f = prueba.fotos[k];
    let datos;
    try { datos = await reducir(archivo); } catch { toast('No se pudo leer la foto: tómala de nuevo', 'error'); return; }
    Object.assign(f, { estado: 'subiendo', url: datos, datos });
    pintarPrueba();
    try { if (REAL) await store.subirFoto(id, k, datos); f.estado = 'lista'; delete f.datos; navigator.vibrate?.(20); }
    catch (e) { f.estado = 'error'; toast(e.message, 'error'); }
    if (prueba?.id === id) pintarPrueba();
  }
  async function confirmarEntrega(btn) {
    const o = store.get(prueba.id);
    const antesLista = ruta(store.all()).map((x) => x.id);   // para seguir con la parada que venía después
    btn.disabled = true;
    let r;
    try { r = REAL ? await store.cambiarEstado(o.id, 'entregado', { metodo_pago: o.cobro > 0 ? prueba.metodo : 'ya_pagado', ...(prueba.metodo === 'efectivo' && o.cobro > 0 ? { efectivo_recibido: prueba.recibido } : {}) }) : store.setEstado(o.id, 'entregado'); }
    catch (e) { toast(e.message, 'error'); btn.disabled = false; return; }
    prueba = null;
    const origen = btn.getBoundingClientRect();
    closeSheet($('#sheet-prueba'));
    const hechas = entregasHechas(store.all()), quedan = ruta(store.all()).length;
    // la ventanita va pegada bajo la cabecera que se está viendo (paso a paso o la lista) y se mueve con ella
    const cabecera = $('.app-hero .app-header');
    window.LE.chispa({ desde: cabecera || { getBoundingClientRect: () => origen }, lado: cabecera ? 'abajo' : 'centro', texto: quedan ? '¡Entregado!' : '¡Ruta completa!',
      sub: r.cobro > 0 ? `+${money(r.cobro)} cobrados` : `${hechas} ${hechas === 1 ? 'entrega' : 'entregas'} hoy` });
    // Paso a paso en la misma pantalla: queda elegida la siguiente parada pendiente
    const lista = ruta(store.all()), i = antesLista.indexOf(o.id);
    elegida = (antesLista.slice(i + 1).find((id) => lista.some((x) => x.id === id))) || lista[0]?.id || '';
    render();
  }
  on('entregar', (el) => { const o = store.get(el.dataset.id); if (o) abrirPrueba(o); });
  // ---------- Deslizar para entregar (como en las apps de domicilios): al llegar al final se abren las fotos ----------
  //  Evita entregas por un toque sin querer. Con teclado: Enter o espacio sobre la perilla.
  function swipeHTML(o) {
    return `<div class="swipe" data-id="${o.id}" role="group" aria-label="Deslizar para entregar">
      <span class="swipe-fill" aria-hidden="true"></span>
      <span class="swipe-label">Desliza para entregar${o.cobro > 0 ? ` · ${money(o.cobro)}` : ''}</span>
      <button type="button" class="swipe-knob" data-swipe aria-label="Entregar y tomar fotos (desliza o pulsa Enter)">${icon.arrow}</button>
    </div>`;
  }
  let arrastre = null;   // { el, x0, max, p }
  const pintarSwipe = (el, p) => {
    el.style.setProperty('--p', p.toFixed(3));
    const max = el.clientWidth - 60;
    el.querySelector('.swipe-knob').style.transform = `translateX(${p * max}px)`;
    el.querySelector('.swipe-fill').style.transform = `scaleX(${Math.min(1, (p * max + 56) / el.clientWidth)})`;
  };
  function soltarSwipe(completo) {
    const { el } = arrastre; arrastre = null;
    el.classList.add('snap');
    if (completo) {
      pintarSwipe(el, 1); el.classList.add('done'); navigator.vibrate?.(18);
      const o = store.get(el.dataset.id);
      setTimeout(() => { if (o) abrirPrueba(o); el.classList.remove('done'); pintarSwipe(el, 0); }, 220);
    } else pintarSwipe(el, 0);
    setTimeout(() => el.classList.remove('snap'), 300);
  }
  document.addEventListener('pointerdown', (e) => {
    const k = e.target.closest?.('[data-swipe]'); if (!k) return;
    const el = k.closest('.swipe'); el.classList.remove('snap');
    arrastre = { el, x0: e.clientX, max: el.clientWidth - 60, p: 0 };
    k.setPointerCapture?.(e.pointerId); e.preventDefault();
  });
  document.addEventListener('pointermove', (e) => {
    if (!arrastre) return;
    arrastre.p = Math.max(0, Math.min(1, (e.clientX - arrastre.x0) / arrastre.max));
    pintarSwipe(arrastre.el, arrastre.p);
  });
  document.addEventListener('pointerup', () => { if (arrastre) soltarSwipe(arrastre.p > 0.82); });
  document.addEventListener('pointercancel', () => { if (arrastre) soltarSwipe(false); });
  document.addEventListener('keydown', (e) => {
    const k = e.target.closest?.('[data-swipe]');
    if (k && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const o = store.get(k.closest('.swipe').dataset.id); if (o) abrirPrueba(o); }
  });
  on('prueba-metodo', (el) => { prueba.metodo = el.dataset.metodo; pintarPrueba(); });
  on('efectivo-rapido', (el) => { prueba.recibido = Number(el.dataset.valor); pintarPrueba(); });
  // Al escribir el valor: formato de pesos y vuelto al instante, sin perder el cursor
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'efectivo-recibido' || !prueba) return;
    prueba.recibido = soloPesos(e.target.value);
    pintarPrueba();
    const i = $('#efectivo-recibido'); if (i) { i.focus(); const n = i.value.length; i.setSelectionRange(n, n); }
  });
  on('prueba-foto', (el) => { tipoFoto = el.dataset.tipo; const i = $('#prueba-input'); i.value = ''; i.click(); });
  on('prueba-ok', (el) => confirmarEntrega(el));

  // ---------- No se pudo entregar: novedad → devolución (reintento automático) ----------
  function openFail() {
    if (!currentId) return;
    const o = store.get(currentId);
    $('#fail-sub').textContent = `${formatGuia(o.codigo)} · ${o.nombre}. Queda como reintento ${o.reintentos + 1} y lo devuelves hoy en la bodega.`;
    $('#reason-options').innerHTML = Object.entries(MOTIVOS).map(([k, v]) => `
      <label class="reason"><input type="radio" name="motivo" value="${k}"><span>${v}</span></label>`).join('')
      + '<textarea class="field-input reason-nota" name="nota" rows="2" maxlength="300" placeholder="Cuéntanos qué pasó (obligatorio si es “Otro motivo”)"></textarea>';
    $('#fail-submit').disabled = true;
    closeSheet($('#sheet-job'));
    openSheet('sheet-fail');
  }

  // ---------- Mi código (carnet): 6 dígitos que cambian cada 30 s (sin la cédula: es un dato privado) ----------
  let carnet = null, carnetTimer = 0, ultimo = '', despierta = null;
  const codigoAbierto = () => !$('#codigo-full').hidden;
  async function verCarnet() {
    closeSheet($('#sheet-job')); closeSheet($('#sheet-account'));
    const capa = $('#codigo-full');
    clearTimeout(capa._cierre); capa.classList.remove('cerrando');
    capa.hidden = false;
    document.documentElement.classList.add('foco-abierto');
    $('.codigo-cerrar', capa).focus({ preventScroll: true });
    try { despierta = await navigator.wakeLock?.request('screen'); } catch { /* la pantalla puede apagarse sola */ }
    if (!carnet) {
      try { carnet = REAL ? await store.carnet() : { nombre: 'Repartidor de prueba', secreto: '3132333435363738393031323334353637383930' }; }
      catch (e) { $('#carnet-cuerpo').innerHTML = `<p class="codigo-ayuda">${escapeHTML(e.message)}</p>`; return; }
    }
    ultimo = '';
    pintarCarnet();
    clearInterval(carnetTimer);
    carnetTimer = setInterval(() => { if (!codigoAbierto()) { clearInterval(carnetTimer); return; } pintarCarnet(); }, 1000);
  }
  function cerrarCodigo() {
    if (!codigoAbierto()) return;
    ocultarConAnim($('#codigo-full'), () => document.documentElement.classList.remove('foco-abierto'));
    clearInterval(carnetTimer);
    despierta?.release?.(); despierta = null;
  }
  on('codigo-cerrar', cerrarCodigo);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && codigoAbierto()) { e.stopImmediatePropagation(); cerrarCodigo(); } }, true);
  async function pintarCarnet() {
    const { totp, barras, segundosRestantes, PASO } = window.LECarnet;
    const cod = await totp(carnet.secreto);
    const seg = segundosRestantes();
    if (cod !== ultimo) {
      const primero = !ultimo;
      ultimo = cod;
      $('#carnet-cuerpo').innerHTML = `
        <div class="cf${primero ? ' cf-entra' : ' cf-cambia'}">
          <div class="cf-quien"><span class="cf-avatar" aria-hidden="true">${initials(carnet.nombre)}</span><span><b>${escapeHTML(carnet.nombre)}</b><small>${icon.check}Repartidor de LoEntrego</small></span></div>
          <div class="cf-barras">${barras(cod, { alto: 100, modulo: 4, margen: 36 })}</div>
          <p class="cf-num" aria-label="Código ${cod.split('').join(' ')}">${cod.slice(0, 3)}<i></i>${cod.slice(3)}</p>
          <div class="cf-tiempo"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/><circle class="cf-arco" cx="18" cy="18" r="15.5" pathLength="100"/></svg><span>Cambia en <b>${seg}</b> s</span></div>
        </div>
        <p class="cf-ayuda">Muéstralo en el comercio y en la bodega: lo escanean y confirman con un toque. Si no lo leen, que escriban los 6 números.</p>`;
    }
    const t = $('.cf-tiempo'); if (t) {
      t.querySelector('b').textContent = seg;
      t.querySelector('.cf-arco').style.strokeDashoffset = 100 - (seg / PASO) * 100;
      t.classList.toggle('poco', seg <= 5);
    }
  }

  // ---------- Escanear pedidos (fase de entrega) ----------
  //  Cada guía leída va a la API y queda a su nombre, en reparto. La cámara sigue abierta para la siguiente.
  const esGuia = (t) => /^\d{10}$/.test(String(t || ''));
  let pararCam = null, tomados = [], leidas = new Map();   // leidas: guía → hasta cuándo no se vuelve a leer
  function errorEsc(m) { const e = $('#esc-error'); e.textContent = m || ''; e.hidden = !m; }
  function cerrarCam() { if (pararCam) { pararCam(); pararCam = null; } }
  function pintarEscaneados() {
    $('#esc-cuenta').textContent = tomados.length;
    if ($('#esc-der-n')) $('#esc-der-n').textContent = tomados.length || '';
    $('#esc-vacio').hidden = tomados.length > 0;
    $('#esc-lista').innerHTML = tomados.map((o, i) => `<li><span class="esc-n">${i + 1}</span><span><b>${escapeHTML(o.nombre)}</b><small>${formatGuia(o.codigo)} · ${escapeHTML(o.direccion)}</small></span></li>`).join('');
    const b = $('#esc-listo');
    b.disabled = !tomados.length && !ruta(store.all()).length;
    b.textContent = tomados.length ? `Empezar a entregar · ${pl2(tomados.length)}` : 'Empezar a entregar';
  }
  const pl2 = (n) => `${n} ${n === 1 ? 'pedido' : 'pedidos'}`;
  function abrirEscaner() {
    if (!faseEntrega(store.all())) { toast('Primero termina tus recogidas: luego escaneas lo que vas a entregar', 'error'); return; }
    tomados = []; leidas = new Map(); errorEsc(''); pintarEscaneados();
    $('#esc-guia').value = '';
    closeSheet($('#sheet-job'));
    openSheet('sheet-escaner');
    camara();
  }
  async function camara() {
    cerrarCam();
    const caja = $('#esc-camara');
    const hay = window.LEEscaner?.disponible();
    caja.hidden = !hay;
    if (!hay) { errorEsc('Este celular no deja usar la cámara aquí: escribe la guía abajo.'); return; }
    try {
      pararCam = await LEEscaner.escanear($('video', caja), (t) => { pararCam = null; tomar(t); },
        { validar: (t) => esGuia(t) && !(leidas.get(t) > Date.now()), manual: 'los 10 números de la guía' });
    } catch (e) { caja.hidden = true; errorEsc(e.message); }
  }
  async function tomar(codigo) {
    codigo = String(codigo).replace(/\D/g, '');
    if (!esGuia(codigo)) { errorEsc('La guía tiene 10 números, por ejemplo 100 000 0008'); return; }
    leidas.set(codigo, Date.now() + 5000);   // el mismo paquete frente a la cámara no se lee en bucle
    try {
      const o = await store.tomar(codigo);
      leidas.set(codigo, Infinity);
      tomados.push(o); errorEsc('');
      const fl = $('#esc-flash'); fl.classList.remove('ok'); void fl.offsetWidth; fl.classList.add('ok');
      navigator.vibrate?.([30, 40, 30]);
      pintarEscaneados();
    } catch (e) {
      navigator.vibrate?.(200);
      errorEsc(`${formatGuia(codigo)}: ${e.message}`);
    }
    if ($('#sheet-escaner').dataset.state === 'open' && !$('#esc-camara').hidden) camara();
  }
  document.addEventListener('le:sheet-close', (e) => { if (e.detail?.id === 'sheet-escaner') cerrarCam(); });

  // Oculta una pantalla completa después de su animación de salida
  function ocultarConAnim(el, luego) {
    el.classList.add('cerrando');
    el._cierre = setTimeout(() => { el.hidden = true; el.classList.remove('cerrando'); luego?.(); }, 260);
  }
  // Botón flotante «Escanear pedidos» (como «Nuevo pedido» del comercio): en Entregar, cuando ya puede cargar
  function pintarFab(all) {
    const fab = $('#fab-escanear');
    if (!fab) return;
    const n = diaDe(all), actual = tab || sugerida(n);
    // sin ruta todavía, la tarjeta «Carga tus entregas» ya trae el botón grande: no se repite
    fab.hidden = !(actual === 'entregar' && !(n.recoger.length + n.llevar.length) && ruta(all).length);
  }

  // ---------- Acciones ----------
  on('open-job', (el) => openJob(el.dataset.id));
  on('open-fail', openFail);
  on('ver-carnet', verCarnet);
  on('abrir-escaner', abrirEscaner);
  on('esc-listo', () => { closeSheet($('#sheet-escaner')); render(); });
  on('ruta-fail', (el) => { currentId = el.dataset.id; openFail(); });
  on('entregar-al-final', () => { const o = store.get(currentId); if (o) abrirPrueba(o); });
  document.addEventListener('le:orders', () => render());
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'ruta-buscar') return;
    rutaBusca = e.target.value; const q = rutaBusca.trim().toLowerCase();
    $$('.ruta-lado .paradas li').forEach((li) => { li.hidden = !!q && !li.dataset.busca.includes(q); });
  });

  document.addEventListener('DOMContentLoaded', () => {
    render();
    $('#prueba-input').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f && prueba) subirFoto(f); });
    $('#esc-form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('#esc-guia').value; $('#esc-guia').value = ''; tomar(v); });
    const form = $('#fail-form');
    const listoFail = () => { const m = form.motivo.value; $('#fail-submit').disabled = !m || (m === 'otro' && !form.nota.value.trim()); };
    form.addEventListener('change', listoFail);
    form.addEventListener('input', listoFail);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!currentId || !form.motivo.value) return;
      if (!REAL) { const o = store.setEstado(currentId, 'devolucion', { motivo: form.motivo.value, reintentos: (store.get(currentId).reintentos || 0) + 1 }); closeSheet($('#sheet-fail')); toast(`Devolución · ${formatGuia(o.codigo)}`, 'error'); return; }
      $('#fail-submit').disabled = true;
      store.cambiarEstado(currentId, 'devolucion', { motivo: form.motivo.value, nota: form.nota.value.trim() || null })
        .then((o) => { closeSheet($('#sheet-fail')); toast(`Reintento ${o.reintentos} · devuélvelo hoy en la bodega`, 'error'); })
        .catch((err) => { listoFail(); toast(err.message, 'error'); });
    });
  });
})();
