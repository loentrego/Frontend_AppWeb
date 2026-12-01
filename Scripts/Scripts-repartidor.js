// ============ PANEL DEL REPARTIDOR ============
// Usa el núcleo compartido (Scripts-app.js → window.LE) y el carnet (carnet.js → window.LECarnet).
//
// Cadena de custodia: el repartidor no cambia los pasos de recogida y bodega; los confirma quien recibe
// escaneando SU CÓDIGO (comercio y bodega). Él solo marca, en reparto: entregado o no se pudo
// (novedad → devolución con un reintento). Si el cliente aparece después, lo entrega desde la devolución.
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
  const mioRecoger = (o) => meToca(o).recoger && ['por_recoger', 'recogido'].includes(o.estado);
  const mioEntregar = (o) => meToca(o).entregar && !FINALES.includes(o.estado) && !mioRecoger(o);

  // Filtros por fase
  const FILTROS = {
    pendientes: (o) => !FINALES.includes(o.estado),
    recoger: (o) => meToca(o).recoger && o.estado === 'por_recoger',
    bodega: (o) => meToca(o).recoger && o.estado === 'recogido',
    reparto: (o) => meToca(o).entregar && o.estado === 'en_reparto',
    devoluciones: (o) => meToca(o).entregar && o.estado === 'devolucion',
    completados: (o) => FINALES.includes(o.estado),
    todos: () => true,
  };
  const VACIOS = {
    pendientes: ['¡Ruta completada!', 'No tienes pedidos pendientes.'],
    recoger: ['Nada por recoger', 'Cuando te asignen recogidas aparecerán aquí.'],
    bodega: ['Nada para la bodega', 'Lo que recojas en los comercios aparece aquí hasta entregarlo en bodega.'],
    reparto: ['Nada en reparto', 'Cuando la bodega te entregue tus pedidos aparecen aquí.'],
    devoluciones: ['Sin devoluciones', 'Los pedidos que no se pudieron entregar aparecen aquí hasta devolverlos a la bodega.'],
    completados: ['Aún sin completar', 'Tus entregas del día aparecerán aquí.'],
    todos: ['Sin pedidos asignados', 'Cuando te asignen pedidos aparecerán aquí.'],
  };
  const FASE = { en_reparto: 0, devolucion: 1, por_recoger: 2, recogido: 3, en_bodega: 4 };
  const ordenar = (list) => [...list].sort((a, b) =>
    (FINALES.includes(a.estado) - FINALES.includes(b.estado)) || ((FASE[a.estado] ?? 9) - (FASE[b.estado] ?? 9)) || a.codigo.localeCompare(b.codigo));

  const icon = {
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z"/></svg>',
    map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5a7 7 0 1 1 14 0C19 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    barras: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5v14M7 5v14M10 5v14M14 5v14M16 5v14M20 5v14"/></svg>',
  };

  let filtro = 'pendientes';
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

  // ---------- Aviso del momento: qué hacer ahora ----------
  function renderAviso(all) {
    const el = $('#aviso-rep'); if (!el) return;
    const porEntregar = all.filter((o) => meToca(o).entregar && ['por_recoger', 'recogido', 'en_bodega'].includes(o.estado));
    const listos = porEntregar.filter((o) => o.estado === 'en_bodega').length;
    const recoger = all.filter(FILTROS.recoger).length, aBodega = all.filter(FILTROS.bodega).length, dev = all.filter(FILTROS.devoluciones).length;
    let html = '';
    if (porEntregar.length && listos === porEntregar.length) {
      html = `<b>Tus ${listos} pedido${listos === 1 ? '' : 's'} de hoy ya están en bodega.</b><span>Acércate y muestra tu código para recibirlos.</span>`;
      el.dataset.tono = 'listo';
    } else if (recoger) {
      html = `<b>Tienes ${recoger} recogida${recoger === 1 ? '' : 's'}.</b><span>En cada comercio muestra tu código: ellos confirman la entrega.</span>`;
      el.dataset.tono = 'info';
    } else if (aBodega) {
      html = `<b>Llevas ${aBodega} pedido${aBodega === 1 ? '' : 's'} para la bodega.</b><span>Allá muestran tu código y los reciben con un toque.</span>`;
      el.dataset.tono = 'info';
    } else if (dev) {
      html = `<b>Tienes ${dev} devolución${dev === 1 ? '' : 'es'}.</b><span>Entrégalas hoy en la bodega mostrando tu código.</span>`;
      el.dataset.tono = 'alerta';
    } else if (porEntregar.length) {
      html = `<b>${listos} de ${porEntregar.length} pedidos tuyos ya están en bodega.</b><span>Te avisamos aquí cuando lleguen todos.</span>`;
      el.dataset.tono = 'espera';
    }
    el.hidden = !html;
    el.innerHTML = html ? `<span class="aviso-txt">${html}</span><button type="button" class="aviso-btn" data-action="ver-carnet">${icon.barras}Mi código</button>` : '';
  }

  // ---------- Lista de pedidos ----------
  function pista(o) {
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
    renderAviso(all);
    const counts = Object.fromEntries(Object.keys(FILTROS).map((k) => [k, all.filter(FILTROS[k]).length]));
    $$('[data-count]').forEach((el) => { el.textContent = counts[el.dataset.count] ?? 0; });
    const list = $('#job-list');
    const visibles = ordenar(all.filter(FILTROS[filtro]));
    list.innerHTML = visibles.map(jobHTML).join('');
    $('#jobs-empty').hidden = visibles.length > 0;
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

  // ---------- Mi código (carnet): cédula + 6 dígitos que cambian cada 30 s ----------
  let carnet = null, carnetTimer = 0, ultimo = '';
  async function verCarnet() {
    closeSheet($('#sheet-job'));
    openSheet('sheet-carnet');
    if (!carnet) {
      try { carnet = REAL ? await store.carnet() : { nombre: 'Repartidor de prueba', documento: '1010101010', secreto: '3132333435363738393031323334353637383930' }; }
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
          <div class="carnet-cab"><span class="isotipo carnet-iso" aria-hidden="true"></span><div><b>${escapeHTML(carnet.nombre)}</b><small>Repartidor · C.C. ${Number(carnet.documento).toLocaleString('es-CO')}</small></div></div>
          <div class="carnet-barras">${barras(carnet.documento + cod, { alto: 90, modulo: 3 })}</div>
          <p class="carnet-num"><span>${carnet.documento}</span><b>${cod.slice(0, 3)} ${cod.slice(3)}</b></p>
          <div class="carnet-tiempo"><i style="--p:1"></i><span><b>${seg}</b> s</span></div>
        </div>
        <p class="sheet-sub carnet-ayuda">Muéstralo en el comercio y en la bodega: lo escanean y confirman con un toque. Si no lo pueden escanear, que escriban tu cédula y el código de 6 dígitos. Cambia cada ${PASO} segundos.</p>`;
    }
    const t = $('.carnet-tiempo'); if (t) { t.querySelector('b').textContent = seg; t.querySelector('i').style.setProperty('--p', seg / PASO); }
  }

  function setFilter(f) { filtro = f; $$('[data-action="filter"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === f))); }

  // ---------- Acciones ----------
  on('open-job', (el) => openJob(el.dataset.id));
  on('open-fail', openFail);
  on('ver-carnet', verCarnet);
  on('entregar-al-final', () => { const o = store.get(currentId); if (o && confirm(`¿Entregaste ${formatGuia(o.codigo)} a ${o.nombre}? Se quita la novedad de hoy.`)) entregar(o); });
  on('filter', (el) => { setFilter(el.dataset.filter); render({ animate: true }); });
  document.addEventListener('le:orders', () => render());

  document.addEventListener('DOMContentLoaded', () => {
    render();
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
