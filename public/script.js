// ===== S2K API AUTH + ROLES + BITACORAS =====
let currentUser = null;
let apiToken = sessionStorage.getItem('s2k_api_token') || '';
let serverLogs = [];
let serverUsers = [];
let serverRoles = [];

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  if (apiToken) headers.Authorization = 'Bearer ' + apiToken;
  const res = await fetch(path, { ...options, headers });
  let data = null;
  try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new Error(data?.error || 'Error de servidor');
  return data;
}

async function handleLogin(event) {
  event.preventDefault();
  const user = document.getElementById('loginUser').value.trim();
  const pass = document.getElementById('loginPass').value;
  const error = document.getElementById('loginError');
  error.textContent = '';
  try {
    const data = await api('/api/auth/login', {
      method: 'POST', body: JSON.stringify({ username: user, password: pass })
    });
    apiToken = data.token;
    sessionStorage.setItem('s2k_api_token', apiToken);
    await bootAuthenticated();
  } catch (e) {
    error.textContent = e.message || 'Usuario o contraseña incorrectos.';
    document.getElementById('loginPass').select();
  }
  return false;
}

async function bootAuthenticated() {
  try {
    const me = await api('/api/auth/me');
    currentUser = me.user;
    document.getElementById('loginScreen').classList.add('hidden');
    updatePermissionUI();
    await Promise.all([loadBitacoras(), loadRoles(), loadUsuariosIfAllowed()]);
    updateCurrentUserBadge();
    initGlobalSearch();
  } catch (e) {
    apiToken = '';
    sessionStorage.removeItem('s2k_api_token');
    document.getElementById('loginScreen').classList.remove('hidden');
  }
}

function logout() {
  apiToken = '';
  currentUser = null;
  sessionStorage.removeItem('s2k_api_token');
  document.getElementById('loginScreen').classList.remove('hidden');
  document.getElementById('loginPass').value = '';
  document.getElementById('loginUser').focus();
}

async function initS2KAccess() {
  if (apiToken) return bootAuthenticated();
  setTimeout(() => document.getElementById('loginUser')?.focus(), 100);
}

function updateCurrentUserBadge() {
  const el = document.getElementById('currentUserBadge');
  if (el && currentUser) el.textContent = `${currentUser.display_name} · ${currentUser.role_name}`;
}

function updatePermissionUI() {
  const usersNav = document.getElementById('navUsuarios');
  if (usersNav) usersNav.style.display = currentUser?.can_manage_users ? '' : 'none';
  const hint = document.getElementById('logPermissionHint');
  if (hint) hint.textContent = currentUser?.can_view_all_logs ? 'Puedes ver las bitácoras de todos.' : 'Solo puedes ver tus propias bitácoras.';
}

async function loadRoles() {
  if (!currentUser) return;
  try {
    serverRoles = await api('/api/roles');
    const select = document.getElementById('newRole');
    if (select) select.innerHTML = serverRoles.map(r => `<option value="${r.id}">${escapeHtml(r.name)} · nivel ${r.level}</option>`).join('');
  } catch (e) { console.warn(e); }
}

async function loadBitacoras() {
  if (!currentUser) return;
  try {
    serverLogs = await api('/api/logs');
    renderServerLogs();
    const badge = document.getElementById('badgeLogs');
    if (badge) badge.textContent = serverLogs.length;
    const last = document.getElementById('dashLast');
    const detail = document.getElementById('dashLastDetail');
    if (last && serverLogs[0]) {
      last.textContent = new Date(serverLogs[0].created_at.replace(' ', 'T') + 'Z').toLocaleDateString();
      detail.textContent = serverLogs[0].title;
    }
  } catch (e) { showToast(e.message, 'error'); }
}

