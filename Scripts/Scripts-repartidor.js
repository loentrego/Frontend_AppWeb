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
  const { $, $$, ZONAS, ESTADOS, FINALES, MOTIVOS, REAL, money, formatPhone, escapeHTML, mapsUrl, formatGuia,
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

  // Filtros: lo de ahora (el paso actual), todo lo pendiente y lo ya hecho
  let filtro = 'ahora', pasoActual = null;
  const FILTROS = {
    ahora: (o) => pasoActual && tarea(o) === pasoActual,
    pendientes: (o) => ACTIVAS.includes(tarea(o)) || tarea(o) === 'esperar',
    hechos: (o) => tarea(o) === 'hecho',
  };
  const VACIOS = {
    ahora: ['¡Ruta completada!', 'No tienes nada pendiente por ahora.'],
    pendientes: ['Nada pendiente', 'Cuando te asignen pedidos aparecerán aquí.'],
    hechos: ['Aún nada terminado', 'Lo que completes hoy aparece aquí.'],
  };
  const FASE = { repartir: 0, devolver: 1, recoger: 2, llevar: 3, recibir: 4, esperar: 5, hecho: 6 };
  const ordenar = (list) => [...list].sort((a, b) => (FASE[tarea(a)] - FASE[tarea(b)]) || (tarea(a) === 'repartir' ? hora0(a) - hora0(b) : 0) || a.codigo.localeCompare(b.codigo));

  // ---------- Guía del día: los pasos y qué hacer ahora ----------
  function renderGuia(all) {
    const el = $('#guia-rep'); if (!el) return;
    const n = Object.fromEntries([...ACTIVAS, 'esperar', 'hecho'].map((k) => [k, all.filter((o) => tarea(o) === k)]));
    // el primer paso con algo por hacer; si solo queda esperar, se espera
    // con pedidos en la mano, la ruta va primero (recoger y llevar siguen antes: hasta no terminarlos no hay entregas)
    pasoActual = ['recoger', 'llevar', 'repartir', 'devolver', 'recibir'].find((k) => n[k].length) || null;
    const tuvo = (k) => all.some((o) => {
      const t = meToca(o);
      if (k === 'recoger' || k === 'llevar') return t.recoger;
      if (k === 'devolver') return t.entregar && (o.reintentos > 0 || o.estado === 'devolucion');
      return t.entregar;
    });
    const idx = pasoActual ? ACTIVAS.indexOf(pasoActual) : (n.esperar.length ? 2 : 99);
    const pasos = PASOS.filter((p) => tuvo(p.k) || n[p.k].length);
    const stepper = pasos.length ? `<ol class="guia-pasos">${pasos.map((p) => {
      const i = ACTIVAS.indexOf(p.k), c = n[p.k].length;
      const estado = (c && p.k === pasoActual) || (!pasoActual && p.k === 'recibir' && n.esperar.length) ? 'actual' : !c && i < idx ? 'hecho' : 'pendiente';
      return `<li data-estado="${estado}"><span class="guia-bola">${estado === 'hecho' ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>' : c || ''}</span><span class="guia-nombre">${p.corto}</span></li>`;
    }).join('')}</ol>` : '';

    const pl = (c, a, b) => `${c} ${c === 1 ? a : b}`;
    let titulo = '', texto = '', extra = '', tono = 'info', codigo = true;
    if (pasoActual === 'recoger') {
      const porCom = new Map();
      n.recoger.forEach((o) => { const c = comercioDe(o); const g = porCom.get(c.nombre) || { ...c, n: 0 }; g.n++; porCom.set(c.nombre, g); });
      const coms = [...porCom.values()];
      titulo = coms.length === 1 ? `Recoge ${pl(n.recoger.length, 'pedido', 'pedidos')} en ${escapeHTML(coms[0].nombre)}` : `Recoge ${pl(n.recoger.length, 'pedido', 'pedidos')} en ${coms.length} comercios`;
      texto = 'Al llegar, muestra tu código: el comercio lo escanea y te entrega todo con un toque.';
      extra = `<ul class="guia-coms">${coms.map((c) => `<li><span><b>${escapeHTML(c.nombre)}</b><small>${escapeHTML(c.direccion || '')}</small></span><span class="guia-n">${c.n}</span>
        <a class="guia-mini" href="${mapsUrl(c)}" target="_blank" rel="noopener" aria-label="Cómo llegar a ${escapeHTML(c.nombre)}">${icon.map}</a>${c.telefono ? `<a class="guia-mini" href="tel:+57${c.telefono}" aria-label="Llamar a ${escapeHTML(c.nombre)}">${icon.phone}</a>` : ''}</li>`).join('')}</ul>`;
    } else if (pasoActual === 'llevar') {
      titulo = `Lleva ${pl(n.llevar.length, 'pedido', 'pedidos')} a la bodega`;
      texto = 'En la bodega muestra tu código: los reciben todos con un toque y salen de tu lista.';
    } else if (pasoActual === 'recibir') {
      const faltan = n.esperar.length;
      titulo = faltan ? `${n.recibir.length} de ${n.recibir.length + faltan} pedidos tuyos ya están en bodega` : `Tus ${pl(n.recibir.length, 'pedido ya está', 'pedidos ya están')} en bodega`;
      texto = faltan ? 'Puedes recibir los que ya llegaron o esperar a que lleguen todos. Muestra tu código en la bodega.' : 'Acércate a la bodega y muestra tu código para recibirlos.';
      tono = faltan ? 'info' : 'listo';
    } else if (pasoActual === 'repartir') {
      if (pintarGuia(el, 'listo', stepper + rutaHTML(all))) bindSwipe($('#guia-rep .swipe'), store.get(el.dataset.ruta));
      return;
    } else if (pasoActual === 'devolver') {
      titulo = `Devuelve ${pl(n.devolver.length, 'pedido', 'pedidos')} en la bodega`;
      texto = 'No se pudieron entregar: llévalos hoy a la bodega y muestra tu código. Si el cliente aparece, entrégalo desde el pedido.';
      tono = 'alerta';
    } else if (n.esperar.length) {
      titulo = 'Espera tus pedidos';
      texto = `${pl(n.esperar.length, 'pedido tuyo aún no llega', 'pedidos tuyos aún no llegan')} a la bodega. Te avisamos aquí cuando estén listos.`;
      tono = 'espera';
    } else if (all.length) {
      titulo = '¡Ruta completada!'; texto = 'No tienes nada pendiente. Si hay más paquetes en bodega, escanéalos para seguir entregando.'; codigo = false; tono = 'listo';
    } else {
      titulo = 'Toma tus pedidos en la bodega'; texto = 'Escanea la guía de cada paquete que vas a entregar. Los entregas en el orden en que los escanees.'; codigo = false; tono = 'espera';
    }
    const escanear = faseEntrega(all) && pasoActual !== 'devolver'
      ? `<button type="button" class="guia-codigo" data-action="abrir-escaner">${icon.scan}<span><b>Escanear pedidos</b><small>guía por guía, en bodega</small></span></button>` : '';
    pintarGuia(el, tono, `${stepper}
      <div class="guia-ahora">
        <span class="guia-kicker">${pasoActual || n.esperar.length ? 'Ahora' : 'Hoy'}</span>
        <h2 class="guia-titulo">${titulo}</h2>
        <p class="guia-texto">${texto}</p>
        ${extra}
        ${codigo ? `<button type="button" class="guia-codigo" data-action="ver-carnet">${icon.barras}<span><b>Mostrar mi código</b><small>lo escanean y listo</small></span></button>` : ''}
        ${escanear}
      </div>`);
  }
  // Solo repinta si cambió (así no se corta el deslizar mientras la lista se actualiza sola)
  function pintarGuia(el, tono, html) {
    el.dataset.tono = tono;
    if (el._html === html) return false;
    el._html = html; el.innerHTML = html;
    return true;
  }

  // ---------- Ruta de entrega: un pedido a la vez, en el orden en que los escaneó ----------
  function rutaHTML(all) {
    const lista = ruta(all);
    const o = lista[0], sig = lista[1];
    const hechos = all.filter((x) => meToca(x).entregar && (x.historial || []).some(([e]) => e === 'en_reparto') && ['entregado', 'devolucion', 'no_entregado'].includes(x.estado)).length;
    const total = hechos + lista.length;
    $('#guia-rep').dataset.ruta = o.id;
    return `
      <div class="ruta">
        <div class="ruta-top">
          <span class="guia-kicker">Entrega ${hechos + 1} de ${total}</span>
          <span class="ruta-barra" aria-hidden="true"><i style="--p:${total ? hechos / total : 0}"></i></span>
        </div>
        <article class="ruta-card">
          <div class="ruta-cab"><span class="ruta-num">${hechos + 1}</span><span class="ticket-code">${formatGuia(o.codigo)}</span>${o.reintentos > 0 ? `<span class="ticket-intento">Intento ${o.reintentos + 1}</span>` : ''}</div>
          <h2 class="ruta-nombre">${escapeHTML(o.nombre)}</h2>
          <p class="ruta-dir">${escapeHTML(o.direccion)}</p>
          ${o.notas ? `<p class="ruta-nota">${escapeHTML(o.notas)}</p>` : ''}
          <p class="ruta-cobro"><span>${o.cobro > 0 ? 'Cobrar al cliente' : 'Pedido ya pagado'}</span><strong>${o.cobro > 0 ? money(o.cobro) : 'No cobrar'}</strong></p>
          <div class="quick-actions">
            ${o.telefono ? `<a class="quick" href="tel:+57${o.telefono}">${icon.phone}<span>Llamar</span></a>` : ''}
            <a class="quick" href="${mapsUrl(o)}" target="_blank" rel="noopener">${icon.map}<span>Cómo llegar</span></a>
            <button type="button" class="quick" data-action="open-job" data-id="${o.id}">${icon.info}<span>Detalle</span></button>
          </div>
          <div class="swipe" data-to="entregado">
            <span class="swipe-fill" aria-hidden="true"></span>
            <span class="swipe-label">Desliza: entregado</span>
            <button type="button" class="swipe-knob" aria-label="Confirmar: entregado">${icon.arrow}</button>
          </div>
          <button type="button" class="btn btn-ghost btn-block fail-btn" data-action="ruta-fail" data-id="${o.id}">No se pudo entregar</button>
        </article>
        ${sig ? `<p class="ruta-sig"><span>Después</span><b>${escapeHTML(sig.nombre)}</b> · ${escapeHTML(sig.direccion)}${lista.length > 2 ? ` <small>y ${lista.length - 2} más</small>` : ''}</p>` : '<p class="ruta-sig"><span>Último</span>Es el último pedido de tu ruta.</p>'}
        <button type="button" class="link-btn ruta-mas" data-action="abrir-escaner">Escanear más pedidos</button>
      </div>`;
  }

  const icon = {
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5a7 7 0 1 1 14 0C19 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    scan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13 8v8M17 8v8"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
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
  function jobHTML(o) {
    const cobro = o.cobro > 0 ? `<span class="job-amount">${money(o.cobro)}</span>` : '<span class="job-amount paid">Pagado</span>';
    const intento = o.reintentos > 0 ? `<span class="job-intento">Intento ${o.reintentos + 1}</span>` : '';
    const recoger = mioRecoger(o);
    return `
      <li>
        <button type="button" class="order-item job-item" data-action="open-job" data-id="${o.id}" data-estado="${o.estado}" aria-haspopup="dialog">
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
    renderGuia(all);
    $('#btn-escanear').hidden = !faseEntrega(all);
    const counts = Object.fromEntries(Object.keys(FILTROS).map((k) => [k, all.filter(FILTROS[k]).length]));
    $$('[data-count]').forEach((el) => { el.textContent = counts[el.dataset.count] ?? 0; });
    const nomAhora = { recoger: 'Recoger', llevar: 'A bodega', recibir: 'Recibir', repartir: 'Repartir', devolver: 'Devolver' }[pasoActual];
    const chipAhora = $('[data-filter="ahora"] .chip-txt'); if (chipAhora) chipAhora.textContent = nomAhora ? `Ahora · ${nomAhora}` : 'Ahora';
    $('#jobs-title').textContent = filtro === 'ahora' && nomAhora ? 'Pedidos de este paso' : filtro === 'hechos' ? 'Hechos hoy' : 'Mis pedidos';
    const list = $('#job-list');
    // Repartiendo, "Ahora" es la ruta de arriba (uno a la vez): aquí no se amontonan
    const enRuta = filtro === 'ahora' && pasoActual === 'repartir';
    const visibles = enRuta ? [] : ordenar(all.filter(FILTROS[filtro]));
    if (enRuta) $('#jobs-title').textContent = 'Tu ruta va arriba, un pedido a la vez';
    list.innerHTML = visibles.map(jobHTML).join('');
    $('#jobs-empty').hidden = enRuta || visibles.length > 0;
    const [t, sub] = VACIOS[filtro];
    $('#empty-title').textContent = t;
    $('#empty-sub').textContent = sub;
    if (animate) window.LoEntregoMotion?.listChanged($$('.job-item', list));
    if (currentId && $('#sheet-job').dataset.state === 'open') renderJob(currentId);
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
  function openJob(id) { currentId = id; renderJob(id); openSheet('sheet-job'); }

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
  let carnet = null, carnetTimer = 0, ultimo = '';
  async function verCarnet() {
    closeSheet($('#sheet-job'));
    openSheet('sheet-carnet');
    if (!carnet) {
      try { carnet = REAL ? await store.carnet() : { nombre: 'Repartidor de prueba', secreto: '3132333435363738393031323334353637383930' }; }
      catch (e) { $('#carnet-cuerpo').innerHTML = `<p class="sheet-sub">${escapeHTML(e.message)}</p>`; return; }
    }
    pintarCarnet();
    clearInterval(carnetTimer);
    carnetTimer = setInterval(() => { if ($('#sheet-carnet').dataset.state !== 'open') { clearInterval(carnetTimer); return; } pintarCarnet(); }, 1000);
  }
  async function pintarCarnet() {
    const { totp, barras, segundosRestantes, PASO } = window.LECarnet;
    const cod = await totp(carnet.secreto);
    const seg = segundosRestantes();
    if (cod !== ultimo) {
      ultimo = cod;
      $('#carnet-cuerpo').innerHTML = `
        <div class="carnet">
          <div class="carnet-cab"><span class="isotipo carnet-iso" aria-hidden="true"></span><div><b>${escapeHTML(carnet.nombre)}</b><small>Repartidor · LoEntrego</small></div></div>
          <div class="carnet-barras">${barras(cod, { alto: 90, modulo: 4, margen: 40 })}</div>
          <p class="carnet-num"><b>${cod.slice(0, 3)} ${cod.slice(3)}</b></p>
          <div class="carnet-tiempo"><i style="--p:1"></i><span><b>${seg}</b> s</span></div>
        </div>
        <p class="sheet-sub carnet-ayuda">Muéstralo en el comercio y en la bodega: lo escanean y confirman con un toque. Si no lo pueden escanear, que escriban los 6 números. Cambia cada ${PASO} segundos.</p>`;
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

  function setFilter(f) { filtro = f; $$('[data-action="filter"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === f))); }

  // ---------- Acciones ----------
  on('open-job', (el) => openJob(el.dataset.id));
  on('open-fail', openFail);
  on('ver-carnet', verCarnet);
  on('abrir-escaner', abrirEscaner);
  on('esc-listo', () => { closeSheet($('#sheet-escaner')); setFilter('ahora'); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); $('.app-scroll')?.scrollTo?.({ top: 0, behavior: 'smooth' }); });
  on('ruta-fail', (el) => { currentId = el.dataset.id; openFail(); });
  on('entregar-al-final', () => { const o = store.get(currentId); if (o && confirm(`¿Entregaste ${formatGuia(o.codigo)} a ${o.nombre}? Se quita la novedad de hoy.`)) entregar(o); });
  on('filter', (el) => { setFilter(el.dataset.filter); render({ animate: true }); });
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
