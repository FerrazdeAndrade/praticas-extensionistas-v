(() => {
  const root = document.getElementById('app');
  if (!root) return;
  const token = () => localStorage.getItem('pulse_token');
  const getMedCalendar = () => (typeof window !== 'undefined' && window.PulseMedicationCalendar) || null;
  const roleLabels = { paciente: 'Área do paciente', medico: 'Área profissional', administrador: 'Administração' };
  const destinations = { paciente: '/portal/paciente', medico: '/portal/profissional', administrador: '/portal/administracao' };
  const navs = {
    paciente: [
      ['⌂', 'Resumo', 'home'],
      ['⚠', 'Emergência', 'emergency'],
      ['＋', 'Aferições', 'metrics'],
      ['▣', 'Consultas', 'appointments'],
      ['▦', 'Medicamentos', 'medications'],
      ['♡', 'Atendimentos', 'history'],
      ['♙', 'Meu cadastro', 'profile']
    ],
    medico: [['▤', 'Fila de atendimento', 'care'], ['♥', 'Aferições', 'metrics']],
    administrador: [['▦', 'Visão geral', 'admin'], ['♙', 'Usuários', 'users'], ['▣', 'Agendamentos', 'appointments'], ['☰', 'Feedbacks', 'feedbacks']]
  };
  const units = [
    {
      name: 'Hospital Municipal Porphirio Nunes de Azeredo (Bacaxá)',
      subtitle: 'Bacaxá · Saquarema/RJ',
      query: 'Hospital Municipal Porphirio Nunes de Azeredo Bacaxa Saquarema RJ'
    },
    {
      name: 'Hospital Municipal Nossa Senhora de Nazareth (Verde Vale)',
      subtitle: 'Verde Vale · Saquarema/RJ',
      query: 'Hospital Municipal Nossa Senhora de Nazareth Verde Vale Saquarema RJ'
    },
    {
      name: 'Hospital Estadual dos Lagos (Barreira)',
      subtitle: 'Barreira · Saquarema/RJ',
      query: 'Hospital Estadual dos Lagos Barreira Saquarema RJ'
    }
  ];
  let user = null;
  let role = null;
  let currentView = 'home';
  let medSelectedDate = null;
  let medDraftTimes = [];

  async function api(path, options = {}) {
    const headers = {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
      ...(options.headers || {})
    };

    const request = { ...options, headers };

    if (request.body && typeof request.body !== 'string') {
      request.body = JSON.stringify(request.body);
    }

    const endpoint = `/api${path}`;
    const response = await fetch(endpoint, request);

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      localStorage.removeItem('pulse_token');
      location.replace('/login');
      throw new Error('Sua sessão expirou. Entre novamente.');
    }

    if (!response.ok) {
      throw new Error(
        data.mensagem || `${endpoint} HTTP ${response.status}: Erro na comunicação com o servidor.`
      );
    }

    return data;
  }

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const todayInSaquarema = () => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  };
  function date(value, time = false) {
    if (!value) return '—';
    let parsed;
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(value))) parsed = new Date(`${value}T12:00:00`);
    else parsed = new Date(String(value).replace(' ', 'T'));
    if (Number.isNaN(parsed.getTime())) return esc(value);
    return parsed.toLocaleString('pt-BR', time ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'medium' });
  }
  function statusBadge(value) {
    const text = String(value || 'Registrado');
    const lower = text.toLowerCase();
    const cls = lower.includes('cancel') || lower.includes('mal-estar') || lower.includes('pendente_triagem') ? 'critical'
      : lower.includes('solicit') || lower.includes('aten') || lower.includes('atendimento') || lower.includes('triagem') ? 'warn'
      : lower.includes('confirm') || lower.includes('atendido') || lower.includes('estável') || lower.includes('ambulancia_acionada') ? ''
      : 'neutral';
    return `<span class="badge ${cls}">${esc(text)}</span>`;
  }
  function flash(message, error = false) {
    let node = document.querySelector('.flash');
    if (!node) { node = document.createElement('div'); node.className = 'flash'; node.setAttribute('role', 'status'); node.setAttribute('aria-live', 'polite'); document.body.append(node); }
    node.textContent = message; node.classList.toggle('error', error);
    clearTimeout(node._timer); node._timer = setTimeout(() => node.remove(), 4200);
  }
  function heading(label, title, subtitle) {
    return `<div class="eyebrow-small">${esc(label)}</div><h1 class="page-title">${esc(title)}</h1><p class="subtitle">${esc(subtitle)}</p>`;
  }
  function statCard(icon, label, value, note) {
    return `<article class="card stat"><span class="stat-icon" aria-hidden="true">${icon}</span><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div><div class="stat-note">${esc(note)}</div></article>`;
  }
  function metricTable(rows, staff = false) {
    if (!rows.length) return '<div class="empty">Nenhuma aferição encontrada.</div>';
    return `<div class="table-wrap"><table><thead><tr>${staff ? '<th>Paciente</th>' : ''}<th>Data e hora</th><th>Pressão</th><th>Frequência</th><th>Como se sentia</th></tr></thead><tbody>${rows.map(item => `<tr>${staff ? `<td><strong>${esc(item.nome_paciente || 'Paciente')}</strong></td>` : ''}<td>${date(item.registrado_em, true)}</td><td><strong>${esc(item.pressao || '—')}</strong></td><td>${esc(item.batimento || '—')} bpm</td><td>${statusBadge(item.status)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function appointmentTable(rows, mode = 'patient') {
    if (!rows.length) return '<div class="empty">Nenhuma consulta encontrada.</div>';
    const staff = mode !== 'patient';
    return `<div class="table-wrap"><table><thead><tr>${staff ? '<th>Paciente</th>' : ''}<th>Data / horário</th><th>Unidade</th><th>Especialidade</th>${mode === 'staff' ? '<th>Contato</th>' : ''}<th>Status</th>${mode !== 'readonly' ? '<th>Ações</th>' : ''}</tr></thead><tbody>${rows.map(item => {
      const active = !['Atendido', 'Cancelado'].includes(item.status);
      let actions = '<span class="record-meta">Encerrada</span>';
      if (mode === 'patient' && ['Solicitado', 'Confirmado'].includes(item.status)) actions = `<button class="btn danger small" data-patient-cancel="${Number(item.id)}">Cancelar pedido</button>`;
      if (mode === 'staff' || mode === 'admin') {
        if (item.status === 'Solicitado') actions = `<div class="toolbar"><button class="btn small" data-appt-status="Confirmado" data-id="${Number(item.id)}">Confirmar</button><button class="btn danger small" data-appt-status="Cancelado" data-id="${Number(item.id)}">Cancelar</button></div>`;
        else if (item.status === 'Confirmado' && mode === 'staff') actions = `<div class="toolbar"><button class="btn small" data-care="${Number(item.id)}" data-name="${esc(item.paciente)}" data-date="${esc(item.data)}">Registrar atendimento</button><button class="btn danger small" data-appt-status="Cancelado" data-id="${Number(item.id)}">Cancelar</button></div>`;
        else if (item.status === 'Confirmado' && mode === 'admin') actions = `<button class="btn danger small" data-appt-status="Cancelado" data-id="${Number(item.id)}">Cancelar</button>`;
        else if (item.status === 'Em atendimento' && mode === 'staff') actions = `<button class="btn small" data-care="${Number(item.id)}" data-name="${esc(item.paciente)}" data-date="${esc(item.data)}">Registrar atendimento</button>`;
        else if (active) actions = '<span class="record-meta">Em andamento</span>';
      }
      const searchable = `${item.paciente || ''} ${item.especialidade || ''} ${item.hospital || ''} ${item.status || ''}`.toLowerCase();
      return `<tr data-row-search="${esc(searchable)}">${staff ? `<td><strong>${esc(item.paciente || 'Paciente')}</strong><div class="record-meta">${esc(item.medico || '')}</div></td>` : ''}<td>${date(item.data)}<div class="record-meta">${esc(item.horario || '—')}</div></td><td>${esc(item.hospital || '—')}</td><td>${esc(item.especialidade || '—')}</td>${mode === 'staff' ? `<td>${esc(item.email_paciente || '—')}</td>` : ''}<td>${statusBadge(item.status)}</td>${mode !== 'readonly' ? `<td>${actions}</td>` : ''}</tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function emergencyTable(chamados = []) {
    if (!chamados.length) return '<div class="empty">Nenhum chamado de emergência registrado.</div>';
    return `<div class="table-wrap"><table><thead><tr><th>Protocolo</th><th>Paciente / CPF</th><th>Rede Municipal</th><th>Destino</th><th>Status</th><th>Data / hora</th></tr></thead><tbody>${chamados.map(item => `<tr><td><strong>#${Number(item.id)}</strong></td><td><strong>${esc(item.nome_paciente || 'Paciente')}</strong><div class="record-meta">CPF: ${esc(item.cpf || '—')}</div></td><td>${item.cadastrado_municipio ? '<span class="badge">Cadastrado (Ambulância)</span>' : '<span class="badge warn">Não cadastrado (Triagem)</span>'}</td><td>${esc(item.unidade_destino || '—')}</td><td>${statusBadge(item.status_ambulancia)}</td><td>${esc(item.criado_em || '—')}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function staffRowActions(item) {
    const active = Boolean(item.ativo);
    return `<button class="btn ${active ? 'danger' : 'secondary'} small" data-user-active="${Number(item.id)}" data-next-active="${!active}">${active ? 'Desativar' : 'Reativar'}</button>`;
  }
  function shell() {
    const items = navs[role] || [];
    const sosButton = role === 'paciente'
      ? `<button type="button" data-go="emergency" style="background:#b91c1c;color:#fff;border:none;border-radius:8px;padding:7px 14px;font-weight:800;font-size:0.85rem;letter-spacing:0.4px;cursor:pointer;">SOS</button>`
      : '';
    root.innerHTML = `<div class="overlay" id="overlay"></div><div class="layout"><aside class="sidebar" id="sidebar"><a class="brand" href="/"><img src="/assets/logo_pulsevida.webp" alt=""><span><strong>PulseVida</strong><small>Cuidado conectado</small></span></a><div class="nav-label">Sua área</div><nav aria-label="Menu do portal">${items.map(([icon, label, view], index) => `<a class="nav-link ${index === 0 ? 'active' : ''}" href="#${view}" data-view="${view}"><span class="ico" aria-hidden="true">${icon}</span>${label}</a>`).join('')}</nav><div class="side-bottom">Plataforma de acompanhamento em saúde<br>Saquarema · Ambiente acadêmico</div></aside><section class="main"><header class="topbar"><div style="display:flex;align-items:center;gap:11px"><button class="menu-toggle" id="menuToggle" aria-label="Abrir menu" aria-expanded="false">☰</button><span class="crumb">PulseVida / ${esc(roleLabels[role])}</span></div><div class="user-chip">${sosButton}<div class="avatar" id="avatar">${esc((user.nome || 'U').trim().slice(0, 1).toUpperCase())}</div><div><div class="user-name" id="userName">${esc(user.nome || user.usuario)}</div><div class="user-role">${esc(roleLabels[role])}</div></div><button class="logout" id="logout">Sair</button></div></header><main class="content" id="content" tabindex="-1"></main></section></div>`;
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('overlay');
    const menu = document.getElementById('menuToggle');
    const closeMenu = () => { sidebar.classList.remove('open'); overlay.classList.remove('show'); menu.setAttribute('aria-expanded', 'false'); };
    menu.addEventListener('click', () => { const open = !sidebar.classList.contains('open'); sidebar.classList.toggle('open', open); overlay.classList.toggle('show', open); menu.setAttribute('aria-expanded', String(open)); });
    overlay.addEventListener('click', closeMenu);
    root.addEventListener('click', async event => {
      const navLink = event.target.closest('[data-view]');
      if (navLink) {
        event.preventDefault(); closeMenu();
        root.querySelectorAll('.nav-link').forEach(link => link.classList.toggle('active', link === navLink));
        currentView = navLink.dataset.view; await renderView(currentView);
        return;
      }
      const go = event.target.closest('[data-go]');
      if (go) {
        currentView = go.dataset.go;
        root.querySelectorAll('.nav-link').forEach(link => link.classList.toggle('active', link.dataset.view === currentView));
        await renderView(currentView);
        return;
      }

      const medCalendar = getMedCalendar();
      if (medCalendar && user && role === 'paciente') {
        const addTimeBtn = event.target.closest('[data-add-med-time]');
        if (addTimeBtn) {
          const timeInput = root.querySelector('#medTimeInput');
          const normalized = typeof medCalendar.normalizeTime === 'function'
            ? medCalendar.normalizeTime(timeInput?.value)
            : (/^(?:[01]\d|2[0-3]):[0-5]\d$/.test((timeInput?.value || '').trim()) ? timeInput.value.trim() : null);
          if (!normalized) {
            flash('Informe um horário válido no formato HH:MM.', true);
            return;
          }
          if (!medDraftTimes.includes(normalized)) {
            medDraftTimes = [...medDraftTimes, normalized].sort();
          }
          if (timeInput) timeInput.value = '';
          await renderView('medications');
          return;
        }
        const removeTimeBtn = event.target.closest('[data-remove-med-time]');
        if (removeTimeBtn) {
          const targetTime = removeTimeBtn.dataset.removeMedTime;
          medDraftTimes = medDraftTimes.filter(t => t !== targetTime);
          await renderView('medications');
          return;
        }
        const shiftBtn = event.target.closest('[data-med-shift]');
        if (shiftBtn) {
          const baseDate = medSelectedDate || todayInSaquarema();
          medSelectedDate = medCalendar.shiftMonth(baseDate, Number(shiftBtn.dataset.medShift));
          await renderView('medications');
          return;
        }
        const dayBtn = event.target.closest('[data-med-day]');
        if (dayBtn) {
          medSelectedDate = dayBtn.dataset.medDay;
          await renderView('medications');
          return;
        }
        const toggleDoseBtn = event.target.closest('[data-toggle-dose]');
        if (toggleDoseBtn) {
          const targetDate = toggleDoseBtn.dataset.date || medSelectedDate || todayInSaquarema();
          const snap = medCalendar.readSnapshot(localStorage, user.id);
          const updated = medCalendar.toggleDose(snap, targetDate, toggleDoseBtn.dataset.medId, toggleDoseBtn.dataset.time);
          medCalendar.writeSnapshot(localStorage, user.id, updated);
          await renderView('medications');
          return;
        }
        const removeMedBtn = event.target.closest('[data-remove-med]');
        if (removeMedBtn) {
          const snap = medCalendar.readSnapshot(localStorage, user.id);
          const updated = medCalendar.removeMedication(snap, removeMedBtn.dataset.removeMed);
          medCalendar.writeSnapshot(localStorage, user.id, updated);
          flash('Plano de medicamento removido.');
          await renderView('medications');
          return;
        }
      }

      const confirmButton = event.target.closest('[data-appt-status]');
      if (confirmButton) {
        confirmButton.disabled = true;
        try { await api(`/agendamentos/${confirmButton.dataset.id}/status`, { method: 'PATCH', body: { status: confirmButton.dataset.apptStatus } }); flash(confirmButton.dataset.apptStatus === 'Confirmado' ? 'Solicitação confirmada.' : 'Solicitação cancelada.'); await renderView(currentView); }
        catch (error) { flash(error.message, true); confirmButton.disabled = false; }
        return;
      }
      const cancelButton = event.target.closest('[data-patient-cancel]');
      if (cancelButton) {
        if (!window.confirm('Cancelar esta solicitação de consulta?')) return;
        cancelButton.disabled = true;
        try { await api(`/agendamentos/${cancelButton.dataset.patientCancel}/cancelar`, { method: 'PATCH', body: {} }); flash('Solicitação cancelada.'); await renderView(currentView); }
        catch (error) { flash(error.message, true); cancelButton.disabled = false; }
        return;
      }
      const careButton = event.target.closest('[data-care]');
      if (careButton) {
        const dialog = document.getElementById('encounterDialog');
        document.getElementById('encounterAppointment').value = careButton.dataset.care;
        document.getElementById('encounterSubtitle').textContent = `Paciente: ${careButton.dataset.name} · Consulta em ${date(careButton.dataset.date)}. Registre somente informações necessárias.`;
        document.getElementById('encounterPressure').value = '';
        document.getElementById('encounterNotes').value = '';
        dialog.showModal();
        return;
      }
      const toggleUser = event.target.closest('[data-user-active]');
      if (toggleUser) {
        toggleUser.disabled = true;
        try { await api(`/usuarios/${toggleUser.dataset.userActive}/ativo`, { method: 'PATCH', body: { ativo: toggleUser.dataset.nextActive === 'true' } }); flash(toggleUser.dataset.nextActive === 'true' ? 'Acesso reativado.' : 'Acesso desativado e sessões encerradas.'); await renderView(currentView); }
        catch (error) { flash(error.message, true); toggleUser.disabled = false; }
        return;
      }
      const reload = event.target.closest('[data-reload]');
      if (reload) await renderView(currentView);
    });
    root.addEventListener('input', event => {
      if (!event.target.matches('[data-filter]')) return;
      const query = event.target.value.trim().toLowerCase();
      root.querySelectorAll('[data-row-search]').forEach(row => { row.hidden = !row.dataset.rowSearch.includes(query); });
    });
    document.getElementById('logout').addEventListener('click', async () => {
      try { await api('/logout', { method: 'POST' }); } catch {}
      localStorage.removeItem('pulse_token'); location.replace('/');
    });
    const encounterCancel = document.getElementById('encounterCancel');
    if (encounterCancel) encounterCancel.addEventListener('click', () => document.getElementById('encounterDialog').close());
    const encounterForm = document.getElementById('encounterForm');
    if (encounterForm) encounterForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = document.getElementById('encounterSubmit'); button.disabled = true; button.textContent = 'Salvando…';
      try {
        await api('/atendimentos', { method: 'POST', body: {
          agendamento_id: Number(document.getElementById('encounterAppointment').value),
          pressao: document.getElementById('encounterPressure').value.trim(),
          observacoes: document.getElementById('encounterNotes').value.trim()
        } });
        document.getElementById('encounterDialog').close(); flash('Atendimento registrado; a informação já está vinculada ao paciente.'); await renderView(currentView);
      } catch (error) { flash(error.message, true); }
      finally { button.disabled = false; button.textContent = 'Salvar atendimento'; }
    });
  }

  function emergencyView() {
    const mapUrl = q => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
    return `
      ${heading('ATENDIMENTO DE URGÊNCIA', 'Precisa de ajuda agora?', 'O acesso funciona sem informar CPF. Se houver uma urgência médica, ligue para o SAMU pelo 192.')}
      <section style="background:#fef2f2;border:1px solid #fecaca;border-left:5px solid #b91c1c;border-radius:14px;padding:22px;margin-bottom:20px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:18px;">
        <div style="flex:1 1 320px;">
          <div style="font-size:0.75rem;font-weight:800;letter-spacing:0.6px;color:#991b1b;margin-bottom:6px;">AÇÃO DIRETA</div>
          <h2 style="margin:0 0 8px 0;color:#7f1d1d;font-size:1.35rem;">Ligue para o SAMU</h2>
          <p style="margin:0;color:#450a0a;font-size:0.94rem;line-height:1.5;">
            O PulseVida não envia alertas nem aciona equipes automaticamente. O botão ao lado abre o aplicativo de telefone do seu dispositivo; confirme a chamada para falar com o serviço de emergência.
          </p>
        </div>
        <a
          href="tel:192"
          style="display:inline-flex;align-items:center;justify-content:center;background:#b91c1c;color:#ffffff;text-decoration:none;border-radius:10px;padding:13px 20px;font-weight:700;font-size:0.95rem;white-space:nowrap;"
        >
          Ligar para o SAMU · 192
        </a>
      </section>

      <section class="panel">
        <div class="panel-head" style="gap:12px;flex-wrap:wrap;">
          <h2>Unidades de referência em Saquarema</h2>
          <a href="/unidades" class="btn secondary small" style="text-decoration:none;">Ver informações</a>
        </div>
        <div class="stack">
          ${units.map(unit => `
            <article class="record-card" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
              <div>
                <h3 style="margin:0 0 4px 0;">${esc(unit.name)}</h3>
                <div class="record-meta">${esc(unit.subtitle)} · <a href="${esc(mapUrl(unit.query))}" target="_blank" rel="noopener noreferrer">abrir no mapa</a></div>
              </div>
              <button type="button" class="btn secondary small" data-go="appointments">Solicitar consulta</button>
            </article>
          `).join('')}
        </div>
      </section>
    `;
  }

  function medicationsView() {
    const medCalendar = getMedCalendar();
    if (!medCalendar) {
      return `${heading('ORGANIZAÇÃO DO CUIDADO', 'Agenda de medicamentos', 'Planeje horários, consulte as doses do dia e marque o que já foi tomado.')}<section class="panel empty">Inclua <code>/js/medication-calendar.js</code> para usar a agenda local de medicamentos.</section>`;
    }
    const today = todayInSaquarema();
    const selectedDate = medSelectedDate || today;
    medSelectedDate = selectedDate;
    const [yearStr, monthStr] = selectedDate.split('-');
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    const rawMonthLabel = new Date(Date.UTC(year, monthIndex, 1)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const monthLabel = rawMonthLabel.replace(/\b\w/g, ch => ch.toUpperCase());

    const snapshot = medCalendar.readSnapshot(localStorage, user.id);
    const doses = medCalendar.dosesForDate(snapshot.items, selectedDate, snapshot);
    const grid = medCalendar.monthGrid(year, monthIndex);
    const weekDays = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM'];

    const gridHtml = `
      <div style="display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;margin-top:14px;">
        ${weekDays.map(d => `<div style="text-align:center;font-weight:700;font-size:0.75rem;color:#64748b;padding:4px 0;letter-spacing:0.4px;">${d}</div>`).join('')}
        ${grid.map(cellDate => {
          if (!cellDate) return '<div style="min-height:46px;"></div>';
          const dayNum = Number(cellDate.slice(-2));
          const dayDoses = medCalendar.dosesForDate(snapshot.items, cellDate, snapshot);
          const isSelected = cellDate === selectedDate;
          return `
            <button
              type="button"
              data-med-day="${esc(cellDate)}"
              style="min-height:46px;border-radius:10px;border:${isSelected ? '1.5px solid #0284c7' : '1px solid #e2e8f0'};background:${isSelected ? '#e0f2fe' : '#ffffff'};color:#0f172a;padding:6px;text-align:center;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;"
            >
              <strong style="font-size:0.9rem;color:#0f172a;">${dayNum}</strong>
              <span style="font-size:0.68rem;color:#0369a1;font-weight:700;line-height:1;">${dayDoses.length ? `${dayDoses.length}x` : ''}</span>
            </button>
          `;
        }).join('')}
      </div>
    `;

    const chipsHtml = medDraftTimes.length
      ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">${medDraftTimes.map(t => `<span class="badge" style="display:inline-flex;align-items:center;gap:6px;">${esc(t)} <button type="button" data-remove-med-time="${esc(t)}" aria-label="Remover horário ${esc(t)}" style="background:none;border:none;color:inherit;font-weight:700;cursor:pointer;padding:0;">×</button></span>`).join('')}</div>`
      : '<div class="help" style="margin-top:6px;">Adicione pelo menos um horário.</div>';

    return `
      ${heading('ORGANIZAÇÃO DO CUIDADO', 'Agenda de medicamentos', 'Planeje horários, consulte as doses do dia e marque o que já foi tomado.')}
      <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:14px 18px;margin-bottom:20px;color:#451a03;font-size:0.9rem;line-height:1.45;">
        <strong>Somente organização — não é orientação médica</strong><br>
        Cadastre apenas o que já foi orientado pelo profissional. Os dados ficam neste navegador, não sincronizam e não são criptografados com o aplicativo. Não há notificações com o app fechado; use somente dados fictícios.
      </div>

      <div class="grid content-grid" style="align-items:start;">
        <section class="panel" style="margin-bottom:0;">
          <div class="panel-head">
            <h2>Adicionar medicamento</h2>
          </div>
          <form id="medForm" class="stack" style="gap:14px;">
            <div class="field">
              <label for="medName">Nome do medicamento</label>
              <input id="medName" maxlength="100" placeholder="Nome conforme a prescrição" required>
            </div>
            <div class="field">
              <label for="medDose">Dose indicada na prescrição</label>
              <input id="medDose" maxlength="100" placeholder="Conforme a receita">
            </div>
            <div class="field">
              <label for="medTimeInput">Horários</label>
              <div style="display:flex;gap:8px;align-items:center;">
                <input id="medTimeInput" type="time" style="flex:1;">
                <button type="button" class="btn secondary small" data-add-med-time="1" style="white-space:nowrap;">Adicionar horário</button>
              </div>
              ${chipsHtml}
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;">
              <div class="field">
                <label for="medStartDate">Início do plano</label>
                <input type="date" id="medStartDate" value="${esc(today)}" required>
              </div>
              <div class="field">
                <label for="medEndDate">Fim do plano (opcional)</label>
                <input type="date" id="medEndDate">
              </div>
            </div>
            <div class="field">
              <label for="medNotes">Observação (opcional)</label>
              <textarea id="medNotes" rows="3" maxlength="400" placeholder="Anotação pessoal, sem substituir a prescrição" style="resize:vertical;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font:inherit;"></textarea>
            </div>
            <div class="form-actions" style="justify-content:flex-start;">
              <button class="btn" type="submit">Adicionar à agenda</button>
            </div>
          </form>
        </section>

        <div class="stack" style="gap:18px;">
          <aside class="panel" style="margin-bottom:0;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <button type="button" class="btn secondary small" data-med-shift="-1" aria-label="Mês anterior">&lt;</button>
              <h2 style="margin:0;font-size:1.05rem;">${esc(monthLabel)}</h2>
              <button type="button" class="btn secondary small" data-med-shift="1" aria-label="Próximo mês">&gt;</button>
            </div>
            ${gridHtml}
          </aside>

          <section class="panel" style="margin-bottom:0;">
            <div class="panel-head" style="gap:10px;flex-wrap:wrap;">
              <h2>Agenda do dia</h2>
              <input type="date" id="medDayPicker" value="${esc(selectedDate)}" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;">
            </div>
            ${doses.length ? `<div class="stack">${doses.map(dose => `
              <article class="record-card" style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
                <div>
                  <h3>${esc(dose.time)} · ${esc(dose.medication.name)}</h3>
                  <div class="record-meta">${esc(dose.medication.dose || 'Conforme a receita')}${dose.medication.notes ? ` · ${esc(dose.medication.notes)}` : ''}</div>
                </div>
                <button
                  type="button"
                  class="btn ${dose.taken ? 'secondary' : ''} small"
                  data-toggle-dose="1"
                  data-date="${esc(selectedDate)}"
                  data-med-id="${esc(dose.medication.id)}"
                  data-time="${esc(dose.time)}"
                >${dose.taken ? 'Tomada ✓' : 'Marcar dose'}</button>
              </article>
            `).join('')}</div>` : '<div class="empty">Nenhuma dose programada para esta data. Escolha outro dia ou cadastre um plano.</div>'}
          </section>
        </div>
      </div>

      <section class="panel" style="margin-top:20px;">
        <div class="panel-head">
          <h2>Meus planos</h2>
          <span class="badge">${snapshot.items.length}</span>
        </div>
        ${snapshot.items.length ? `<div class="table-wrap"><table><thead><tr><th>Medicamento</th><th>Dose</th><th>Horários</th><th>Período</th><th>Observação</th><th>Ação</th></tr></thead><tbody>${snapshot.items.map(med => `
          <tr>
            <td><strong>${esc(med.name)}</strong></td>
            <td>${esc(med.dose || '—')}</td>
            <td>${esc((med.times || []).join(', ') || '—')}</td>
            <td>${esc(med.startDate || '—')}${med.endDate ? ` até ${esc(med.endDate)}` : ' (sem término)'}</td>
            <td>${esc(med.notes || '—')}</td>
            <td><button type="button" class="btn danger small" data-remove-med="${esc(med.id)}">Remover</button></td>
          </tr>
        `).join('')}</tbody></table></div>` : '<div class="empty">Sua agenda está vazia. Cadastre horários já orientados por um profissional de saúde.</div>'}
      </section>
    `;
  }

  async function patientHome() {
    const [metrics, appointments, encounters] = await Promise.all([api('/metricas'), api('/agendamentos'), api('/atendimentos')]);
    const last = metrics[0];
    const pending = appointments.filter(item => ['Solicitado', 'Confirmado', 'Em atendimento'].includes(item.status)).length;
    const intro = heading('SEU PAINEL DE SAÚDE', `Olá, ${user.nome.split(' ')[0]}.`, 'Acompanhe seus registros e mantenha suas informações de saúde organizadas.');
    const highlight = last
      ? `<div class="risk"><h2>Última aferição registrada: ${esc(last.pressao || '—')}</h2><p>${date(last.registrado_em, true)} · ${esc(last.batimento || '—')} bpm · Você informou: ${esc(last.status || '—')}. O sistema não interpreta nem diagnostica seus resultados.</p><button class="btn" data-go="metrics">Ver aferições</button></div>`
      : `<div class="risk"><h2>Comece seu acompanhamento</h2><p>Registre uma aferição para organizar seu histórico. Em caso de sintomas graves, procure atendimento de urgência.</p><button class="btn" data-go="metrics">Registrar aferição</button></div>`;
    return `${intro}${highlight}<div class="grid stat-grid">${statCard('♥', 'Última pressão', last?.pressao || '—', last ? date(last.registrado_em) : 'Registre sua primeira aferição')}${statCard('↗', 'Frequência cardíaca', last?.batimento ? `${last.batimento} bpm` : '—', 'Informada na última aferição')}${statCard('▣', 'Consultas em andamento', pending, 'Solicitações ligadas à sua conta')}${statCard('＋', 'Aferições registradas', metrics.length, 'Histórico pessoal')}</div><div class="grid content-grid"><section><div class="panel"><div class="panel-head"><h2>Aferições recentes</h2><button class="btn secondary small" data-go="metrics">Ver histórico</button></div>${metricTable(metrics.slice(0, 5))}</div><div class="panel"><div class="panel-head"><h2>Minhas consultas</h2><button class="btn secondary small" data-go="appointments">Solicitar horário</button></div>${appointmentTable(appointments.slice(0, 4), 'patient')}</div></section><aside><div class="panel"><h2>Informação importante</h2><div class="notice-list">Os registros servem para acompanhamento e devem ser discutidos com a equipe de saúde. O PulseVida não realiza diagnóstico nem substitui atendimento médico.</div><p class="help">Se tiver dor no peito, falta de ar intensa, desmaio ou sintomas graves, procure um serviço de emergência.</p></div><div class="panel"><h2>Atendimentos recentes</h2>${encounters.length ? `<div class="stack">${encounters.slice(0, 3).map(item => `<article class="record-card"><h3>${date(item.criado_em)} · ${esc(item.profissional || 'Equipe de saúde')}</h3><div class="record-meta">${item.pressao ? `Pressão registrada: ${esc(item.pressao)}` : 'Acompanhamento'}</div><p>${esc(item.observacoes || 'Sem observações adicionais.')}</p></article>`).join('')}</div>` : '<div class="empty">Seus atendimentos aparecerão aqui.</div>'}</div></aside></div>`;
  }

  async function metricsView(staff = false) {
    const rows = await api('/metricas');
    const form = staff ? '' : `<section class="panel"><div class="panel-head"><h2>Nova aferição</h2></div><form id="metricForm" class="form-grid"><div class="field"><label for="pressao">Pressão arterial (mmHg)</label><input id="pressao" placeholder="120/80" inputmode="numeric" pattern="[0-9]{2,3}\\s*/\\s*[0-9]{2,3}" required></div><div class="field"><label for="batimento">Frequência cardíaca (bpm)</label><input id="batimento" type="number" min="20" max="260" inputmode="numeric" required></div><div class="field"><label for="status">Como você está se sentindo?</label><select id="status"><option>Estável</option><option>Atenção</option><option>Não estou me sentindo bem</option></select></div><div class="field"><label for="observacoes">Observação (opcional)</label><input id="observacoes" maxlength="500" placeholder="Ex.: medição feita em repouso"></div><div class="form-actions"><button class="btn" type="submit">Salvar aferição</button></div></form><div class="notice">Registre o valor do aparelho. A plataforma não classifica valores nem substitui a avaliação profissional.</div></section>`;
    return `${heading(staff ? 'ACOMPANHAMENTO CLÍNICO' : 'ACOMPANHAMENTO', staff ? 'Aferições registradas' : 'Seu histórico de aferições', staff ? 'Consulte registros informados por pacientes para apoiar o atendimento autorizado.' : 'Veja os registros que você informou ao longo do tempo.')}${form}<section class="panel"><div class="panel-head"><h2>${staff ? 'Registros de pacientes' : 'Histórico pessoal'}</h2><span class="badge">${rows.length} registros</span></div>${metricTable(rows, staff)}</section>`;
  }

  async function appointmentsView() {
    const rows = await api('/agendamentos');
    return `${heading('CUIDADO PLANEJADO', 'Consultas e agendamentos', 'Solicite um horário e acompanhe o status atualizado pela equipe de saúde.')}<section class="panel"><div class="panel-head"><h2>Solicitar consulta</h2></div><form id="appointmentForm" class="form-grid"><div class="field"><label for="especialidade">Especialidade ou motivo</label><input id="especialidade" maxlength="100" placeholder="Ex.: clínica geral" required></div><div class="field"><label for="medico">Profissional desejado (opcional)</label><input id="medico" maxlength="120" placeholder="Nome, se houver preferência"></div><div class="field"><label for="data">Data desejada</label><input type="date" id="data" min="${todayInSaquarema()}" required></div><div class="field"><label for="horario">Horário desejado</label><input type="time" id="horario" required></div><div class="field full"><label for="hospital">Unidade de saúde</label><select id="hospital" required><option value="">Selecione uma unidade</option>${units.map(unit => `<option value="${esc(unit.name)}">${esc(unit.name)}</option>`).join('')}</select></div><div class="form-actions"><button class="btn" type="submit">Enviar solicitação</button></div></form><div class="notice">O pedido não confirma uma consulta. Aguarde a confirmação da unidade pelo próprio PulseVida.</div></section><section class="panel"><div class="panel-head"><h2>Minhas solicitações</h2><span class="badge">${rows.length}</span></div>${appointmentTable(rows, 'patient')}</section>`;
  }

  async function historyView() {
    const rows = await api('/atendimentos');
    return `${heading('SEU CUIDADO', 'Histórico de atendimentos', 'Consulte observações de acompanhamento registradas pela equipe de saúde.')}${rows.length ? `<div class="stack">${rows.map(item => `<article class="panel"><div class="panel-head"><h2>Atendimento · ${date(item.criado_em)}</h2>${item.pressao ? statusBadge(`Pressão ${item.pressao}`) : statusBadge('Registrado')}</div><p class="record-meta">Profissional: ${esc(item.profissional || 'Equipe de saúde')}</p><p>${esc(item.observacoes || 'Nenhuma observação adicional.')}</p></article>`).join('')}</div>` : '<section class="panel empty">Ainda não há atendimentos vinculados à sua conta.</section>'}`;
  }

  async function profileView() {
    user = await api('/me');
    return `${heading('SEU CADASTRO', 'Meus dados', 'Atualize as informações básicas da sua conta. Só você pode editar estes dados.')}<section class="panel"><form id="profileForm" class="form-grid"><div class="field full"><label for="profileName">Nome completo</label><input id="profileName" value="${esc(user.nome)}" maxlength="120" required></div><div class="field"><label for="profileEmail">E-mail</label><input id="profileEmail" type="email" value="${esc(user.email)}" maxlength="254" required></div><div class="field"><label for="profileUsername">Usuário (não editável)</label><input id="profileUsername" value="${esc(user.usuario)}" disabled></div><div class="field"><label for="profileCpf">CPF (opcional)</label><input id="profileCpf" value="${esc(user.cpf)}" inputmode="numeric" maxlength="14" placeholder="000.000.000-00"></div><div class="field"><label for="profileSus">Cartão SUS (opcional)</label><input id="profileSus" value="${esc(user.sus)}" inputmode="numeric" maxlength="15"></div><div class="form-actions"><button class="btn" type="submit">Salvar meus dados</button></div></form><div class="notice">Informe CPF e Cartão SUS apenas se forem necessários para o fluxo acadêmico de demonstração. Evite inserir dados reais.</div></section>`;
  }

  async function careView() {
    const [appointments, encounters, emergencyData] = await Promise.all([
      api('/agendamentos'),
      api('/atendimentos'),
      api('/emergencia/chamados').catch(() => ({ chamados: [] }))
    ]);
    const active = appointments.filter(item => !['Atendido', 'Cancelado'].includes(item.status));
    const chamados = emergencyData.chamados || [];
    return `${heading('EQUIPE DE SAÚDE', 'Fila de atendimento', 'Revise os pedidos, confirme os horários e registre atendimentos vinculados ao agendamento.')}<section class="panel"><div class="panel-head"><h2>Chamados de emergência (Pânico / Triagem)</h2><span class="badge">${chamados.length}</span></div>${emergencyTable(chamados)}</section><section class="panel"><div class="panel-head"><h2>Solicitações e consultas</h2><button class="btn secondary small" data-reload>Atualizar</button></div><div class="toolbar"><input data-filter placeholder="Buscar por paciente, unidade ou especialidade" aria-label="Filtrar a fila"></div>${active.length ? appointmentTable(active, 'staff') : '<div class="empty">Não há solicitações em andamento.</div>'}</section><section class="panel"><div class="panel-head"><h2>Atendimentos registrados</h2><span class="badge">${encounters.length}</span></div>${encounters.length ? `<div class="table-wrap"><table><thead><tr><th>Paciente</th><th>Data</th><th>Pressão informada</th><th>Observações</th></tr></thead><tbody>${encounters.map(item => `<tr><td>${esc(item.nome_paciente || 'Paciente')}</td><td>${date(item.criado_em)}</td><td>${esc(item.pressao || '—')}</td><td>${esc(item.observacoes || '—')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhum atendimento registrado.</div>'}</section>`;
  }

  async function adminHome() {
    const [users, appointments, emergencyData] = await Promise.all([
      api('/usuarios'),
      api('/agendamentos'),
      api('/emergencia/chamados').catch(() => ({ chamados: [] }))
    ]);
    const patients = users.filter(item => item.tipo === 'paciente');
    const professionals = users.filter(item => item.tipo === 'medico');
    const pending = appointments.filter(item => item.status === 'Solicitado');
    const chamados = emergencyData.chamados || [];
    return `${heading('GESTÃO DA PLATAFORMA', 'Visão geral', 'Gerencie acessos e acompanhe solicitações de consulta. Os registros clínicos são acessados apenas nos fluxos assistenciais autorizados.')}<div class="grid stat-grid admin-grid">${statCard('♙', 'Contas ativas', users.filter(item => item.ativo).length, `${users.length} no total`)}${statCard('♥', 'Pacientes', patients.length, 'Contas cadastradas')}${statCard('✚', 'Profissionais de saúde', professionals.length, 'Acessos de equipe')}${statCard('▣', 'Solicitações pendentes', pending.length, `${appointments.length} agendamentos no total`)}</div><section class="panel"><div class="panel-head"><h2>Chamados de emergência recentes</h2><span class="badge">${chamados.length}</span></div>${emergencyTable(chamados.slice(0, 6))}</section><section class="panel"><div class="panel-head"><h2>Solicitações recentes</h2><button class="btn secondary small" data-go="appointments">Gerenciar agenda</button></div>${appointmentTable(appointments.slice(0, 6), 'admin')}</section><section class="panel"><div class="panel-head"><h2>Usuários recentes</h2><button class="btn secondary small" data-go="users">Gerenciar acessos</button></div>${users.length ? `<div class="table-wrap"><table><thead><tr><th>Nome</th><th>Usuário</th><th>Perfil</th><th>Acesso</th></tr></thead><tbody>${users.slice(0, 8).map(item => `<tr><td>${esc(item.nome)}</td><td>${esc(item.usuario)}</td><td>${statusBadge(roleLabels[item.tipo] || item.tipo)}</td><td>${item.ativo ? statusBadge('Ativo') : statusBadge('Desativado')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhuma conta encontrada.</div>'}</section>`;
  }

  async function usersView() {
    const users = await api('/usuarios');
    return `${heading('GESTÃO DE ACESSOS', 'Usuários cadastrados', 'Consulte os perfis e controle o acesso. O cadastro público não cria contas profissionais.')}<section class="panel"><div class="panel-head"><h2>Contas</h2><span class="badge">${users.length}</span></div>${users.length ? `<div class="table-wrap"><table><thead><tr><th>Nome</th><th>Usuário / e-mail</th><th>Perfil</th><th>Especialidade</th><th>Estado</th><th>Ação</th></tr></thead><tbody>${users.map(item => `<tr><td>${esc(item.nome)}</td><td>${esc(item.usuario)}<div class="record-meta">${esc(item.email)}</div></td><td>${statusBadge(roleLabels[item.tipo] || item.tipo)}</td><td>${esc(item.especialidade || '—')}</td><td>${item.ativo ? statusBadge('Ativo') : statusBadge('Desativado')}</td><td>${staffRowActions(item)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Nenhuma conta encontrada.</div>'}</section><section class="panel"><div class="panel-head"><h2>Criar acesso de equipe</h2></div><p class="help">Crie um acesso profissional somente após validar a identidade e a autorização institucional. A senha inicial não é exibida após salvar.</p><form id="staffForm" class="form-grid"><div class="field"><label for="staffName">Nome completo</label><input id="staffName" required maxlength="120"></div><div class="field"><label for="staffUser">Nome de usuário</label><input id="staffUser" required minlength="3" maxlength="48" pattern="[A-Za-z0-9._-]{3,48}"></div><div class="field"><label for="staffEmail">E-mail</label><input id="staffEmail" type="email" required maxlength="254"></div><div class="field"><label for="staffPass">Senha inicial (mínimo 12 caracteres)</label><input id="staffPass" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></div><div class="field"><label for="staffRole">Perfil</label><select id="staffRole"><option value="medico">Profissional de saúde</option><option value="administrador">Administrador</option></select></div><div class="field"><label for="staffSpecialty">Especialidade ou equipe</label><input id="staffSpecialty" maxlength="100" placeholder="Ex.: Clínica geral"></div><div class="field"><label for="staffCrm">Registro profissional (opcional)</label><input id="staffCrm" maxlength="30" placeholder="Conforme validação institucional"></div><div class="form-actions"><button class="btn" type="submit">Criar acesso</button></div></form></section>`;
  }

  async function appointmentsAdminView() {
    const rows = await api('/agendamentos');
    return `${heading('GESTÃO DA AGENDA', 'Agendamentos', 'Consulte e atualize o status das solicitações compartilhadas com pacientes e equipe.')}<section class="panel"><div class="panel-head"><h2>Todas as solicitações</h2><button class="btn secondary small" data-reload>Atualizar</button></div><div class="toolbar"><input data-filter placeholder="Buscar por paciente, unidade ou especialidade" aria-label="Filtrar agendamentos"></div>${appointmentTable(rows, 'admin')}</section>`;
  }

  async function feedbacksView() {
    const rows = await api('/pesquisas');
    return `${heading('MELHORIA CONTÍNUA', 'Feedbacks do projeto', 'Opiniões registradas na pesquisa de satisfação.')}${rows.length ? `<div class="stack">${rows.map(item => `<article class="panel"><div class="panel-head"><h2>${esc(item.nome || 'Anônimo')}</h2><span class="record-meta">${date(item.criado_em, true)}</span></div><h3>Pontos positivos</h3><p>${esc(item.positivo)}</p><h3>Dificuldades</h3><p>${esc(item.negativo)}</p>${item.sugestoes ? `<h3>Sugestões</h3><p>${esc(item.sugestoes)}</p>` : ''}</article>`).join('')}</div>` : '<section class="panel empty">Ainda não há feedbacks registrados. <a href="/feedback">Abrir a pesquisa pública</a></section>'}`;
  }

  function bindForms() {
    const content = document.getElementById('content');
    const medCalendar = getMedCalendar();

    const dayPicker = content.querySelector('#medDayPicker');
    if (dayPicker) dayPicker.addEventListener('change', async () => {
      if (dayPicker.value) {
        medSelectedDate = dayPicker.value;
        await renderView('medications');
      }
    });

    const medForm = content.querySelector('#medForm');
    if (medForm && medCalendar && user) medForm.addEventListener('submit', async event => {
      event.preventDefault();
      const name = content.querySelector('#medName').value.trim();
      const dose = content.querySelector('#medDose').value.trim() || 'Conforme a receita';
      const pendingTimeInput = content.querySelector('#medTimeInput')?.value;
      const pendingNormalized = pendingTimeInput && typeof medCalendar.normalizeTime === 'function'
        ? medCalendar.normalizeTime(pendingTimeInput)
        : null;
      const times = [...new Set([...medDraftTimes, ...(pendingNormalized ? [pendingNormalized] : [])])].sort();
      const startDate = content.querySelector('#medStartDate').value;
      const endDate = content.querySelector('#medEndDate').value;
      const notes = content.querySelector('#medNotes')?.value.trim() || '';

      if (!name || !times.length) {
        flash('Informe o nome do medicamento e adicione pelo menos um horário.', true);
        return;
      }
      if (endDate && startDate && endDate < startDate) {
        flash('A data de fim do plano não pode ser anterior ao início.', true);
        return;
      }

      const snap = medCalendar.readSnapshot(localStorage, user.id);
      const updated = typeof medCalendar.addMedication === 'function'
        ? medCalendar.addMedication(snap, { name, dose, times, startDate, endDate, notes })
        : {
            ...snap,
            items: [...(snap.items || []), {
              id: `med_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              name,
              dose,
              times,
              startDate,
              endDate,
              notes
            }]
          };
      medCalendar.writeSnapshot(localStorage, user.id, updated);
      medDraftTimes = [];
      flash('Medicamento adicionado à agenda.');
      await renderView('medications');
    });

    const metricForm = content.querySelector('#metricForm');
    if (metricForm) metricForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = metricForm.querySelector('button[type="submit"]'); button.disabled = true;
      try {
        await api('/metricas', { method: 'POST', body: {
          pressao: content.querySelector('#pressao').value,
          batimento: Number(content.querySelector('#batimento').value),
          status: content.querySelector('#status').value,
          observacoes: content.querySelector('#observacoes').value
        } });
        flash('Aferição registrada no seu histórico.'); await renderView('metrics');
      } catch (error) { flash(error.message, true); button.disabled = false; }
    });
    const appointmentForm = content.querySelector('#appointmentForm');
    if (appointmentForm) appointmentForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = appointmentForm.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = 'Enviando…';
      try {
        await api('/agendamentos', { method: 'POST', body: {
          especialidade: content.querySelector('#especialidade').value.trim(),
          medico: content.querySelector('#medico').value.trim(),
          data: content.querySelector('#data').value,
          horario: content.querySelector('#horario').value,
          hospital: content.querySelector('#hospital').value
        } });
        flash('Solicitação enviada. Aguarde a confirmação da unidade.'); await renderView('appointments');
      } catch (error) { flash(error.message, true); button.disabled = false; button.textContent = 'Enviar solicitação'; }
    });
    const profileForm = content.querySelector('#profileForm');
    if (profileForm) profileForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = profileForm.querySelector('button[type="submit"]'); button.disabled = true;
      try {
        user = await api('/me', { method: 'PATCH', body: {
          nome: content.querySelector('#profileName').value.trim(),
          email: content.querySelector('#profileEmail').value.trim(),
          cpf: content.querySelector('#profileCpf').value.trim(),
          sus: content.querySelector('#profileSus').value.trim()
        } });
        flash('Dados atualizados com sucesso.');
        const nameEl = document.getElementById('userName');
        if (nameEl) nameEl.textContent = user.nome || user.usuario;
        const avatarEl = document.getElementById('avatar');
        if (avatarEl) avatarEl.textContent = (user.nome || 'U').trim().slice(0, 1).toUpperCase();
      } catch (error) { flash(error.message, true); }
      finally { button.disabled = false; }
    });
    const staffForm = content.querySelector('#staffForm');
    if (staffForm) staffForm.addEventListener('submit', async event => {
      event.preventDefault();
      const button = staffForm.querySelector('button[type="submit"]'); button.disabled = true; button.textContent = 'Criando…';
      try {
        await api('/usuarios/equipe', { method: 'POST', body: {
          nome: content.querySelector('#staffName').value.trim(),
          usuario: content.querySelector('#staffUser').value.trim(),
          email: content.querySelector('#staffEmail').value.trim(),
          senha: content.querySelector('#staffPass').value,
          tipo: content.querySelector('#staffRole').value,
          especialidade: content.querySelector('#staffSpecialty').value.trim(),
          crm: content.querySelector('#staffCrm').value.trim()
        } });
        flash('Acesso de equipe criado com sucesso.'); await renderView('users');
      } catch (error) { flash(error.message, true); button.disabled = false; button.textContent = 'Criar acesso'; }
    });
  }

  async function renderView(view) {
    currentView = view;
    const content = document.getElementById('content');
    content.innerHTML = '<div class="empty">Carregando…</div>';
    try {
      if (role === 'paciente') {
        if (view === 'home') content.innerHTML = await patientHome();
        else if (view === 'emergency') content.innerHTML = emergencyView();
        else if (view === 'metrics') content.innerHTML = await metricsView();
        else if (view === 'medications') content.innerHTML = medicationsView();
        else if (view === 'appointments') content.innerHTML = await appointmentsView();
        else if (view === 'history') content.innerHTML = await historyView();
        else if (view === 'profile') content.innerHTML = await profileView();
      } else if (role === 'medico') {
        if (view === 'care') content.innerHTML = await careView();
        else if (view === 'metrics') content.innerHTML = await metricsView(true);
      } else if (role === 'administrador') {
        if (view === 'admin') content.innerHTML = await adminHome();
        else if (view === 'users') content.innerHTML = await usersView();
        else if (view === 'appointments') content.innerHTML = await appointmentsAdminView();
        else if (view === 'feedbacks') content.innerHTML = await feedbacksView();
      }
      bindForms();
    } catch (error) {
      content.innerHTML = `<div class="panel empty"><h2>Não foi possível carregar esta seção.</h2><p class="record-meta">${esc(error.message)}</p><button class="btn secondary" data-reload>Tentar novamente</button></div>`;
    }
  }

  async function init() {
    if (!token()) { location.replace('/login'); return; }
    try {
      user = await api('/me');
      role = user.tipo;
      if (!roleLabels[role]) { location.replace('/login'); return; }
      const path = location.pathname;
      if (path === '/portal/paciente' && role !== 'paciente') { location.replace(destinations[role]); return; }
      if (path === '/portal/profissional' && role !== 'medico') { location.replace(destinations[role]); return; }
      if (path === '/portal/administracao' && role !== 'administrador') { location.replace(destinations[role]); return; }
      shell();
      let initialView = 'home';
      if (role === 'medico') initialView = 'care';
      if (role === 'administrador') initialView = 'admin';
      await renderView(initialView);
    } catch {
      localStorage.removeItem('pulse_token');
      location.replace('/login');
    }
  }

  init();
})();