function renderServerLogs() {
  const box = document.getElementById('logsList');
  if (!box) return;
  if (!serverLogs.length) {
    box.innerHTML = '<div class="empty-state-small"><p>No hay bitácoras todavía.</p><span>Crea la primera desde el botón superior.</span></div>';
    return;
  }
  box.innerHTML = serverLogs.map(log => `
    <div class="server-log-item">
      <div class="server-log-head"><strong>${escapeHtml(log.title)}</strong><span>${formatDate(log.created_at)}</span></div>
      <div class="server-log-author">${escapeHtml(log.display_name || log.username)} · ${escapeHtml(log.role_name || '')}</div>
      <div class="server-log-content">${escapeHtml(log.content).replace(/\n/g,'<br>')}</div>
      ${(currentUser?.can_manage_logs && (currentUser.can_view_all_logs || Number(log.user_id) === Number(currentUser.id))) ? `<div class="server-log-actions"><button class="btn btn-secondary btn-sm" onclick="deleteBitacora(${log.id})">Eliminar</button></div>` : ''}
    </div>`).join('');
}

function formatDate(value) {
  if (!value) return '--';
  const d = new Date(value.replace(' ', 'T') + 'Z');
  return isNaN(d) ? value : d.toLocaleString();
}

async function createBitacora(event) {
  event.preventDefault();
  const title = document.getElementById('logTitle').value.trim();
  const content = document.getElementById('logContent').value.trim();
  try {
    await api('/api/logs', { method:'POST', body:JSON.stringify({ title, content }) });
    document.getElementById('logForm').reset();
    showToast('Bitácora guardada', 'success');
    await loadBitacoras();
  } catch (e) { showToast(e.message, 'error'); }
  return false;
}

function openLogComposer() {
  showPage('bitacoras');
  document.getElementById('logTitle')?.focus();
}

async function deleteBitacora(id) {
  if (!confirm('¿Eliminar esta bitácora?')) return;
  try { await api('/api/logs/' + id, { method:'DELETE' }); showToast('Bitácora eliminada','success'); await loadBitacoras(); }
  catch (e) { showToast(e.message, 'error'); }
}

async function loadUsuariosIfAllowed() {
  if (currentUser?.can_manage_users) await loadUsuarios();
}

async function loadUsuarios() {
  if (!currentUser?.can_manage_users) return;
  try {
    serverUsers = await api('/api/users');
    const box = document.getElementById('usersList');
    if (!box) return;
    box.innerHTML = serverUsers.map(u => `
      <div class="server-user-item">
        <div><strong>${escapeHtml(u.display_name)}</strong><span>@${escapeHtml(u.username)} · ${escapeHtml(u.discord || 'sin Discord')}</span></div>
        <div class="server-user-meta"><b>${escapeHtml(u.role_name)}</b><span>${u.active ? '● Activo' : '● Inactivo'}</span></div>
      </div>`).join('') || '<div class="empty-state-small"><p>No hay usuarios.</p></div>';
  } catch (e) { showToast(e.message, 'error'); }
}

async function createUsuario(event) {
  event.preventDefault();
  try {
    await api('/api/users', { method:'POST', body:JSON.stringify({
      username: document.getElementById('newUsername').value.trim(),
      display_name: document.getElementById('newDisplay').value.trim(),
      password: document.getElementById('newPassword').value,
      discord: document.getElementById('newDiscord').value.trim(),
      role_id: Number(document.getElementById('newRole').value)
    })});
    document.getElementById('userForm').reset();
    showToast('Usuario creado correctamente','success');
    await loadUsuarios();
  } catch (e) { showToast(e.message, 'error'); }
  return false;
}

