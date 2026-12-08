// ============ PANEL DEL COMERCIO ============
// Usa el núcleo compartido (Scripts-app.js → window.LE).
(() => {
  'use strict';
  const { $, $$, initials, formatGuia, ZONAS, ZONAS_LISTAS, ESTADOS, FINALES, FALLIDOS, MOTIVOS, REAL, money, parseMoney, formatPhone, isPhoneCO, escapeHTML, fechaEntrega, fechaTxt,
          store, statusPill, trackHTML, timelineHTML, toast, openSheet, closeSheet, on } = window.LE;

  let filtro = 'todos';
  // Dos pestañas: lo creado hoy, y lo de días anteriores que sigue abierto o se cerró hoy.
  // Lo cerrado en otra jornada ya no llega aquí: está en Mi cuenta → Historial.
  let vista = 'hoy';
  const esDeHoy = (o) => o.de_hoy !== false;
  const enVista = (o) => esDeHoy(o) === (vista === 'hoy');

  // Guías en blanco y negro o a color: se recuerda en este dispositivo
  const K_VERSION = 'loentrego-guia-version';
  let version = 'tinta';
  try { if (localStorage.getItem(K_VERSION) === 'color') version = 'color'; } catch { /* modo privado */ }
  const versionHTML = () => `<div class="theme-switch switch-2" role="radiogroup" aria-label="Color de la guía">
      ${[['tinta', 'Blanco y negro'], ['color', 'A color']].map(([v, t]) => `<button type="button" class="theme-option" role="radio" aria-checked="${v === version}" data-action="guia-version" data-version="${v}"><i class="muestra muestra-${v}" aria-hidden="true"></i>${t}</button>`).join('')}
    </div>`;
  let currentId = null;

  // ---------- Filtros ----------
  const enCurso = (o) => ['recogido', 'en_bodega', 'en_reparto', 'devolucion'].includes(o.estado);
  const FILTROS = {
    todos: () => true,
    por_recoger: (o) => o.estado === 'por_recoger',
    curso: enCurso,
    entregado: (o) => o.estado === 'entregado',
    no_entregado: (o) => FALLIDOS.includes(o.estado),
  };
  const VACIOS_ANTERIORES = {
    todos: ['Nada pendiente de días anteriores', 'Lo ya cerrado está en Mi cuenta → Historial de pedidos.'],
    por_recoger: ['Nada por recoger', 'No te quedan pedidos de otros días por recoger.'],
    curso: ['Nada en camino ahora', 'No hay pedidos de otros días en camino.'],
    entregado: ['Aún sin entregas hoy', 'Aquí verás lo de días anteriores que se entregue hoy.'],
    no_entregado: ['Sin novedades', 'Ningún pedido de otros días ha fallado hoy.'],
  };
  const VACIOS = {
    todos: ['Aún no tienes pedidos hoy', 'Toca “Nuevo pedido” para crear el primero.'],
    por_recoger: ['Nada por recoger', 'Todos tus pedidos ya salieron.'],
    curso: ['Nada en camino ahora', 'Aquí verás los pedidos que van rumbo a tu cliente.'],
    entregado: ['Aún sin entregas hoy', 'Los pedidos entregados aparecerán aquí.'],
    no_entregado: ['Sin novedades', 'Ningún pedido ha fallado hoy. 🎉'],
  };

  // ---------- Render ----------
  function orderItemHTML(o, conFecha = false) {
    const cobro = o.cobro > 0
      ? `<span class="order-amount">${money(o.cobro)}</span>`
      : `<span class="order-amount paid">Pagado</span>`;
    return `
      <li>
        <button type="button" class="order-item" data-action="open-order" data-id="${o.id}" data-estado="${o.estado}" aria-haspopup="dialog">
          <span class="order-info">
            <span class="order-name">${escapeHTML(o.nombre)}</span>
            <span class="order-sub">${escapeHTML(o.direccion)}${ZONAS[o.zona] ? ' · ' + ZONAS[o.zona].nombre : ''}</span>
            ${conFecha && o.creado ? `<span class="order-fecha">Creado ${fechaTxt(new Date(o.creado))}</span>` : ''}
          </span>
          <span class="order-side">${cobro}<span class="order-code">${window.LE.formatGuia(o.codigo)}</span>${o.reintentos > 0 ? `<span class="job-intento">Intento ${o.reintentos + 1}</span>` : ''}</span>
          <span class="order-track">${trackHTML(o)}${statusPill(o.estado)}</span>
        </button>
      </li>`;
  }

  function render({ newId = null, animate = false } = {}) {
    // Los pedidos de este comercio (la API solo le entrega los suyos)
    const all = store.all();
    const deVista = all.filter(enVista);
    // Stats y contadores
    const counts = Object.fromEntries(Object.keys(FILTROS).map((k) => [k, deVista.filter(FILTROS[k]).length]));
    // El resumen de arriba suma las dos pestañas: creados hoy, todo lo abierto y lo entregado hoy
    const abiertos = all.filter((o) => !FINALES.includes(o.estado));
    const stats = { total: all.filter((o) => esDeHoy(o) && o.estado !== 'cancelado').length, curso: abiertos.length, entregado: all.filter(FILTROS.entregado).length };
    $('#n-hoy').textContent = all.filter(esDeHoy).length;
    $('#n-anteriores').textContent = all.filter((o) => !esDeHoy(o)).length;
    $$('[data-stat]').forEach((el) => { el.textContent = stats[el.dataset.stat] ?? 0; });
    $$('[data-count]').forEach((el) => { el.textContent = counts[el.dataset.count] ?? 0; });

    // Guías del día: aparece si hay pedidos de la jornada sin cancelar
    const deHoy = all.filter((o) => esDeHoy(o) && o.estado !== 'cancelado').length;
    $('#guias-caja').hidden = vista !== 'hoy' || !deHoy;
    $('#guias-dia-n').textContent = deHoy;

    // Lista
    const list = $('#order-list');
    const visibles = deVista.filter(FILTROS[filtro]);
    list.innerHTML = visibles.map((o) => orderItemHTML(o, vista === 'anteriores')).join('');
    const empty = $('#orders-empty');
    empty.hidden = visibles.length > 0;
    [$('#empty-title').textContent, $('#empty-sub').textContent] = (vista === 'hoy' ? VACIOS : VACIOS_ANTERIORES)[filtro];

    if (newId) window.LoEntregoMotion?.orderAdded(newId);
    else if (animate) window.LoEntregoMotion?.listChanged($$('.order-item', list));

    // Si el detalle está abierto, refrescarlo (p. ej. el repartidor cambió el estado)
    if (currentId && $('#sheet-order').dataset.state === 'open') renderDetail(currentId);
    renderPreparar(all);
  }

  // ---------- Detalle ----------
  function renderDetail(id) {
    const o = store.get(id);
    if (!o) return;
    const puedeEliminar = o.estado === 'por_recoger';
    const editBtn = (label) => `<button type="button" class="edit-btn" data-action="edit-field" aria-label="Editar ${label}"${puedeEliminar ? '' : ' disabled hidden'}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg></button>`;
    $('#order-detail').innerHTML = `
      <div class="ticket">
        <div>${statusPill(o.estado)}<span class="ticket-code">${window.LE.formatGuia(o.codigo)}</span></div>
        <h2 class="ticket-name" id="od-nombre">${escapeHTML(o.nombre)}</h2>
        <p class="ticket-amount"><span>${o.cobro > 0 ? 'Cobro contraentrega' : 'Pedido ya pagado'}</span> <strong>${money(o.cobro)}</strong></p>
      </div>

      <span class="sheet-section-label">Seguimiento</span>
      <div class="detail-list">${timelineHTML(o)}</div>

      <span class="sheet-section-label">Entrega</span>
      <dl class="detail-list">
        ${o.creado ? `<div class="detail-row"><div><dt>Creado</dt><dd>${fechaTxt(new Date(o.creado))}</dd></div></div>` : ''}
        <div class="detail-row"><div><dt>Fecha de entrega</dt><dd>${fechaEntrega(o)}</dd></div></div>
        <div class="detail-row"><div><dt>Dirección</dt><dd>${escapeHTML(o.direccion)}</dd></div>${editBtn('dirección')}</div>
        <div class="detail-row"><div><dt>Envío</dt><dd>${ZONAS[o.zona] ? ZONAS[o.zona].nombre + ' · ' : ''}${money(o.tarifa ?? ZONAS[o.zona]?.tarifa)}</dd></div></div>
        <div class="detail-row"><div><dt>Celular de quien recibe</dt><dd><a href="tel:+57${o.telefono}">${formatPhone(o.telefono)}</a></dd></div>${editBtn('celular')}</div>
        <div class="detail-row"><div><dt>Notas</dt><dd>${escapeHTML(o.notas) || 'Sin notas'}</dd></div>${editBtn('notas')}</div>
        ${o.estado === 'no_entregado' ? `<div class="detail-row"><div><dt>Motivo</dt><dd>${MOTIVOS[o.motivo] || '—'}${o.nota ? ' · ' + escapeHTML(o.nota) : ''}</dd></div></div>` : ''}
        ${o.repartidor_entrega ? `<div class="detail-row"><div><dt>Repartidor</dt><dd>${escapeHTML(o.repartidor_entrega)}</dd></div></div>` : ''}
      </dl>

      <div class="pdf-card">
        <span class="pdf-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg></span>
        <div class="pdf-info"><p class="pdf-name">Guía de envío</p><p class="pdf-sub">PDF · ${window.LE.formatGuia(o.codigo)}</p></div>
        <button type="button" class="btn btn-primary pdf-download-btn" data-action="download-guide"${o.estado === 'cancelado' ? ' disabled' : ''}>Descargar</button>
      </div>
      ${o.estado === 'cancelado' ? '' : versionHTML()}

      <button type="button" class="btn btn-danger btn-block sheet-action" data-action="delete-order" ${puedeEliminar ? '' : 'disabled'}>${REAL ? 'Cancelar pedido' : 'Eliminar pedido'}</button>
      ${puedeEliminar ? '' : `<p class="btn-hint">Solo se puede ${REAL ? 'cancelar' : 'eliminar'} antes de que lo recojan.</p>`}`;
  }

  function openOrder(id) {
    currentId = id;
    renderDetail(id);
    openSheet('sheet-order');
  }

  function deleteOrder(btn) {
    if (!('confirm' in btn.dataset)) {
      btn.dataset.confirm = '';
      btn.textContent = 'Toca de nuevo para confirmar';
      setTimeout(() => { delete btn.dataset.confirm; btn.textContent = REAL ? 'Cancelar pedido' : 'Eliminar pedido'; }, 3000);
      return;
    }
    if (REAL) {
      btn.disabled = true;
      store.cancelar(currentId).then(() => { closeSheet($('#sheet-order')); toast('Pedido cancelado'); })
        .catch((e) => { btn.disabled = false; toast(e.message, 'error'); });
      return;
    }
    store.remove(currentId);
    closeSheet($('#sheet-order'));
    toast('Pedido eliminado');
  }

  // ---------- Formulario ----------
  const RULES = {
    direccion: (v) => v.length >= 6 || 'Escribe la dirección completa (calle, número y detalles)',
    nombre: (v) => v.length >= 3 || 'Escribe el nombre de quien recibe',
    telefono: (v) => isPhoneCO(v) || 'Celular de 10 dígitos que empiece por 3',
  };

  function validateField(input) {
    const rule = RULES[input.name];
    const field = input.closest('.field');
    if (!rule || !field) return true;
    const result = rule(input.value.trim());
    const ok = result === true;
    field.dataset.state = ok ? '' : 'error';
    input.setAttribute('aria-invalid', String(!ok));
    const hint = $('.field-hint', field);
    if (hint) hint.textContent = ok ? '' : result;
    return ok;
  }

  function renderZones() {
    $('#zone-options').innerHTML = Object.entries(ZONAS).map(([k, z], i) => `
      <div class="zone-option">
        <input type="radio" name="zona" id="z-${k}" value="${k}"${i === 0 ? ' checked' : ''}>
        <label for="z-${k}"><b>${z.nombre}</b>${REAL ? '' : `<small>${money(z.tarifa)}</small>`}</label>
      </div>`).join('');
  }

  // Tarifa real: la calcula el servidor con la dirección (área del comercio y área del destino: la más alta)
  let cotizada = null, cotizando = 0;
  function cotizar(form) {
    if (!REAL) return;
    const dir = form.direccion.value.trim(), z = ZONAS[form.zona.value];
    cotizada = null; updateSummary(form);
    if (dir.length < 6 || !z) return;
    const n = ++cotizando;
    $('#sum-tarifa').textContent = 'Calculando…';
    store.cotizar(dir, z.nombre).then((c) => {
      if (n !== cotizando) return;
      cotizada = c.tarifa; marcarCampo(form.direccion, ''); updateSummary(form);
    }).catch((e) => {
      if (n !== cotizando) return;
      marcarCampo(form.direccion, (e.campos && e.campos.direccion) || e.message); updateSummary(form);
    });
  }
  function marcarCampo(input, msg) {
    const field = input.closest('.field'); if (!field) return;
    field.dataset.state = msg ? 'error' : '';
    input.setAttribute('aria-invalid', String(Boolean(msg)));
    const hint = $('.field-hint', field); if (hint) hint.textContent = msg || '';
  }

  function updateSummary(form) {
    const z = ZONAS[form.zona.value] || Object.values(ZONAS)[0] || { nombre: '—', tarifa: 0 };
    $('#sum-zona').textContent = z.nombre;
    $('#sum-tarifa').textContent = REAL ? (cotizada === null ? '—' : money(cotizada)) : money(z.tarifa);
    $('#sum-cobro').textContent = money(parseMoney(form.cobro.value));
  }

  function resetForm(form) {
    form.reset();
    $$('.field', form).forEach((f) => { f.dataset.state = ''; });
    $$('.field-hint', form).forEach((h) => { h.textContent = ''; });
    updateSummary(form);
  }

  function handleCreate(form) {
    const invalid = $$('.field-input', form).filter((i) => !validateField(i));
    if (invalid.length) {
      invalid[0].focus();
      form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
      return;
    }
    const btn = $('#order-submit');
    const label = $('.btn-text', btn);
    btn.setAttribute('aria-busy', 'true');
    label.textContent = 'Creando…';

    const d = Object.fromEntries(new FormData(form));
    if (REAL) {
      const listo = () => { btn.removeAttribute('aria-busy'); label.textContent = 'Crear pedido'; };
      store.crear({
        destinatario_nombre: d.nombre.trim(), destinatario_telefono: d.telefono.replace(/\D/g, ''), direccion: d.direccion.trim(),
        municipio: ZONAS[d.zona]?.nombre || '', notas: d.notas.trim(), cobro: parseMoney(d.cobro),
      }).then((o) => {
        listo(); closeSheet($('#sheet-new')); resetForm(form); cotizada = null; updateSummary(form);
        setVista('hoy');
        if (filtro !== 'todos' && filtro !== 'por_recoger') setFilter('todos');
        render({ newId: o.id });
        toast(`Pedido ${o.codigo} creado · envío ${money(o.tarifa)}`);
      }).catch((e) => {
        listo();
        const mapa = { nombre: 'nombre', telefono: 'telefono', direccion: 'direccion' };
        Object.entries(e.campos || {}).forEach(([k, v]) => { const i = form.elements[mapa[k] || k]; if (i && i.closest) marcarCampo(i, v); });
        toast(e.message, 'error');
      });
      return;
    }
    setTimeout(() => { // simula la latencia de la API
      const o = store.add({
        nombre: d.nombre.trim(), direccion: d.direccion.trim(), zona: d.zona,
        telefono: d.telefono.replace(/\D/g, ''), cobro: parseMoney(d.cobro), notas: d.notas.trim(),
      });
      btn.removeAttribute('aria-busy');
      label.textContent = 'Crear pedido';
      closeSheet($('#sheet-new'));
      resetForm(form);
      if (filtro !== 'todos' && filtro !== 'por_recoger') setFilter('todos');
      render({ newId: o.id });
      $('.app-scroll').scrollTo({ top: $('.orders').offsetTop - 120, behavior: 'smooth' });
      toast(`Pedido ${o.codigo} creado para ${o.nombre.split(' ')[0]}`);
    }, 450);
  }

  function setFilter(f) {
    filtro = f;
    $$('[data-action="filter"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === f)));
  }

  function setVista(v) {
    vista = v;
    $$('[data-action="vista"]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vista === v)));
  }

  // ---------- Historial (Mi cuenta): todos los pedidos, por día, con búsqueda ----------
  //  dia: '' = todas las fechas. El día cambia a las 2:00 a. m. de Bogotá (UTC−5), igual que en la base.
  const hoyJornada = () => new Date(Date.now() - 7 * 3600e3).toISOString().slice(0, 10);
  const correrDia = (dia, n) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  const diaTxt = (dia) => fechaTxt(new Date(`${dia}T12:00:00-05:00`));
  const hist = { dia: '', ver: '', buscar: '', lista: [], hayMas: false, turno: 0 };
  function pintarHistorial() {
    let dia = '';
    $('#hist-lista').innerHTML = hist.lista.map((o) => {
      const d = o.jornada ? diaTxt(o.jornada) : fechaTxt(new Date(o.creado));
      const titulo = d === dia ? '' : `<li class="hist-dia">${d}</li>`;
      dia = d;
      return titulo + orderItemHTML(o);
    }).join('');
    $('#hist-mas').hidden = !hist.hayMas;
  }
  async function cargarHistorial(mas = false) {
    const turno = ++hist.turno;   // si se escribe otra búsqueda, la respuesta vieja se ignora
    const aviso = $('#hist-aviso'), btn = $('#hist-mas');
    if (!REAL) { aviso.textContent = 'El historial se ve en app.loentrego.com'; aviso.hidden = false; return; }
    if (mas) btn.disabled = true;
    else { hist.lista = []; hist.hayMas = false; pintarHistorial(); aviso.textContent = 'Cargando…'; aviso.hidden = false; }
    try {
      const r = await store.historial({ dia: hist.dia, ver: hist.ver, buscar: hist.buscar, despuesDe: mas ? hist.lista.at(-1)?.id : '' });
      if (turno !== hist.turno) return;
      hist.lista = mas ? [...hist.lista, ...r.pedidos] : r.pedidos;
      hist.hayMas = r.hayMas;
      pintarHistorial();
      aviso.textContent = hist.buscar || hist.ver ? 'No hay pedidos con esa búsqueda.' : hist.dia ? `No creaste pedidos el ${diaTxt(hist.dia)}.` : 'Aún no tienes pedidos.';
      aviso.hidden = hist.lista.length > 0;
    } catch (e) {
      if (turno !== hist.turno) return;
      if (mas) toast(e.message, 'error'); else aviso.textContent = e.message;
    } finally { btn.disabled = false; }
  }
  // Barra de fecha: ‹ día › ; al tocar el día se abre el calendario del mes, con los pedidos de cada día
  const MES_TXT = (mes) => new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('es-CO', { month: 'long', timeZone: 'UTC' });
  const corto = (dia) => new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '').replace(' de ', ' ');
  const correrMes = (mes, n) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7); };
  let calMes = '';
  const diasMes = {};   // mes → { dia: n }; se vuelve a pedir cada vez que se abre el mes

  function setDia(dia) {
    const hoy = hoyJornada();
    hist.dia = dia > hoy ? hoy : dia;
    const d = hist.dia;
    $('#hist-dia-txt').innerHTML = !d ? '<b>Todas las fechas</b>'
      : d === hoy ? `<b>Hoy</b> <small>${corto(d)}</small>` : d === correrDia(hoy, -1) ? `<b>Ayer</b> <small>${corto(d)}</small>` : `<b>${corto(d)}</b> <small>${d.slice(0, 4)}</small>`;
    $('#hist-sig').disabled = !d || d >= hoy;
    $('#hist-todas').hidden = !d;
  }
  function pintarCal() {
    const hoy = hoyJornada(), [a, m] = calMes.split('-').map(Number), n = diasMes[calMes] || {};
    const hueco = (new Date(Date.UTC(a, m - 1, 1)).getUTCDay() + 6) % 7, total = new Date(Date.UTC(a, m, 0)).getUTCDate();   // la semana empieza en lunes
    const celdas = Array.from({ length: total }, (_, i) => {
      const dia = `${calMes}-${String(i + 1).padStart(2, '0')}`, k = n[dia] || 0;
      return `<button type="button" class="cal-dia" data-action="cal-dia" data-dia="${dia}" aria-pressed="${dia === hist.dia}"${dia === hoy ? ' aria-current="date"' : ''}${dia > hoy ? ' disabled' : ''}${k ? ' data-con' : ''}${i ? '' : ` style="grid-column:${hueco + 1}"`} aria-label="${corto(dia)}${k ? `, ${plural(k, 'pedido', 'pedidos')}` : ''}">
        <span>${i + 1}</span><small>${k > 999 ? '999+' : k || ''}</small></button>`;
    }).join('');
    const suma = Object.values(n).reduce((x, y) => x + y, 0);
    $('#hist-cal').innerHTML = `
      <div class="cal-cab">
        <button type="button" class="cal-flecha" data-action="cal-mes" data-n="-1" aria-label="Mes anterior"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>
        <p aria-live="polite"><b>${MES_TXT(calMes)}</b> ${a}<small>${diasMes[calMes] ? (suma ? plural(suma, 'pedido', 'pedidos') : 'Sin pedidos') : '&nbsp;'}</small></p>
        <button type="button" class="cal-flecha" data-action="cal-mes" data-n="1" aria-label="Mes siguiente"${calMes >= hoy.slice(0, 7) ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
      </div>
      <div class="cal-semana" aria-hidden="true">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => `<span>${x}</span>`).join('')}</div>
      <div class="cal-dias">${celdas}</div>`;
  }
  async function verMes(mes) {
    calMes = mes; pintarCal();
    if (!REAL) return;
    try { diasMes[mes] = await store.diasConPedidos(mes); if (calMes === mes && !$('#hist-cal').hidden) pintarCal(); }
    catch { /* sin los números el calendario sirve igual */ }
  }
  function abrirCal(si) {
    $('#hist-cal').hidden = !si;
    $('#hist-dia').setAttribute('aria-expanded', String(si));
    if (si) verMes((hist.dia || hoyJornada()).slice(0, 7));
  }
  const irADia = (dia) => { setDia(dia); cargarHistorial(); };
  on('abrir-historial', () => { closeSheet($('#sheet-account')); openSheet('sheet-historial'); abrirCal(false); irADia(hist.dia); });
  on('hist-cal', () => abrirCal($('#hist-cal').hidden));
  on('cal-mes', (el) => {
    const n = el.dataset.n;
    verMes(correrMes(calMes, Number(n)));
    const b = $(`#hist-cal [data-action="cal-mes"][data-n="${n}"]`);   // el foco sigue en la flecha aunque se repinte
    (b.disabled ? $('#hist-cal [data-n="-1"]') : b).focus({ preventScroll: true });
  });
  on('cal-dia', (el) => { abrirCal(false); irADia(el.dataset.dia); $('#hist-dia').focus({ preventScroll: true }); });
  // Desde "todas las fechas", la flecha de atrás empieza en ayer
  on('hist-mover', (el) => { abrirCal(false); irADia(correrDia(hist.dia || hoyJornada(), Number(el.dataset.n))); });
  on('hist-todas', () => { abrirCal(false); irADia(''); $('#hist-dia').focus({ preventScroll: true }); });
  on('hist-ver', (el) => {
    hist.ver = el.dataset.ver;
    $$('[data-action="hist-ver"]').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    cargarHistorial();
  });
  on('hist-mas', () => cargarHistorial(true));
  on('vista', (el) => { setVista(el.dataset.vista); setFilter('todos'); render({ animate: true }); });
  on('guia-version', (el) => {
    version = el.dataset.version;
    try { localStorage.setItem(K_VERSION, version); } catch { /* modo privado */ }
    $$('[data-action="guia-version"]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.version === version)));
  });

  // ---------- Acciones ----------
  // ---------- Entregar al repartidor: escanear → revisar (recibo) → listo ----------
  //  El código del repartidor son 6 números que cambian cada 30 s. Al leerlo, el servidor da un pase de 20 minutos:
  //  el comercio revisa y organiza con calma y confirma aunque el código del celular ya haya cambiado.
  //  El número leído no se muestra: se pasa directo a quién es y qué entregarle.
  let pararCamara = null, pase = '', entrega = null;
  const hoyTxt = () => new Date().toLocaleString('es-CO', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Bogota' });
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  function cerrarCamara() { if (pararCamara) { pararCamara(); pararCamara = null; } }
  function pasoEntregar(cual) {
    $('#ent-escanear').hidden = cual !== 'escanear';
    $('#ent-resultado').hidden = cual === 'escanear';
  }
  function errorEntregar(msg) { const e = $('#ent-error'); e.textContent = msg || ''; e.hidden = !msg; }
  function manual(mostrar = true) {
    $('#ent-form').hidden = !mostrar; $('#ent-manual-btn').hidden = mostrar;
    if (mostrar) setTimeout(() => $('#ent-codigo').focus(), 60);
  }
  function abrirEntregar() {
    pase = ''; entrega = null;
    openSheet('sheet-entregar');
    escanearDeNuevo();
  }
  function escanearDeNuevo() {
    cerrarCamara(); pase = ''; entrega = null;
    pasoEntregar('escanear'); errorEntregar('');
    $('#ent-codigo').value = '';
    const hay = window.LEEscaner?.disponible();
    $('#ent-escaner').hidden = !hay;
    manual(!hay);
    if (hay) camara();
  }
  async function camara() {
    const caja = $('#ent-escaner');
    try {
      pararCamara = await LEEscaner.escanear($('video', caja), (t) => { pararCamara = null; buscarRepartidor({ codigo: t }); });
    } catch (e) { caja.hidden = true; errorEntregar(e.message); manual(true); }
  }
  async function buscarRepartidor(q) {
    errorEntregar('');
    const box = $('#ent-resultado');
    try {
      const r = await store.verRepartidor(q);
      cerrarCamara();
      pase = r.pase; entrega = r;
      pintarRecibo();
      pasoEntregar('resultado');
      navigator.vibrate?.(30);
    } catch (e) {
      // el código no sirvió: se queda escaneando (o en la casilla) con el aviso
      errorEntregar(e.message);
      if (!$('#ent-escaner').hidden && !pararCamara) camara();
      box.innerHTML = '';
    }
  }
  function pintarRecibo() {
    const r = entrega, ped = r.pedidos, n = ped.length;
    const porCobrar = ped.reduce((s, p) => s + (p.cobro || 0), 0);
    const nombre = escapeHTML(r.repartidor.nombre), corto = escapeHTML(r.repartidor.nombre.split(' ')[0]);
    $('#ent-resultado').innerHTML = `
      <div class="ent-rep">
        <span class="ent-avatar" aria-hidden="true">${initials(r.repartidor.nombre)}</span>
        <div><h2 class="sheet-title" id="entregar-title-2">${nombre}</h2>
          <p class="ent-verif"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>Código verificado</p></div>
      </div>
      ${n ? `
      <div class="recibo">
        <div class="recibo-cab">
          <span class="isotipo recibo-iso" aria-hidden="true"></span>
          <div><b>Entrega al repartidor</b><small>${escapeHTML(hoyTxt())}</small></div>
          <span class="recibo-n"><b>${n}</b><small>${n === 1 ? 'pedido' : 'pedidos'}</small></span>
        </div>
        <ol class="recibo-lista">${ped.map((p, i) => `
          <li><span class="recibo-i">${String(i + 1).padStart(2, '0')}</span>
            <span class="recibo-dato"><b class="recibo-guia">${formatGuia(p.codigo)}</b><small>${escapeHTML(p.destinatario_nombre)}${p.localidad ? ' · ' + escapeHTML(p.localidad) : ''}</small></span>
            <span class="recibo-cobro${p.cobro > 0 ? '' : ' pagado'}">${p.cobro > 0 ? money(p.cobro) : 'Pagado'}</span></li>`).join('')}
        </ol>
        <div class="recibo-total"><span>Total</span><span><b>${plural(n, 'pedido', 'pedidos')}</b>${porCobrar ? `<small>Cobra al cliente ${money(porCobrar)}</small>` : ''}</span></div>
      </div>
      <p class="ent-pase">Revisa los paquetes con calma: tienes ${r.pase_min || 20} minutos para confirmar, aunque el código del celular cambie.</p>
      <button type="button" class="btn btn-primary btn-block sheet-action" data-action="confirmar-entregar">Entregar ${plural(n, 'pedido', 'pedidos')} a ${corto}</button>`
      : `<p class="ent-vacio">${corto} no tiene pedidos tuyos por recoger ahora.</p>`}
      <button type="button" class="btn btn-ghost btn-block ent-otra" data-action="ent-reescanear">Volver a escanear</button>`;
  }
  async function confirmarEntregar(btn) {
    btn.disabled = true;
    try {
      const r = await store.entregarARepartidor(pase, entrega.pedidos.map((p) => p.id));
      const corto = escapeHTML(r.repartidor.nombre.split(' ')[0]);
      $('#ent-resultado').innerHTML = `
        <div class="ent-listo">
          <span class="ent-listo-check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg></span>
          <h2 class="sheet-title">¡Listo!</h2>
          <p class="sheet-sub">${plural(r.entregados, 'pedido entregado', 'pedidos entregados')} a ${corto}. Ya van camino a la bodega.</p>
        </div>
        <button type="button" class="btn btn-primary btn-block" data-action="ent-reescanear">Escanear otro repartidor</button>
        <button type="button" class="btn btn-ghost btn-block ent-otra" data-action="close-sheet">Cerrar</button>`;
      pase = ''; entrega = null;
      navigator.vibrate?.([30, 40, 30]);
    } catch (e) {
      btn.disabled = false; toast(e.message, 'error');
      if (e.estado === 410) escanearDeNuevo();
    }
  }
  on('abrir-entregar', abrirEntregar);
  on('ent-manual', () => manual(true));
  on('ent-reescanear', escanearDeNuevo);
  on('confirmar-entregar', (el) => confirmarEntregar(el));
  document.addEventListener('le:sheet-close', (e) => { if (e.detail?.id === 'sheet-entregar') cerrarCamara(); });
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'ent-codigo') return;
    const d = e.target.value.replace(/\D/g, '').slice(0, 6);
    e.target.value = d.length > 3 ? d.slice(0, 3) + ' ' + d.slice(3) : d;
    if (d.length === 6) buscarRepartidor({ codigo: d });   // con los 6 números busca solo
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'ent-form') return;
    e.preventDefault();
    const d = $('#ent-codigo').value.replace(/\D/g, '');
    if (d.length === 6) buscarRepartidor({ codigo: d }); else errorEntregar('Escribe los 6 números que se ven debajo del código de barras');
  });

  // ---------- Preparar: separar los pedidos de cada repartidor mientras llega ----------
  //  Los pedidos por recoger ya asignados se agrupan por repartidor: "Pedro viene por 12 pedidos: sepáralos".
  //  El comercio marca cada uno al separarlo (se guarda en este celular). Si el admin pasa pedidos a otro
  //  repartidor, sale un cartel con el cambio: "estos ahora se los entregas a Rosa".
  const K_SEP = 'le-separados-v1', K_ASIG = 'le-asignacion-recoge-v1', K_CAMB = 'le-cambios-recoge-v1';
  const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado */ } };
  let separarDe = null;

  function revisarCambios(porRecoger) {
    const antes = leer(K_ASIG, null), ahora = {}, cambios = leer(K_CAMB, []), sep = leer(K_SEP, {});
    porRecoger.forEach((o) => { ahora[o.id] = o.repartidor_recoge_id ? [o.repartidor_recoge_id, o.repartidor_recoge] : null; });
    if (antes) {
      porRecoger.forEach((o) => {
        const a = antes[o.id], b = ahora[o.id];
        if (a && (!b || a[0] !== b[0])) {
          cambios.push({ id: o.id, codigo: o.codigo, de: a[1], a: b ? b[1] : null, aId: b ? b[0] : null });
          delete sep[o.id];   // lo separado para otro repartidor ya no cuenta
        }
      });
    }
    guardar(K_ASIG, ahora); guardar(K_SEP, sep);
    // solo los cambios de pedidos que siguen por recoger
    const vivos = cambios.filter((c) => ahora[c.id] !== undefined);
    guardar(K_CAMB, vivos);
    return vivos;
  }

  function renderPreparar(all) {
    const box = $('#preparar'); if (!box || !store.real) return;
    const porRecoger = all.filter((o) => o.estado === 'por_recoger');
    const cambios = revisarCambios(porRecoger);
    const sep = leer(K_SEP, {});
    const grupos = new Map();
    porRecoger.filter((o) => o.repartidor_recoge_id).forEach((o) => {
      const g = grupos.get(o.repartidor_recoge_id) || { id: o.repartidor_recoge_id, nombre: o.repartidor_recoge, pedidos: [] };
      g.pedidos.push(o); grupos.set(g.id, g);
    });
    const sinAsignar = porRecoger.filter((o) => !o.repartidor_recoge_id).length;
    // cambios agrupados: de → a
    const porPar = new Map();
    cambios.forEach((c) => { const k = `${c.de}→${c.a || ''}`; const v = porPar.get(k) || { ...c, n: 0 }; v.n++; porPar.set(k, v); });
    const carteles = [...porPar.values()].map((c) => `
      <div class="cambio" role="alert">
        <span class="cambio-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg></span>
        <span class="cambio-txt"><b>Cambio: ${plural(c.n, 'pedido', 'pedidos')}</b>
          <span>${c.a ? `Eran de ${escapeHTML(c.de)}. Ahora entrégaselos a <b>${escapeHTML(c.a)}</b>.` : `Eran de ${escapeHTML(c.de)} y quedaron sin repartidor: no se los entregues a nadie por ahora.`}</span></span>
        <span class="cambio-acc">${c.aId ? `<button type="button" class="cambio-btn" data-action="ver-separar" data-rep="${c.aId}">Ver</button>` : ''}<button type="button" class="cambio-ok" data-action="cambio-ok">Entendido</button></span>
      </div>`).join('');
    const tarjetas = [...grupos.values()].sort((x, y) => y.pedidos.length - x.pedidos.length).map((g) => {
      const n = g.pedidos.length, listos = g.pedidos.filter((o) => sep[o.id]).length, todo = listos === n;
      return `
      <button type="button" class="prep${todo ? ' listo' : ''}" data-action="ver-separar" data-rep="${g.id}">
        <span class="prep-avatar" aria-hidden="true">${initials(g.nombre || '?')}</span>
        <span class="prep-txt">
          <span class="prep-kicker">${todo ? 'Todo separado' : 'Separa mientras llega'}</span>
          <b>${escapeHTML(g.nombre || 'Repartidor')} viene por ${plural(n, 'pedido', 'pedidos')}</b>
          <span class="prep-barra" aria-hidden="true"><i style="--p:${n ? listos / n : 0}"></i></span>
          <small>${listos} de ${n} separado${n === 1 ? '' : 's'}</small>
        </span>
        <span class="prep-ir" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></span>
      </button>`;
    }).join('');
    const html = carteles + tarjetas + (sinAsignar ? `<p class="prep-nota">${plural(sinAsignar, 'pedido aún no tiene', 'pedidos aún no tienen')} repartidor. Te avisamos aquí cuando se lo asignen.</p>` : '');
    box.hidden = !html;
    box.innerHTML = html ? `<div class="section-head"><h2 class="section-title">Para entregar</h2></div>${html}` : '';
    if (separarDe && $('#sheet-separar').dataset.state === 'open') pintarSeparar();
  }

  function pintarSeparar() {
    const ped = store.all().filter((o) => o.estado === 'por_recoger' && o.repartidor_recoge_id === separarDe).sort((a, b) => a.codigo.localeCompare(b.codigo));
    const sep = leer(K_SEP, {});
    const nombre = ped[0]?.repartidor_recoge || 'el repartidor';
    const listos = ped.filter((o) => sep[o.id]).length;
    $('#separar-cuerpo').innerHTML = ped.length ? `
      <h2 class="sheet-title" id="separar-title">Separar para ${escapeHTML(nombre.split(' ')[0])}</h2>
      <p class="sheet-sub">Busca cada paquete por su guía y tócalo cuando lo tengas aparte. Cuando ${escapeHTML(nombre.split(' ')[0])} llegue, escanea su código y entrégale todo con un toque.</p>
      <div class="sep-progreso"><span class="prep-barra" aria-hidden="true"><i style="--p:${listos / ped.length}"></i></span><b>${listos}/${ped.length}</b></div>
      <ul class="sep-lista" role="list">${ped.map((o) => `
        <li><button type="button" class="sep-item" data-action="separar-uno" data-id="${o.id}" aria-pressed="${!!sep[o.id]}">
          <span class="sep-check" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg></span>
          <span class="sep-dato"><b class="sep-guia">${formatGuia(o.codigo)}</b><small>${escapeHTML(o.nombre)}${o.localidad ? ' · ' + escapeHTML(o.localidad) : ''}</small></span>
          <span class="sep-cobro">${o.cobro > 0 ? money(o.cobro) : 'Pagado'}</span>
        </button></li>`).join('')}</ul>
      <button type="button" class="btn btn-primary btn-block sheet-action" data-action="abrir-entregar">Ya llegó: escanear y entregar</button>`
      : `<h2 class="sheet-title" id="separar-title">Nada por separar</h2><p class="sheet-sub">Este repartidor ya no tiene pedidos tuyos por recoger.</p>`;
  }
  on('ver-separar', (el) => { separarDe = el.dataset.rep; pintarSeparar(); openSheet('sheet-separar'); });
  on('separar-uno', (el) => {
    const sep = leer(K_SEP, {});
    if (sep[el.dataset.id]) delete sep[el.dataset.id]; else sep[el.dataset.id] = 1;
    guardar(K_SEP, sep); navigator.vibrate?.(15);
    pintarSeparar(); renderPreparar(store.all());
  });
  on('cambio-ok', () => { guardar(K_CAMB, []); renderPreparar(store.all()); });
  document.addEventListener('le:sheet-open', (e) => { if (e.detail?.id === 'sheet-entregar') closeSheet($('#sheet-separar')); });

  on('open-order', (el) => openOrder(el.dataset.id));
  // Descargas de guías: el botón se bloquea mientras se arma el PDF
  async function bajar(btn, pedir, listo) {
    if (!REAL) { toast('Las guías se descargan en app.loentrego.com'); return; }
    btn.disabled = true; btn.setAttribute('aria-busy', 'true');
    try { await pedir(); toast(listo); }
    catch (e) { toast(e.message, 'error'); }
    finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
  }
  on('download-guide', (el) => bajar(el, () => store.descargarGuia(currentId, version), 'Guía descargada'));
  on('download-day', (el) => bajar(el, () => store.descargarGuiasDelDia(version), 'Guías de hoy descargadas'));
  on('delete-order', (el) => deleteOrder(el));
  on('filter', (el) => { setFilter(el.dataset.filter); render({ animate: true }); });

  document.addEventListener('le:orders', () => render());

  // ---------- Inicio ----------
  document.addEventListener('DOMContentLoaded', async () => {
    await ZONAS_LISTAS;
    renderZones();
    $('#guias-version').innerHTML = versionHTML();
    render();
    let espera;
    $('#hist-buscar').addEventListener('input', (e) => { clearTimeout(espera); espera = setTimeout(() => { hist.buscar = e.target.value.trim(); cargarHistorial(); }, 350); });

    const form = $('#order-form');
    updateSummary(form);
    form.addEventListener('change', (e) => { if (e.target.name === 'zona') cotizar(form); });
    form.direccion.addEventListener('blur', () => cotizar(form));
    form.addEventListener('submit', (e) => { e.preventDefault(); handleCreate(form); });
    form.addEventListener('change', () => updateSummary(form));
    form.addEventListener('focusout', (e) => {
      if (e.target.matches('.field-input') && e.target.value) validateField(e.target);
    });
    form.addEventListener('input', (e) => {
      const input = e.target;
      if (input.dataset.format === 'money') {
        const n = parseMoney(input.value);
        input.value = n ? money(n) : '';
      }
      if (input.dataset.format === 'phone') input.value = formatPhone(input.value);
      if (input.closest('.field')?.dataset.state === 'error') validateField(input);
      updateSummary(form);
    });

    // El botón flotante se compacta al bajar por la lista
    const scroller = $('.app-scroll');
    const fab = $('.fab');
    let last = 0;
    scroller.addEventListener('scroll', () => {
      const y = scroller.scrollTop;
      if (y > last + 4 && y > 80) fab.dataset.compact = '';
      else if (y < last - 4) delete fab.dataset.compact;
      last = y;
    }, { passive: true });

    // Al abrir "Nuevo pedido", enfocar el primer campo útil
    document.addEventListener('le:sheet-open', (e) => {
      if (e.detail.id === 'sheet-new') setTimeout(() => $('#f-direccion').focus({ preventScroll: true }), 350);
    });
  });
})();
