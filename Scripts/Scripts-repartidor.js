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

  // ---------- Los dos momentos del día ----------
  function pintarMomentos(all, n) {
    const rec = n.recoger.length + n.llevar.length;
    const ent = n.recibir.length + n.esperar.length + n.repartir.length + n.devolver.length;
    const actual = rec ? 'recoger' : ent ? 'entregar' : null;
    const item = (k, nombre, c, tuvo) => {
      const est = actual === k ? 'actual' : actual === 'recoger' && k === 'entregar' ? 'pendiente' : tuvo && !c ? 'hecho' : 'pendiente';
      return `<li data-estado="${est}"><span class="mom-n">${est === 'hecho' ? icon.check : c}</span><span class="mom-txt"><b>${nombre}</b><small>${est === 'hecho' ? 'Listo' : est === 'actual' ? 'Ahora' : c ? pl(c, 'pedido', 'pedidos') : 'Después'}</small></span></li>`;
    };
    const html = item('recoger', 'Recoger', rec, all.some((o) => meToca(o).recoger)) + item('entregar', 'Entregar', ent, all.some((o) => meToca(o).entregar));
    const el = $('#momentos'); if (el._html !== html) { el._html = html; el.innerHTML = html; }
  }

  // ---------- Tarjeta condensada de un grupo (un comercio, la bodega): todo junto, no pedido por pedido ----------
  function grupoHTML({ kicker, nombre, sub, pedidos, tono = '', mapa, tel, codigo = '', extra = '' }) {
    const total = cobroDe(pedidos);
    return `
      <article class="grupo"${tono ? ` data-tono="${tono}"` : ''}>
        <div class="grupo-cab">
          <span class="prep-avatar" aria-hidden="true">${initials(nombre)}</span>
          <span class="grupo-txt"><span class="prep-kicker">${kicker}</span><b>${escapeHTML(nombre)}</b>${sub ? `<small>${escapeHTML(sub)}</small>` : ''}</span>
          <span class="grupo-n"><b>${pedidos.length}</b><small>${pedidos.length === 1 ? 'pedido' : 'pedidos'}</small></span>
        </div>
        <p class="grupo-cobro">${total ? `<b>${money(total)}</b> por cobrar al entregar` : 'Todos ya pagados'}</p>
        <div class="grupo-acc">
          ${codigo ? `<button type="button" class="btn btn-primary grupo-codigo" data-action="ver-carnet">${icon.barras}<span>Mostrar mi código</span></button>` : ''}
          ${mapa ? `<a class="grupo-btn" href="${mapsUrl(mapa)}" target="_blank" rel="noopener">${icon.map}<span>Cómo llegar</span></a>` : ''}
          ${tel ? `<a class="grupo-btn" href="tel:+57${tel}">${icon.phone}<span>Llamar</span></a>` : ''}
        </div>
        ${codigo ? `<p class="grupo-ayuda">${codigo}</p>` : ''}
        ${extra}
        <details class="grupo-lista">
          <summary>Ver ${pedidos.length === 1 ? 'la guía' : `las ${pedidos.length} guías`}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
          <ul role="list">${[...pedidos].sort((a, b) => a.codigo.localeCompare(b.codigo)).map((o) => `
            <li><button type="button" data-action="open-job" data-id="${o.id}">
              <span class="grupo-guia">${formatGuia(o.codigo)}</span>
              <span class="grupo-para">${escapeHTML(o.nombre)}</span>
              <span class="grupo-valor">${o.cobro > 0 ? money(o.cobro) : 'Pagado'}</span>
            </button></li>`).join('')}</ul>
        </details>
      </article>`;
  }
  const seccion = (titulo, n, cuerpo, mas = '') => `<section class="momento"><div class="section-head"><h2 class="section-title">${titulo}</h2>${n ? `<span class="count-chip">${n}</span>` : ''}${mas}</div>${cuerpo}</section>`;
  const aviso = (titulo, texto, accion = '', tono = '') => `<div class="aviso"${tono ? ` data-tono="${tono}"` : ''}><b>${titulo}</b><p>${texto}</p>${accion}</div>`;
  const BTN_ESCANEAR = `<button type="button" class="btn btn-primary" data-action="abrir-escaner">${'__SCAN__'}<span>Escanear pedidos</span></button>`;

  // ---------- Entregar: la parada actual grande y las próximas en línea, una por una ----------
  function entregaHTML(all) {
    const lista = ruta(all);
    const o = lista[0];
    const hechos = entregasHechas(all), total = hechos + lista.length;
    const nav = mapsUrl(o);
    return `
      <section class="momento entrega">
        <div class="entrega-top">
          <div><span class="prep-kicker">Entregando</span><h2 class="section-title">Parada ${hechos + 1} <span>de ${total}</span></h2></div>
          <button type="button" class="btn btn-ghost entrega-full" data-action="foco-abrir">${icon.expand}<span>Pantalla completa</span></button>
        </div>
        <span class="ruta-barra entrega-barra" aria-hidden="true"><i style="--p:${total ? hechos / total : 0}"></i></span>
        <article class="parada" data-id="${o.id}">
          <div class="parada-cab"><span class="parada-num">${hechos + 1}</span><span class="ticket-code">${formatGuia(o.codigo)}</span>${o.reintentos > 0 ? `<span class="ticket-intento">Intento ${o.reintentos + 1}</span>` : ''}
            <span class="parada-cobro${o.cobro > 0 ? '' : ' pagado'}">${o.cobro > 0 ? `Cobrar <b>${money(o.cobro)}</b>` : 'Ya pagado'}</span></div>
          <h3 class="parada-nombre">${escapeHTML(o.nombre)}</h3>
          <p class="parada-dir">${escapeHTML(o.direccion)}</p>
          ${o.notas ? `<p class="parada-nota">${escapeHTML(o.notas)}</p>` : ''}
          <div class="parada-acc">
            <a class="btn btn-primary parada-nav" href="${nav}" target="_blank" rel="noopener">${icon.nav}<span>Ir con Google Maps</span></a>
            ${o.telefono ? `<a class="parada-mini" href="tel:+57${o.telefono}" aria-label="Llamar a ${escapeHTML(o.nombre)}">${icon.phone}</a>` : ''}
            <button type="button" class="parada-mini" data-action="open-job" data-id="${o.id}" aria-label="Ver el detalle">${icon.info}</button>
          </div>
          <div class="swipe" data-to="entregado">
            <span class="swipe-fill" aria-hidden="true"></span>
            <span class="swipe-label">Desliza: entregado</span>
            <button type="button" class="swipe-knob" aria-label="Confirmar: entregado">${icon.arrow}</button>
          </div>
          <button type="button" class="btn btn-ghost btn-block fail-btn" data-action="ruta-fail" data-id="${o.id}">No se pudo entregar</button>
        </article>
        ${lista.length > 1 ? `
        <h3 class="sub-titulo">Próximas paradas</h3>
        <ol class="paradas" role="list">${lista.slice(1).map((x, i) => `
          <li><button type="button" data-action="open-job" data-id="${x.id}">
            <span class="paradas-n">${hechos + 2 + i}</span>
            <span class="paradas-txt"><b>${escapeHTML(x.nombre)}</b><small>${escapeHTML(x.direccion)}</small></span>
            <span class="paradas-cobro${x.cobro > 0 ? '' : ' pagado'}">${x.cobro > 0 ? money(x.cobro) : 'Pagado'}</span>
          </button></li>`).join('')}</ol>` : '<p class="ultima">Es la última parada de tu ruta.</p>'}
        <button type="button" class="guia-link" data-action="abrir-escaner">Escanear más pedidos</button>
      </section>`;
  }

  // ---------- Lo que toca ahora ----------
  function pintarMomento(all) {
    const n = Object.fromEntries([...ACTIVAS, 'esperar', 'hecho'].map((k) => [k, all.filter((o) => tarea(o) === k)]));
    pintarMomentos(all, n);
    const partes = [];
    const porLugar = (lista) => {
      const m = new Map();
      lista.forEach((o) => { const c = comercioDe(o); const g = m.get(c.nombre) || { ...c, pedidos: [] }; g.pedidos.push(o); m.set(c.nombre, g); });
      return [...m.values()].sort((a, b) => b.pedidos.length - a.pedidos.length);
    };
    if (n.recoger.length) {
      partes.push(seccion('Para recoger', n.recoger.length, porLugar(n.recoger).map((c) => grupoHTML({
        kicker: 'Recoge en', nombre: c.nombre, sub: c.direccion, pedidos: c.pedidos, mapa: c, tel: c.telefono,
        codigo: 'Al llegar, el comercio escanea tu código y te entrega todos con un toque.',
      })).join('')));
    }
    if (n.llevar.length) {
      partes.push(seccion('Llevar a la bodega', n.llevar.length, grupoHTML({
        kicker: 'Entrega en', nombre: 'Bodega LoEntrego', pedidos: n.llevar, codigo: 'En la bodega escanean tu código y los reciben todos con un toque.',
      })));
    }
    if (!n.recoger.length && !n.llevar.length) {
      if (n.repartir.length) partes.push(entregaHTML(all));
      if (n.devolver.length) {
        partes.push(seccion('Devolver en bodega', n.devolver.length, grupoHTML({
          kicker: 'No se pudieron entregar', nombre: 'Bodega LoEntrego', pedidos: n.devolver, tono: 'alerta',
          codigo: 'Llévalos hoy a la bodega. Si el cliente aparece, entrégalo desde el pedido.',
        })));
      }
      if (n.recibir.length) {
        partes.push(seccion('Listos en bodega', n.recibir.length, grupoHTML({
          kicker: 'Recoge en', nombre: 'Bodega LoEntrego', pedidos: n.recibir, codigo: 'Escanea la guía de cada paquete para sumarlo a tu ruta.',
          extra: `<div class="grupo-acc">${BTN_ESCANEAR.replace('btn-primary', 'btn-ghost')}</div>`,
        })));
      }
      if (n.esperar.length) partes.push(aviso(n.repartir.length ? `${pl(n.esperar.length, 'pedido tuyo aún no llega', 'pedidos tuyos aún no llegan')} a la bodega` : 'Espera tus pedidos',
        'Te avisamos aquí cuando estén listos para recoger.', '', 'espera'));
      if (!partes.length) {
        partes.push(all.length
          ? aviso('¡Ruta completada!', 'No tienes nada pendiente. Si hay más paquetes en bodega, escanéalos para seguir entregando.', BTN_ESCANEAR, 'listo')
          : aviso('Toma tus pedidos en la bodega', 'Escanea la guía de cada paquete que vas a entregar. Los entregas en el orden en que los escanees.', BTN_ESCANEAR));
      }
    }
    if (n.hecho.length) {
      partes.push(`<details class="hechos"><summary>Hechos hoy <span class="count-chip">${n.hecho.length}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
        <ul class="job-list" role="list">${ordenar(n.hecho).map((o) => jobHTML(o)).join('')}</ul></details>`);
    }
    // Solo repinta si cambió: así no se corta el deslizar ni se cierran las listas abiertas
    const el = $('#momento'), html = partes.join('').replace(/__SCAN__/g, icon.scan);
    if (el._html === html) return;
    const abiertos = $$('details[open]', el).map((d) => d.querySelector('summary')?.textContent);
    el._html = html; el.innerHTML = html;
    $$('details', el).forEach((d) => { if (abiertos.includes(d.querySelector('summary')?.textContent)) d.open = true; });
    const o = ruta(all)[0];
    if (o && !n.recoger.length && !n.llevar.length) bindSwipe($('#momento .swipe'), o);
  }

  const icon = {
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5a7 7 0 1 1 14 0C19 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z"/></svg>',
    nav: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.6 3.4a1 1 0 0 0-1.06-.23l-16 6a1 1 0 0 0 .05 1.9l6.65 2.04 2.04 6.65a1 1 0 0 0 1.9.05l6-16a1 1 0 0 0-.23-1.06Z"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
    barras: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5v14M7 5v14M10 5v14M14 5v14M16 5v14M20 5v14"/></svg>',
  };

  let currentId = null;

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
    if (animate) window.LoEntregoMotion?.listChanged($$('.grupo, .parada, .paradas li', $('#momento')));
    if (currentId && $('#sheet-job').dataset.state === 'open') renderJob(currentId);
    if (!$('#foco').hidden) pintarFoco();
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

    $('#job-detail').innerHTML = `
      <div class="ticket">
        <div>${statusPill(o.estado)}<span class="ticket-code">${formatGuia(o.codigo)}</span>${o.reintentos > 0 ? `<span class="ticket-intento">Intento ${o.reintentos + (o.estado === 'devolucion' ? 0 : 1)}</span>` : ''}</div>
        <p class="ticket-kicker">${kicker}</p>
        <h2 class="ticket-name" id="job-name">${escapeHTML(recoger ? com.nombre : o.nombre)}</h2>
        <p class="ticket-amount"><span>${o.cobro > 0 ? (recoger ? 'Se cobra al entregar' : 'Cobrar al cliente') : 'Pedido ya pagado'}</span> <strong>${o.cobro > 0 ? money(o.cobro) : 'No cobrar'}</strong></p>
      </div>
      <div class="job-where">
        <p class="job-address">${escapeHTML(destino.direccion)}</p>
        ${recoger ? `<p class="job-for">Para: <b>${escapeHTML(o.nombre)}</b> · ${escapeHTML(o.direccion)}</p>` : ''}
        ${!recoger && o.notas ? `<p class="job-note">${escapeHTML(o.notas)}</p>` : ''}
      </div>
      ${guia ? `<p class="job-note job-guia">${guia}</p>` : ''}
      ${['por_recoger', 'recogido', 'en_bodega', 'devolucion'].includes(o.estado) && (meToca(o).recoger || meToca(o).entregar) ? `<button type="button" class="btn btn-ghost btn-block" data-action="ver-carnet">${icon.barras} Mostrar mi código</button>` : ''}
      ${finalizado ? '' : `
      <div class="quick-actions">
        ${tel ? `<a class="quick" href="tel:+57${tel}">${icon.phone}<span>Llamar</span></a>` : ''}
        <a class="quick" href="${mapsUrl(destino)}" target="_blank" rel="noopener">${icon.map}<span>Cómo llegar</span></a>
      </div>
      ${enReparto ? `<div class="swipe" data-to="entregado">
        <span class="swipe-fill" aria-hidden="true"></span>
        <span class="swipe-label">Desliza: entregado</span>
        <button type="button" class="swipe-knob" aria-label="Confirmar: entregado">${icon.arrow}</button>
      </div>
      <button type="button" class="btn btn-ghost btn-block fail-btn" data-action="open-fail">No se pudo entregar</button>` : ''}
      ${devolucion ? '<button type="button" class="btn btn-primary btn-block" data-action="entregar-al-final">El cliente apareció: entregado</button>' : ''}`}
      <span class="sheet-section-label">Seguimiento</span>
      <div class="detail-list">${timelineHTML(o)}</div>
      <span class="sheet-section-label">Datos del cliente</span>
      <dl class="detail-list">
        <div class="detail-row"><div><dt>Recibe</dt><dd>${escapeHTML(o.nombre)}</dd></div></div>
        <div class="detail-row"><div><dt>Celular</dt><dd><a href="tel:+57${o.telefono}">${formatPhone(o.telefono)}</a></dd></div></div>
        <div class="detail-row"><div><dt>Fecha de entrega</dt><dd>${window.LE.fechaEntrega(o)}</dd></div></div>
        <div class="detail-row"><div><dt>Dirección de entrega</dt><dd>${escapeHTML(o.direccion)}</dd></div></div>
        ${o.motivo ? `<div class="detail-row"><div><dt>Última novedad</dt><dd>${MOTIVOS[o.motivo] || '—'}${o.nota ? ' · ' + escapeHTML(o.nota) : ''}</dd></div></div>` : ''}
      </dl>`;
    if (enReparto) bindSwipe($('#job-detail .swipe'), o);
  }
  function openJob(id) {
    currentId = id; renderJob(id); openSheet('sheet-job');
    $$('[data-action="open-job"]').forEach((b) => b.toggleAttribute('data-activo', b.dataset.id === id && !b.classList.contains('quick')));
  }

  // ---------- Deslizar para confirmar ----------
  function bindSwipe(swipe, order) {
    if (!swipe) return;
    const knob = $('.swipe-knob', swipe), fill = $('.swipe-fill', swipe);
    let startX = 0, x = 0, max = 0, dragging = false;
    const setX = (v) => { x = Math.max(0, Math.min(max, v)); knob.style.transform = `translateX(${x}px)`; fill.style.transform = `scaleX(${(x + knob.offsetWidth) / swipe.offsetWidth})`; swipe.style.setProperty('--p', max ? x / max : 0); };
    const reset = () => { swipe.classList.add('snap'); setX(0); setTimeout(() => swipe.classList.remove('snap'), 300); };
    const complete = () => { swipe.classList.add('snap', 'done'); setX(max); navigator.vibrate?.(30); setTimeout(() => entregar(order), 220); };
    knob.addEventListener('pointerdown', (e) => { dragging = true; max = swipe.offsetWidth - knob.offsetWidth - 8; startX = e.clientX - x; knob.setPointerCapture(e.pointerId); swipe.classList.remove('snap'); });
    knob.addEventListener('pointermove', (e) => { if (dragging) setX(e.clientX - startX); });
    const end = () => { if (!dragging) return; dragging = false; if (x >= max * 0.85) complete(); else reset(); };
    knob.addEventListener('pointerup', end);
    knob.addEventListener('pointercancel', end);
    knob.addEventListener('click', (e) => { if (e.detail === 0) { max = swipe.offsetWidth - knob.offsetWidth - 8; complete(); } });
  }
  async function entregar(order) {
    let o;
    try { o = REAL ? await store.cambiarEstado(order.id, 'entregado') : store.setEstado(order.id, 'entregado'); }
    catch (e) { toast(e.message, 'error'); renderJob(order.id); return; }
    if (!o) return;
    closeSheet($('#sheet-job'));
    $('#done-msg').textContent = o.cobro > 0 ? `¡Entregado! +${money(o.cobro)}` : '¡Entregado!';
    await window.LoEntregoMotion?.celebrate($('#done-layer'));
    toast(`Entregado · ${formatGuia(o.codigo)}`);
    if (!$('#foco').hidden) siguientePendiente();
  }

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
    $('#codigo-full').hidden = true;
    if ($('#foco').hidden) document.documentElement.classList.remove('foco-abierto');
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
      ultimo = cod;
      $('#carnet-cuerpo').innerHTML = `
        <div class="carnet">
          <div class="carnet-cab"><span class="isotipo carnet-iso" aria-hidden="true"></span><div><b>${escapeHTML(carnet.nombre)}</b><small>Repartidor · LoEntrego</small></div></div>
          <div class="carnet-barras">${barras(cod, { alto: 120, modulo: 4, margen: 40 })}</div>
          <p class="carnet-num"><b>${cod.slice(0, 3)} ${cod.slice(3)}</b></p>
          <div class="carnet-tiempo"><i style="--p:1"></i><span><b>${seg}</b> s</span></div>
        </div>
        <p class="codigo-ayuda">Muéstralo en el comercio y en la bodega: lo escanean y confirman con un toque. Si no lo pueden escanear, que escriban los 6 números. Cambia cada ${PASO} segundos.</p>`;
    }
    const t = $('.carnet-tiempo'); if (t) { t.querySelector('b').textContent = seg; t.querySelector('i').style.setProperty('--p', seg / PASO); }
  }

  // ---------- Escanear pedidos (fase de entrega) ----------
  //  Cada guía leída va a la API y queda a su nombre, en reparto. La cámara sigue abierta para la siguiente.
  const esGuia = (t) => /^\d{10}$/.test(String(t || ''));
  let pararCam = null, tomados = [], leidas = new Map();   // leidas: guía → hasta cuándo no se vuelve a leer
  function errorEsc(m) { const e = $('#esc-error'); e.textContent = m || ''; e.hidden = !m; }
  function cerrarCam() { if (pararCam) { pararCam(); pararCam = null; } }
  function pintarEscaneados() {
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
      navigator.vibrate?.([30, 40, 30]);
      pintarEscaneados();
    } catch (e) {
      navigator.vibrate?.(200);
      errorEsc(`${formatGuia(codigo)}: ${e.message}`);
    }
    if ($('#sheet-escaner').dataset.state === 'open' && !$('#esc-camara').hidden) camara();
  }
  document.addEventListener('le:sheet-close', (e) => { if (e.detail?.id === 'sheet-escaner') cerrarCam(); });

  // ---------- Pantalla completa: un pedido a la vez ----------
  //  Recorre los pedidos pendientes en el mismo orden de la lista. Lo que se va cerrando queda marcado y se sigue con el próximo.
  const foco = { ids: [], i: 0 };
  function abrirFoco() {
    const pend = ruta(store.all());
    if (!pend.length) return;
    const antes = foco.ids[foco.i];
    foco.ids = pend.map((o) => o.id);
    foco.i = Math.max(0, foco.ids.indexOf(antes));
    if (tarea(store.get(foco.ids[foco.i])) === 'hecho') foco.i = 0;
    $('#foco').hidden = false;
    document.documentElement.classList.add('foco-abierto');
    pintarFoco();
    $('#foco [data-action="foco-cerrar"]').focus({ preventScroll: true });
  }
  function cerrarFoco() {
    $('#foco').hidden = true;
    document.documentElement.classList.remove('foco-abierto');
    render();
    $('#btn-comenzar')?.focus({ preventScroll: true });
  }
  function moverFoco(n) {
    const j = foco.i + n;
    if (j < 0 || j >= foco.ids.length) return;
    foco.i = j; pintarFoco(true);
  }
  function siguientePendiente() {
    const k = foco.ids.findIndex((id, j) => j > foco.i && ACTIVAS.includes(tarea(store.get(id) || {})));
    const k0 = k >= 0 ? k : foco.ids.findIndex((id) => ACTIVAS.includes(tarea(store.get(id) || {})));
    if (k0 < 0) { cerrarFoco(); toast('¡Listo! No te quedan pedidos pendientes'); return; }
    foco.i = k0; pintarFoco(true);
  }
  function pintarFoco(nuevo = false) {
    const o = store.get(foco.ids[foco.i]);
    if (!o) { cerrarFoco(); return; }
    const t = tarea(o), recoger = mioRecoger(o), com = comercioDe(o);
    const lugar = recoger ? com : o;
    const listos = foco.ids.filter((id) => !ACTIVAS.includes(tarea(store.get(id) || {}))).length;
    $('#foco-cuenta').innerHTML = `<b>${foco.i + 1}</b> de ${foco.ids.length}`;
    $('#foco-barra').style.setProperty('--p', foco.ids.length ? listos / foco.ids.length : 0);
    $('#foco-ant').disabled = foco.i === 0;
    $('#foco-sig').disabled = foco.i >= foco.ids.length - 1;
    const cerrado = !ACTIVAS.includes(t);
    const html = `
      <article class="foco-card${cerrado ? ' foco-cerrado' : ''}" data-tarea="${t}">
        <div class="foco-cab"><span class="foco-num">${foco.i + 1}</span><span class="foco-hint">${pista(o)}</span>${o.reintentos > 0 ? `<span class="ticket-intento">Intento ${o.reintentos + 1}</span>` : ''}</div>
        <p class="foco-guia">${formatGuia(o.codigo)}</p>
        <h2 class="foco-nombre" id="foco-nombre">${escapeHTML(o.nombre)}</h2>
        <p class="foco-dir">${escapeHTML(o.direccion)}</p>
        ${recoger ? `<p class="foco-donde">Lo recoges en <b>${escapeHTML(com.nombre)}</b>${com.direccion ? ` · ${escapeHTML(com.direccion)}` : ''}</p>` : ''}
        ${o.notas && !recoger ? `<p class="ruta-nota">${escapeHTML(o.notas)}</p>` : ''}
        <p class="foco-cobro"><span>${o.cobro > 0 ? (o.estado === 'entregado' ? 'Cobrado' : t === 'repartir' || t === 'devolver' ? 'Cobrar al cliente' : 'Se cobra al entregar') : 'Pedido ya pagado'}</span><strong>${o.cobro > 0 ? money(o.cobro) : 'No cobrar'}</strong></p>
        ${cerrado ? `<p class="foco-listo">${icon.check}<span>${ESTADOS[o.estado]?.label || 'Listo'}</span></p>` : `
        <div class="quick-actions">
          ${(recoger ? com.telefono : o.telefono) ? `<a class="quick" href="tel:+57${recoger ? com.telefono : o.telefono}">${icon.phone}<span>Llamar</span></a>` : ''}
          <a class="quick" href="${mapsUrl(lugar)}" target="_blank" rel="noopener">${icon.map}<span>Cómo llegar</span></a>
          <button type="button" class="quick" data-action="open-job" data-id="${o.id}">${icon.info}<span>Detalle</span></button>
        </div>
        ${t === 'repartir' ? `<div class="swipe" data-to="entregado">
          <span class="swipe-fill" aria-hidden="true"></span>
          <span class="swipe-label">Desliza: entregado</span>
          <button type="button" class="swipe-knob" aria-label="Confirmar: entregado">${icon.arrow}</button>
        </div>
        <button type="button" class="btn btn-ghost btn-block fail-btn" data-action="ruta-fail" data-id="${o.id}">No se pudo entregar</button>` : ''}
        ${['recoger', 'llevar', 'recibir', 'devolver'].includes(t) ? `<button type="button" class="guia-codigo foco-codigo" data-action="ver-carnet">${icon.barras}<span><b>Mostrar mi código</b><small>${t === 'recoger' ? 'el comercio lo escanea y te entrega todo' : 'en la bodega lo escanean y listo'}</small></span></button>` : ''}`}
      </article>`;
    const cuerpo = $('#foco-cuerpo');
    if (cuerpo._html === html) return;   // sin cambios: no se corta el deslizar
    cuerpo._html = html; cuerpo.innerHTML = html;
    if (nuevo) { cuerpo.scrollTop = 0; cuerpo.firstElementChild.classList.add('foco-entra'); }
    if (t === 'repartir') bindSwipe($('#foco .swipe'), o);
  }
  on('foco-abrir', abrirFoco);
  on('foco-cerrar', cerrarFoco);
  on('foco-mover', (el) => moverFoco(Number(el.dataset.n)));
  document.addEventListener('keydown', (e) => {
    if ($('#foco').hidden || $$('.sheet-overlay[data-state="open"]').length) return;
    if (e.key === 'Escape') cerrarFoco();
    else if (e.key === 'ArrowRight') moverFoco(1);
    else if (e.key === 'ArrowLeft') moverFoco(-1);
  });
  // Deslizar de lado (fuera del botón de entregado) cambia de pedido
  let x0 = null;
  document.addEventListener('pointerdown', (e) => { x0 = e.target.closest?.('#foco-cuerpo') && !e.target.closest('.swipe') ? [e.clientX, e.clientY] : null; });
  document.addEventListener('pointerup', (e) => {
    if (!x0) return;
    const dx = e.clientX - x0[0], dy = e.clientY - x0[1]; x0 = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) moverFoco(dx < 0 ? 1 : -1);
  });

  // ---------- Acciones ----------
  on('open-job', (el) => openJob(el.dataset.id));
  on('open-fail', openFail);
  on('ver-carnet', verCarnet);
  on('abrir-escaner', abrirEscaner);
  on('esc-listo', () => { closeSheet($('#sheet-escaner')); render(); abrirFoco(); });
  on('ruta-fail', (el) => { currentId = el.dataset.id; openFail(); });
  on('entregar-al-final', () => { const o = store.get(currentId); if (o && confirm(`¿Entregaste ${formatGuia(o.codigo)} a ${o.nombre}? Se quita la novedad de hoy.`)) entregar(o); });
  document.addEventListener('le:orders', () => render());

  document.addEventListener('DOMContentLoaded', () => {
    render();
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