function initGlobalSearch() {
  const input = document.getElementById('globalSearch');
  const results = document.getElementById('searchResults');
  if (!input || !results || input.dataset.bound) return;
  input.dataset.bound = '1';
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (!q) { results.classList.remove('show'); results.innerHTML=''; return; }
    timer = setTimeout(async () => {
      try {
        const data = await api('/api/search?q=' + encodeURIComponent(q));
        const matches = [
          ...data.users.map(u => ({type:'USR', title:u.display_name, sub:'@'+u.username+' · '+u.role_name, page:'usuarios'})),
          ...data.logs.map(l => ({type:'LOG', title:l.title, sub:(l.display_name || l.username)+' · '+formatDate(l.created_at), page:'bitacoras'}))
        ].slice(0,10);
        if (!matches.length) { results.innerHTML='<div class="search-empty">No se encontraron registros</div>'; results.classList.add('show'); return; }
        results.innerHTML = matches.map(m => `<div class="search-result" data-page="${m.page}"><div class="search-result-icon">${m.type}</div><div class="search-result-main"><strong>${escapeHtml(m.title)}</strong><span>${escapeHtml(m.sub)}</span></div></div>`).join('');
        results.classList.add('show');
        results.querySelectorAll('.search-result').forEach(el => el.addEventListener('click', () => { showPage(el.dataset.page); results.classList.remove('show'); input.value=''; }));
      } catch (e) { results.innerHTML='<div class="search-empty">Sesión expirada</div>'; results.classList.add('show'); }
    }, 250);
  });
  document.addEventListener('click', e => { if (!e.target.closest('.global-search-wrap')) results.classList.remove('show'); });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
}

initS2KAccess();

let webhooks = {
  ausencias: localStorage.getItem('s2k_wh_ausencias') || '',
  ids: localStorage.getItem('s2k_wh_ids') || ''
};
let ausencias = JSON.parse(localStorage.getItem('s2k_ausencias') || '[]');
let ids = JSON.parse(localStorage.getItem('s2k_ids') || '[]');

const ausenciaConfig = {
  ausente: { color: 0xf39c12, emoji: '📝', label: 'Ausente' },
  vacaciones: { color: 0x3498db, emoji: '🏖️', label: 'Vacaciones' },
  baja: { color: 0xe74c3c, emoji: '❌', label: 'Baja definitiva' },
  activo: { color: 0x2ecc71, emoji: '✅', label: 'Regreso / Activo' }
};

document.getElementById('aInicio').value = new Date().toISOString().split('T')[0];
updateWebhookStatus();
renderAusencias();
renderIds();
updateDashboard();
updateBadges();
initGlobalSearch();

document.getElementById('whAusencias').value = webhooks.ausencias;
document.getElementById('whIds').value = webhooks.ids;

function showPage(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById('page-' + page).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  
  const activeNav = document.querySelector('.nav-item[data-page="' + page + '"]');
  if (activeNav) activeNav.classList.add('active');
  
  const titles = {
    dashboard: 'Dashboard',
    ausencias: 'Bitácora de ausencias',
    ids: 'Registro de IDs',
    bitacoras: 'Bitácoras',
    usuarios: 'Usuarios y permisos',
    config: 'Configuración'
  };
  document.getElementById('pageTitle').textContent = titles[page] || 'Dashboard';
}

function updateAusenciaPreview() {
  const tipo = document.getElementById('aTipo').value;
  const nombre = document.getElementById('aNombre').value || '--';
  const inicio = document.getElementById('aInicio').value || '--';
  const fin = document.getElementById('aFin').value;
  const motivo = document.getElementById('aMotivo').value;
  const cfg = ausenciaConfig[tipo];
  
  document.getElementById('pATitle').textContent = cfg.emoji + ' ' + cfg.label + ' registrada';
  document.getElementById('pANombre').textContent = nombre;
  document.getElementById('pATipo').textContent = cfg.label;
  document.getElementById('pAInicio').textContent = inicio;
  
  const finRow = document.getElementById('pAFinRow');
  if (fin) { finRow.style.display = 'flex'; document.getElementById('pAFin').textContent = fin; }
  else { finRow.style.display = 'none'; }
  
  const motivoRow = document.getElementById('pAMotivoRow');
  if (motivo) { motivoRow.style.display = 'flex'; document.getElementById('pAMotivo').textContent = motivo; }
  else { motivoRow.style.display = 'none'; }
  
  document.getElementById('previewAusencia').style.borderLeftColor = '#' + cfg.color.toString(16).padStart(6, '0');
}

function updateIdPreview() {
  const id = document.getElementById('iId').value || '--';
  const nombre = document.getElementById('iNombre').value || '--';
  const rango = document.getElementById('iRango').value;
  const discord = document.getElementById('iDiscord').value;
  const notas = document.getElementById('iNotas').value;
  
  document.getElementById('pIId').textContent = id;
  document.getElementById('pINombre').textContent = nombre;
  document.getElementById('pIRango').textContent = rango;
  
  const dRow = document.getElementById('pIDiscordRow');
  if (discord) { dRow.style.display = 'flex'; document.getElementById('pIDiscord').textContent = discord; }
  else { dRow.style.display = 'none'; }
  
  const nRow = document.getElementById('pINotasRow');
  if (notas) { nRow.style.display = 'flex'; document.getElementById('pINotas').textContent = notas; }
  else { nRow.style.display = 'none'; }
}

['aTipo','aNombre','aInicio','aFin','aMotivo'].forEach(id => {
  const el = document.getElementById(id);
  if(el) el.addEventListener('input', updateAusenciaPreview);
});
['iId','iNombre','iRango','iDiscord','iNotas'].forEach(id => {
  const el = document.getElementById(id);
  if(el) el.addEventListener('input', updateIdPreview);
});

async function sendAusencia() {
  const webhook = webhooks.ausencias;
  const tipo = document.getElementById('aTipo').value;
  const nombre = document.getElementById('aNombre').value.trim();
  const inicio = document.getElementById('aInicio').value;
  const fin = document.getElementById('aFin').value;
  const motivo = document.getElementById('aMotivo').value.trim();
  
  if (!webhook) { showToast('Configura el webhook de ausencias primero', 'error'); showPage('config'); return; }
  if (!nombre) { showToast('Escribe el nombre del miembro', 'error'); document.getElementById('aNombre').focus(); return; }
  if (!inicio) { showToast('Selecciona la fecha de inicio', 'error'); return; }
  
  const btn = document.getElementById('btnAusencia');
  btn.disabled = true;
  btn.innerHTML = 'Enviando...';
  
  const cfg = ausenciaConfig[tipo];
  const fields = [
    { name: 'Miembro', value: nombre, inline: true },
    { name: 'Estado', value: cfg.label, inline: true },
    { name: 'Desde', value: inicio, inline: true }
  ];
  if (fin) fields.push({ name: 'Hasta', value: fin, inline: true });
  if (motivo) fields.push({ name: 'Motivo', value: motivo, inline: false });
  
  const payload = {
    username: 'S2K Cartel - Ausencias',
    avatar_url: 'https://cdn.discordapp.com/embed/avatars/0.png',
    embeds: [{
      title: cfg.emoji + ' ' + cfg.label + ' registrada',
      color: cfg.color,
      fields: fields,
      footer: { text: 'Cartel S2K - Bitácora de ausencias' },
      timestamp: new Date().toISOString()
    }]
  };
  
  const item = { id: Date.now(), tipo, nombre, inicio, fin, motivo, status: 'sending', timestamp: new Date().toLocaleString() };
  ausencias.unshift(item);
  renderAusencias();
  
  try {
    const res = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (res.ok || res.status === 204) {
      ausencias[0].status = 'sent';
      showToast('Ausencia enviada a Discord', 'success');
      resetForm('ausenciaForm');
    } else {
      ausencias[0].status = 'failed';
      showToast('Error al enviar webhook', 'error');
    }
  } catch (err) {
    ausencias[0].status = 'failed';
    showToast('Error de conexión', 'error');
  }
  
  localStorage.setItem('s2k_ausencias', JSON.stringify(ausencias));
  renderAusencias();
  updateDashboard();
  updateBadges();
  btn.disabled = false;
  btn.innerHTML = 'Enviar a Discord';
}

async function sendId() {
  const webhook = webhooks.ids;
  const id = document.getElementById('iId').value;
  const nombre = document.getElementById('iNombre').value.trim();
  const rango = document.getElementById('iRango').value;
  const discord = document.getElementById('iDiscord').value.trim();
  const notas = document.getElementById('iNotas').value.trim();
  
  if (!webhook) { showToast('Configura el webhook de IDs primero', 'error'); showPage('config'); return; }
  if (!id) { showToast('Escribe el ID del jugador', 'error'); document.getElementById('iId').focus(); return; }
  if (!nombre) { showToast('Escribe el nombre del miembro', 'error'); document.getElementById('iNombre').focus(); return; }
  
  const btn = document.getElementById('btnId');
  btn.disabled = true;
  btn.innerHTML = 'Enviando...';
  
  const fields = [
    { name: 'ID', value: id, inline: true },
    { name: 'Nombre', value: nombre, inline: true },
    { name: 'Rango', value: rango, inline: true }
  ];
  if (discord) fields.push({ name: 'Discord', value: discord, inline: true });
  if (notas) fields.push({ name: 'Notas', value: notas, inline: false });
  
  const payload = {
    username: 'S2K Cartel - IDs',
    avatar_url: 'https://cdn.discordapp.com/embed/avatars/0.png',
    embeds: [{
      title: '🆔 Nuevo miembro registrado',
      color: 0x2ecc71,
      fields: fields,
      footer: { text: 'Cartel S2K - Registro de identificaciones' },
      timestamp: new Date().toISOString()
    }]
  };
  
  const item = { id: Date.now(), idNum: id, nombre, rango, discord, notas, status: 'sending', timestamp: new Date().toLocaleString() };
  ids.unshift(item);
  renderIds();
  
  try {
    const res = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (res.ok || res.status === 204) {
      ids[0].status = 'sent';
      showToast('ID registrado y enviado a Discord', 'success');
      resetForm('idForm');
    } else {
      ids[0].status = 'failed';
      showToast('Error al enviar webhook', 'error');
    }
  } catch (err) {
    ids[0].status = 'failed';
    showToast('Error de conexión', 'error');
  }
  
  localStorage.setItem('s2k_ids', JSON.stringify(ids));
  renderIds();
  updateDashboard();
  updateBadges();
  btn.disabled = false;
  btn.innerHTML = 'Registrar y enviar a Discord';
}

function renderAusencias() {
  const list = document.getElementById('ausenciasList');
  if (!list) return;
  if (ausencias.length === 0) {
    list.innerHTML = emptyState('No hay ausencias registradas', 'Las ausencias enviadas aparecerán aquí');
    return;
  }
  const sc = { sent: 'var(--success)', failed: 'var(--danger)', sending: 'var(--warning)' };
  const sl = { sent: 'Enviado', failed: 'Fallido', sending: 'Enviando...' };
  
  list.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Miembro</th><th>Estado</th><th>Periodo</th><th>Motivo</th><th>Enviado</th><th style="width:50px"></th></tr></thead><tbody>' +
    ausencias.map(a => {
      const periodo = a.fin ? a.inicio + ' &rarr; ' + a.fin : 'Desde ' + a.inicio;
      const cfg = ausenciaConfig[a.tipo];
      return '<tr><td><strong style="color:#fff">' + a.nombre + '</strong></td><td><span class="tag tag-' + a.tipo + '">' + cfg.label + '</span></td><td>' + periodo + '</td><td>' + (a.motivo || '<span style="color:var(--text-muted)">Sin motivo</span>') + '</td><td><span style="color:' + sc[a.status] + ';font-weight:600">' + sl[a.status] + '</span></td><td><button class="btn btn-sm btn-danger" onclick="deleteItem(\'ausencias\',' + a.id + ')">&times;</button></td></tr>';
    }).join('') + '</tbody></table></div>';
}

function renderIds() {
  const list = document.getElementById('idsList');
  if (!list) return;
  if (ids.length === 0) {
    list.innerHTML = emptyState('No hay IDs registrados', 'Los miembros registrados aparecerán aquí');
    return;
  }
  const sc = { sent: 'var(--success)', failed: 'var(--danger)', sending: 'var(--warning)' };
  const sl = { sent: 'Enviado', failed: 'Fallido', sending: 'Enviando...' };
  
  list.innerHTML = '<div class="table-wrap"><table><thead><tr><th>ID</th><th>Nombre</th><th>Rango</th><th>Discord</th><th>Enviado</th><th style="width:50px"></th></tr></thead><tbody>' +
    ids.map(i => '<tr><td><strong style="color:var(--accent)">#' + i.idNum + '</strong></td><td>' + i.nombre + '</td><td>' + i.rango + '</td><td>' + (i.discord || '<span style="color:var(--text-muted)">-</span>') + '</td><td><span style="color:' + sc[i.status] + ';font-weight:600">' + sl[i.status] + '</span></td><td><button class="btn btn-sm btn-danger" onclick="deleteItem(\'ids\',' + i.id + ')">&times;</button></td></tr>').join('') + '</tbody></table></div>';
}

function emptyState(title, desc) {
  return '<div class="empty-state-small"><p>' + title + '</p><span>' + desc + '</span></div>';
}

function updateDashboard() {
  document.getElementById('dashAusencias').textContent = ausencias.length;
  document.getElementById('dashIds').textContent = ids.length;
  
  const esteMes = ausencias.filter(a => a.inicio && a.inicio.startsWith(new Date().toISOString().slice(0, 7))).length;
  document.getElementById('dashMes').textContent = esteMes;
  document.getElementById('dashMesChange').textContent = esteMes > 0 ? esteMes + ' este mes' : 'Sin registros este mes';
  
  const all = [...ausencias.map(a=>({...a,_type:'ausencia'})), ...ids.map(i=>({...i,_type:'id'}))].sort((a,b) => b.id - a.id);
  if (all.length > 0) {
    const last = all[0];
    document.getElementById('dashLast').textContent = last._type === 'ausencia' ? 'Ausencia' : 'ID registrado';
    document.getElementById('dashLastDetail').textContent = last.nombre || last.timestamp;
  }
  
  // Render de tablas chicas en el Dashboard
  const dashA = document.getElementById('dashAusenciasList');
  if (dashA) {
    if (ausencias.length === 0) {
      dashA.innerHTML = emptyState('No hay ausencias registradas', 'Las ausencias aparecerán aquí');
    } else {
      dashA.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Miembro</th><th>Estado</th></tr></thead><tbody>' +
        ausencias.slice(0, 3).map(a => '<tr><td>' + a.nombre + '</td><td><span class="tag tag-' + a.tipo + '">' + ausenciaConfig[a.tipo].label + '</span></td></tr>').join('') +
        '</tbody></table></div>';
    }
  }

  const dashI = document.getElementById('dashIdsList');
  if (dashI) {
    if (ids.length === 0) {
      dashI.innerHTML = emptyState('No hay IDs registrados', 'Los IDs aparecerán aquí');
    } else {
      dashI.innerHTML = '<div class="table-wrap"><table><thead><tr><th>ID</th><th>Nombre</th></tr></thead><tbody>' +
        ids.slice(0, 3).map(i => '<tr><td><strong style="color:var(--accent)">#' + i.idNum + '</strong></td><td>' + i.nombre + '</td></tr>').join('') +
        '</tbody></table></div>';
    }
  }
}

function updateBadges() {
  document.getElementById('badgeAusencias').textContent = ausencias.length;
  document.getElementById('badgeIds').textContent = ids.length;
}

function deleteItem(type, id) {
  if (!confirm('¿Eliminar este registro?')) return;
  if (type === 'ausencias') { ausencias = ausencias.filter(x => x.id !== id); localStorage.setItem('s2k_ausencias', JSON.stringify(ausencias)); renderAusencias(); }
  else { ids = ids.filter(x => x.id !== id); localStorage.setItem('s2k_ids', JSON.stringify(ids)); renderIds(); }
  updateDashboard();
  updateBadges();
  showToast('Registro eliminado', 'success');
}

function clearHistory(type) {
  if (!confirm('¿Borrar todo el historial de ' + type + '?')) return;
  if (type === 'ausencias') { ausencias = []; localStorage.removeItem('s2k_ausencias'); renderAusencias(); }
  else { ids = []; localStorage.removeItem('s2k_ids'); renderIds(); }
  updateDashboard();
  updateBadges();
  showToast('Historial limpiado', 'success');
}

function saveWebhooks() {
  const wa = document.getElementById('whAusencias').value.trim();
  const wi = document.getElementById('whIds').value.trim();
  if (wa) { webhooks.ausencias = wa; localStorage.setItem('s2k_wh_ausencias', wa); }
  if (wi) { webhooks.ids = wi; localStorage.setItem('s2k_wh_ids', wi); }
  updateWebhookStatus();
  showToast('Configuración guardada', 'success');
}

function saveModalWebhooks() {
  const wa = document.getElementById('mWhAusencias').value.trim();
  const wi = document.getElementById('mWhIds').value.trim();
  if (wa) { webhooks.ausencias = wa; localStorage.setItem('s2k_wh_ausencias', wa); }
  if (wi) { webhooks.ids = wi; localStorage.setItem('s2k_wh_ids', wi); }
  document.getElementById('whAusencias').value = webhooks.ausencias;
  document.getElementById('whIds').value = webhooks.ids;
  updateWebhookStatus();
  closeModal('configModal');
  showToast('Webhooks guardados', 'success');
}

async function testWebhooks() {
  let ok = true;
  if (webhooks.ausencias) {
    try { const r = await fetch(webhooks.ausencias, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({content:'Test de conexión - Webhook ausencias'})}); if(!r.ok && r.status!==204) ok=false; }
    catch(e){ ok=false; }
  }
  if (webhooks.ids) {
    try { const r = await fetch(webhooks.ids, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({content:'Test de conexión - Webhook IDs'})}); if(!r.ok && r.status!==204) ok=false; }
    catch(e){ ok=false; }
  }
  if (ok && (webhooks.ausencias || webhooks.ids)) showToast('Conexión exitosa', 'success');
  else showToast('Error en la conexión. Verifica las URLs.', 'error');
}

function updateWebhookStatus() {
  const hasA = !!webhooks.ausencias;
  const hasI = !!webhooks.ids;
  const dot = document.getElementById('statusDot');
  const txt = document.getElementById('statusText');
  
  if (hasA && hasI) { dot.className='status-dot ok'; txt.textContent='Webhooks activos'; }
  else if (hasA || hasI) { dot.className='status-dot warn'; txt.textContent='Falta 1 webhook'; }
  else { dot.className='status-dot bad'; txt.textContent='No configurados'; }
}

function resetForm(id) {
  document.getElementById(id).reset();
  if (id === 'ausenciaForm') {
    document.getElementById('aInicio').value = new Date().toISOString().split('T')[0];
    updateAusenciaPreview();
  } else {
    updateIdPreview();
  }
}

function openModal(id) {
  document.getElementById(id).classList.add('active');
  document.getElementById('mWhAusencias').value = webhooks.ausencias;
  document.getElementById('mWhIds').value = webhooks.ids;
}

function closeModal(id) { document.getElementById(id).classList.remove('active'); }

function showToast(msg, type) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = 'toast ' + type;
  toast.innerHTML = '<span>' + (type === 'success' ? '✓' : '✕') + '</span><span>' + msg + '</span>';
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 300); }, 3500);
}

document.querySelector('.modal-overlay').addEventListener('click', function(e) {
  if (e.target === this) this.classList.remove('active');
});

/* ===== Menú móvil (sidebar deslizante) ===== */
function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarBackdrop').classList.toggle('show');
  document.body.classList.toggle('sidebar-locked');
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.remove('show');
  document.body.classList.remove('sidebar-locked');
}

// Cerrar el menú automáticamente al elegir una sección (solo en móvil)
document.querySelectorAll('.nav-item').forEach(function (btn) {
  btn.addEventListener('click', function () {
    if (window.innerWidth <= 900) closeSidebar();
  });
});

// Si la ventana crece a escritorio, aseguramos que el drawer quede reseteado
window.addEventListener('resize', function () {
  if (window.innerWidth > 900) closeSidebar();
});
