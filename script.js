/* =====================================================
   SMART STUDY TIMER — script.js
   ===================================================== */

'use strict';

// =====================================================
// STATE
// =====================================================
const STATE = {
  // Timer
  mode: 'study',      // 'study' | 'short' | 'long'
  running: false,
  remaining: 25 * 60, // seconds
  totalSeconds: 25 * 60,
  sessionCount: 0,
  intervalId: null,
  sessionInProgress: false,

  // Durations (seconds)
  durations: { study: 25 * 60, short: 5 * 60, long: 15 * 60 },

  // Data
  subjects: [],
  tasks: [],
  sessions: [],

  // UI
  currentView: 'timer',
  editingSubjectId: null,
  editingTaskId: null,
  pendingDeleteCb: null,
  selectedColor: '#F59E0B',
  selectedIcon: 'fa-solid fa-book',
  selectedPriority: 'medium',
  taskFilter: 'all',
};

// =====================================================
// STORAGE
// =====================================================
const Storage = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v !== null ? JSON.parse(v) : fallback;
    } catch { return fallback; }
  },
  set(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  },
  load() {
    STATE.subjects = Storage.get('sst_subjects', []);
    STATE.tasks    = Storage.get('sst_tasks', []);
    STATE.sessions = Storage.get('sst_sessions', []);
    const theme = Storage.get('sst_theme', 'dark');
    document.documentElement.setAttribute('data-theme', theme);
    updateThemeUI(theme);
  },
  save() {
    Storage.set('sst_subjects', STATE.subjects);
    Storage.set('sst_tasks',    STATE.tasks);
    Storage.set('sst_sessions', STATE.sessions);
  },
};

// =====================================================
// HELPERS
// =====================================================
function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function fmt(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}

function fmtMinutes(min) {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function dayOfWeek(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  return d.toISOString().slice(0, 10);
}

function weekdayLabel(offset) {
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const d = new Date();
  d.setDate(d.getDate() - offset);
  return days[d.getDay()];
}

// =====================================================
// SOUND (Web Audio API beep)
// =====================================================
function playBeep(freq = 880, dur = 0.4, vol = 0.3) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.start();
    osc.stop(ctx.currentTime + dur);
    setTimeout(() => ctx.close(), (dur + 0.1) * 1000);
  } catch {}
}

function playSessionEnd() {
  [880, 1100, 1320].forEach((f, i) => setTimeout(() => playBeep(f, 0.5, 0.25), i * 220));
}

function playBreakEnd() {
  [660, 550, 440].forEach((f, i) => setTimeout(() => playBeep(f, 0.5, 0.2), i * 180));
}

// =====================================================
// TOAST
// =====================================================
let _toastTimer;
function toast(msg, type = 'success') {
  const icons = { success: 'fa-circle-check', warning: 'fa-triangle-exclamation', error: 'fa-circle-xmark' };
  const t = document.getElementById('toast');
  t.innerHTML = `<i class="fa-solid ${icons[type]} toast-icon"></i> ${msg}`;
  t.className = `toast ${type} show`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { t.classList.remove('show'); }, 2800);
}

// =====================================================
// NAVIGATION
// =====================================================
function navigate(view) {
  if (STATE.currentView === view) return;
  STATE.currentView = view;

  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.view === view);
  });

  document.querySelectorAll('.view').forEach(el => {
    el.classList.toggle('active', el.id === `view-${view}`);
  });

  const titles = { timer: 'Pomodoro Timer', subjects: 'My Subjects', tasks: 'Task Manager', stats: 'Statistics' };
  document.getElementById('viewTitle').textContent = titles[view] || '';

  if (view === 'stats') renderStats();
  if (view === 'tasks') renderTasks();
  if (view === 'timer') renderQuickTasks();

  // Close mobile sidebar
  closeMobileSidebar();
}

// =====================================================
// SIDEBAR / THEME
// =====================================================
function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('mobile-open');
  document.querySelector('.sidebar-backdrop').classList.remove('show');
}

function updateThemeUI(theme) {
  const icon = theme === 'dark' ? 'fa-moon' : 'fa-sun';
  const label = theme === 'dark' ? 'Dark Mode' : 'Light Mode';
  document.querySelectorAll('.theme-toggle .theme-icon').forEach(el => {
    el.innerHTML = `<i class="fa-solid ${icon}"></i>`;
  });
  document.querySelectorAll('.theme-toggle .theme-label').forEach(el => {
    el.textContent = label;
  });
  document.querySelectorAll('.theme-toggle-mobile i').forEach(el => {
    el.className = `fa-solid ${icon}`;
  });
}

// =====================================================
// TIMER
// =====================================================
function setMode(mode) {
  if (STATE.running) stopTimer();
  STATE.mode = mode;
  STATE.remaining = STATE.durations[mode];
  STATE.totalSeconds = STATE.durations[mode];
  STATE.sessionInProgress = false;

  document.querySelectorAll('.mode-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });

  const isBreak = mode !== 'study';
  document.getElementById('timerDisplay').textContent = fmt(STATE.remaining);
  document.getElementById('timerLabel').textContent = isBreak ? 'Break Time' : 'Focus Time';
  document.getElementById('startBtn').classList.toggle('break-mode', isBreak);

  const ring = document.getElementById('progressRing');
  ring.classList.toggle('break', isBreak);
  ring.style.strokeDashoffset = '0';

  resetStartIcon();
  updateRing(1);
}

function startTimer() {
  if (STATE.running) return;
  STATE.running = true;
  STATE.sessionInProgress = true;
  document.getElementById('startIcon').className = 'fa-solid fa-pause';
  STATE.intervalId = setInterval(tick, 1000);
}

function pauseTimer() {
  if (!STATE.running) return;
  STATE.running = false;
  clearInterval(STATE.intervalId);
  document.getElementById('startIcon').className = 'fa-solid fa-play';
}

function resetTimer() {
  pauseTimer();
  STATE.remaining = STATE.durations[STATE.mode];
  STATE.sessionInProgress = false;
  document.getElementById('timerDisplay').textContent = fmt(STATE.remaining);
  updateRing(1);
  resetStartIcon();
}

function skipTimer() {
  pauseTimer();
  if (STATE.mode === 'study' && STATE.sessionInProgress) {
    recordSession(false);
  }
  const next = STATE.mode === 'study' ? 'short' : 'study';
  setMode(next);
}

function resetStartIcon() {
  document.getElementById('startIcon').className = 'fa-solid fa-play';
}

function tick() {
  STATE.remaining--;
  document.getElementById('timerDisplay').textContent = fmt(STATE.remaining);
  updateRing(STATE.remaining / STATE.totalSeconds);

  if (STATE.remaining <= 0) {
    onTimerEnd();
  }
}

function onTimerEnd() {
  pauseTimer();
  STATE.remaining = 0;

  if (STATE.mode === 'study') {
    playSessionEnd();
    recordSession(true);
    STATE.sessionCount = (STATE.sessionCount % 4) + 1;
    updateSessionDots();
    toast('🎉 Study session complete! Time for a break.', 'success');
    setTimeout(() => setMode(STATE.sessionCount % 4 === 0 ? 'long' : 'short'), 600);
  } else {
    playBreakEnd();
    toast('Break over! Ready to focus again?', 'warning');
    setTimeout(() => setMode('study'), 600);
  }
}

function recordSession(completed) {
  if (!STATE.sessionInProgress) return;
  const subjectId = document.getElementById('activeSubjectSelect').value;
  const minutes = Math.round((STATE.durations['study'] - STATE.remaining) / 60);
  if (minutes < 1) return;

  const session = {
    id: uid(),
    date: today(),
    subjectId,
    minutes,
    completed,
    ts: Date.now(),
  };

  STATE.sessions.push(session);
  Storage.save();
  STATE.sessionInProgress = false;
  updateTodayStats();
}

function updateRing(fraction) {
  const circumference = 603.19;
  const offset = circumference * (1 - Math.max(0, Math.min(1, fraction)));
  document.getElementById('progressRing').style.strokeDashoffset = offset;
}

function updateSessionDots() {
  const dots = document.querySelectorAll('#sessionDots .dot');
  dots.forEach((d, i) => {
    d.classList.toggle('active', i < STATE.sessionCount);
  });
}

function updateTodayStats() {
  const t = today();
  const todaySess = STATE.sessions.filter(s => s.date === t);
  const completedToday = todaySess.filter(s => s.completed);
  const totalMin = todaySess.reduce((a, b) => a + b.minutes, 0);
  document.getElementById('todaySessions').textContent = completedToday.length;
  document.getElementById('todayMinutes').textContent = fmtMinutes(totalMin);
}

// =====================================================
// SUBJECTS
// =====================================================
function renderSubjects() {
  const grid = document.getElementById('subjectsGrid');
  const empty = document.getElementById('subjectsEmpty');

  // Clear existing cards (keep empty state)
  grid.querySelectorAll('.subject-card').forEach(el => el.remove());

  if (STATE.subjects.length === 0) {
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';

  STATE.subjects.forEach(s => {
    const taskCount = STATE.tasks.filter(t => t.subjectId === s.id).length;
    const doneCount = STATE.tasks.filter(t => t.subjectId === s.id && t.done).length;
    const sessMin = STATE.sessions
      .filter(ses => ses.subjectId === s.id)
      .reduce((a, b) => a + b.minutes, 0);

    const card = document.createElement('div');
    card.className = 'subject-card';
    card.style.setProperty('--subject-color', s.color);
    card.innerHTML = `
      <div class="subject-card-header">
        <div class="subject-card-icon" style="background:${s.color}">
          <i class="${s.icon}"></i>
        </div>
        <div class="subject-card-actions">
          <button class="btn-icon-sm" data-action="edit-subject" data-id="${s.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>
          <button class="btn-icon-sm danger" data-action="delete-subject" data-id="${s.id}" title="Delete"><i class="fa-solid fa-trash"></i></button>
        </div>
      </div>
      <div class="subject-card-name">${escHtml(s.name)}</div>
      <div class="subject-card-meta">
        <span><i class="fa-solid fa-list-check"></i> ${doneCount}/${taskCount} tasks</span>
        <span><i class="fa-solid fa-clock"></i> ${fmtMinutes(sessMin)}</span>
      </div>`;
    grid.appendChild(card);
  });

  syncSubjectSelects();
}

function syncSubjectSelects() {
  const selects = ['activeSubjectSelect', 'taskSubjectFilter', 'taskSubjectInput'];
  selects.forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const val = sel.value;
    const isFilter = id === 'taskSubjectFilter';

    const firstOpt = isFilter
      ? `<option value="">All Subjects</option>`
      : `<option value="">${id === 'activeSubjectSelect' ? '— Select a subject —' : 'No subject'}</option>`;

    sel.innerHTML = firstOpt + STATE.subjects.map(s =>
      `<option value="${s.id}">${escHtml(s.name)}</option>`
    ).join('');

    // Restore value if still valid
    if (STATE.subjects.find(s => s.id === val)) sel.value = val;
  });
}

function openSubjectModal(subjectId = null) {
  STATE.editingSubjectId = subjectId;
  const title = document.getElementById('subjectModalTitle');
  const nameInput = document.getElementById('subjectNameInput');

  if (subjectId) {
    const s = STATE.subjects.find(s => s.id === subjectId);
    title.textContent = 'Edit Subject';
    nameInput.value = s.name;
    STATE.selectedColor = s.color;
    STATE.selectedIcon = s.icon;
  } else {
    title.textContent = 'Add Subject';
    nameInput.value = '';
    STATE.selectedColor = '#F59E0B';
    STATE.selectedIcon = 'fa-solid fa-book';
  }

  // Sync color swatches
  document.querySelectorAll('#colorPicker .color-swatch').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.color === STATE.selectedColor);
  });
  document.querySelectorAll('#iconPicker .icon-swatch').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.icon === STATE.selectedIcon);
  });

  openModal('subjectModal');
  setTimeout(() => nameInput.focus(), 50);
}

function saveSubject() {
  const name = document.getElementById('subjectNameInput').value.trim();
  if (!name) { toast('Please enter a subject name.', 'warning'); return; }

  if (STATE.editingSubjectId) {
    const s = STATE.subjects.find(s => s.id === STATE.editingSubjectId);
    s.name = name;
    s.color = STATE.selectedColor;
    s.icon = STATE.selectedIcon;
    toast('Subject updated!', 'success');
  } else {
    STATE.subjects.push({
      id: uid(), name, color: STATE.selectedColor, icon: STATE.selectedIcon
    });
    toast('Subject added!', 'success');
  }

  Storage.save();
  closeModal('subjectModal');
  renderSubjects();
}

function deleteSubject(id) {
  const s = STATE.subjects.find(s => s.id === id);
  openDeleteModal(`Delete subject "${s.name}"? All associated tasks will also be removed.`, () => {
    STATE.subjects = STATE.subjects.filter(s => s.id !== id);
    STATE.tasks = STATE.tasks.filter(t => t.subjectId !== id);
    Storage.save();
    renderSubjects();
    renderTasks();
    toast('Subject deleted.', 'warning');
  });
}

// =====================================================
// TASKS
// =====================================================
function renderTasks() {
  const list = document.getElementById('tasksList');
  const empty = document.getElementById('tasksEmpty');
  list.querySelectorAll('.task-item').forEach(el => el.remove());

  const filterSubject = document.getElementById('taskSubjectFilter').value;
  let tasks = [...STATE.tasks];

  if (filterSubject) tasks = tasks.filter(t => t.subjectId === filterSubject);
  if (STATE.taskFilter === 'pending') tasks = tasks.filter(t => !t.done);
  if (STATE.taskFilter === 'done') tasks = tasks.filter(t => t.done);

  // Sort: pending first, then by priority
  const pri = { high: 0, medium: 1, low: 2 };
  tasks.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return (pri[a.priority] || 1) - (pri[b.priority] || 1);
  });

  if (tasks.length === 0) {
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';

  tasks.forEach(task => {
    const subject = STATE.subjects.find(s => s.id === task.subjectId);
    const item = document.createElement('div');
    item.className = `task-item${task.done ? ' done' : ''}`;
    item.dataset.id = task.id;

    const subjectBadge = subject
      ? `<span class="task-subject-badge" style="color:${subject.color};border-color:${subject.color}30;background:${subject.color}12">
           <span style="width:6px;height:6px;border-radius:50%;background:${subject.color};display:inline-block;"></span>
           ${escHtml(subject.name)}
         </span>`
      : '';

    item.innerHTML = `
      <div class="task-checkbox ${task.done ? 'checked' : ''}" data-action="toggle-task" data-id="${task.id}">
        ${task.done ? '<i class="fa-solid fa-check"></i>' : ''}
      </div>
      <div class="task-info">
        <div class="task-title">${escHtml(task.title)}</div>
        <div class="task-meta">
          ${subjectBadge}
          <span class="priority-badge ${task.priority}">${task.priority}</span>
        </div>
      </div>
      <div class="task-actions">
        <button class="btn-icon-sm" data-action="edit-task" data-id="${task.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>
        <button class="btn-icon-sm danger" data-action="delete-task" data-id="${task.id}" title="Delete"><i class="fa-solid fa-trash"></i></button>
      </div>`;
    list.appendChild(item);
  });
}

function renderQuickTasks() {
  const list = document.getElementById('quickTasksList');
  const pending = STATE.tasks.filter(t => !t.done).slice(0, 5);
  list.innerHTML = '';

  if (pending.length === 0) {
    list.innerHTML = '<li class="empty-state-small">No pending tasks</li>';
    return;
  }

  pending.forEach(task => {
    const subj = STATE.subjects.find(s => s.id === task.subjectId);
    const li = document.createElement('li');
    li.className = 'quick-task-item';
    li.innerHTML = `
      <span class="subject-dot" style="background:${subj ? subj.color : 'var(--text-3)'}"></span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(task.title)}</span>`;
    list.appendChild(li);
  });
}

function openTaskModal(taskId = null) {
  STATE.editingTaskId = taskId;
  const title = document.getElementById('taskModalTitle');
  const titleInput = document.getElementById('taskTitleInput');
  const subjectInput = document.getElementById('taskSubjectInput');

  syncSubjectSelects();

  if (taskId) {
    const t = STATE.tasks.find(t => t.id === taskId);
    title.textContent = 'Edit Task';
    titleInput.value = t.title;
    subjectInput.value = t.subjectId || '';
    STATE.selectedPriority = t.priority;
  } else {
    title.textContent = 'Add Task';
    titleInput.value = '';
    subjectInput.value = document.getElementById('taskSubjectFilter').value || '';
    STATE.selectedPriority = 'medium';
  }

  document.querySelectorAll('#prioritySelector .priority-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.priority === STATE.selectedPriority);
  });

  openModal('taskModal');
  setTimeout(() => titleInput.focus(), 50);
}

function saveTask() {
  const title = document.getElementById('taskTitleInput').value.trim();
  if (!title) { toast('Please enter a task title.', 'warning'); return; }

  const subjectId = document.getElementById('taskSubjectInput').value;

  if (STATE.editingTaskId) {
    const t = STATE.tasks.find(t => t.id === STATE.editingTaskId);
    t.title = title;
    t.subjectId = subjectId;
    t.priority = STATE.selectedPriority;
    toast('Task updated!', 'success');
  } else {
    STATE.tasks.push({
      id: uid(), title, subjectId, priority: STATE.selectedPriority, done: false, created: Date.now()
    });
    toast('Task added!', 'success');
  }

  Storage.save();
  closeModal('taskModal');
  renderTasks();
  renderQuickTasks();
  renderSubjects();
}

function toggleTask(id) {
  const t = STATE.tasks.find(t => t.id === id);
  if (!t) return;
  t.done = !t.done;
  Storage.save();
  renderTasks();
  renderQuickTasks();
  renderSubjects();
}

function deleteTask(id) {
  const t = STATE.tasks.find(t => t.id === id);
  openDeleteModal(`Delete task "${t.title}"?`, () => {
    STATE.tasks = STATE.tasks.filter(t => t.id !== id);
    Storage.save();
    renderTasks();
    renderQuickTasks();
    renderSubjects();
    toast('Task deleted.', 'warning');
  });
}

// =====================================================
// STATS
// =====================================================
function renderStats() {
  const totalMin = STATE.sessions.reduce((a, b) => a + b.minutes, 0);
  const totalH = Math.floor(totalMin / 60);
  const totalM = totalMin % 60;
  document.getElementById('statTotalTime').textContent = `${totalH}h ${totalM}m`;
  document.getElementById('statSessions').textContent = STATE.sessions.filter(s => s.completed).length;
  document.getElementById('statTasksDone').textContent = STATE.tasks.filter(t => t.done).length;

  // Most studied
  const bySubject = {};
  STATE.sessions.forEach(s => {
    if (s.subjectId) bySubject[s.subjectId] = (bySubject[s.subjectId] || 0) + s.minutes;
  });
  const topId = Object.keys(bySubject).sort((a, b) => bySubject[b] - bySubject[a])[0];
  const topSubj = topId ? STATE.subjects.find(s => s.id === topId) : null;
  document.getElementById('statTopSubject').textContent = topSubj ? topSubj.name : '—';

  // Bar Chart
  renderBarChart(bySubject);

  // Weekly
  renderWeeklyBars();
}

function renderBarChart(bySubject) {
  const chart = document.getElementById('barChart');
  const empty = document.getElementById('chartEmpty');
  chart.querySelectorAll('.chart-row').forEach(el => el.remove());

  const entries = Object.entries(bySubject).sort((a, b) => b[1] - a[1]).slice(0, 8);

  if (entries.length === 0) {
    empty.style.display = '';
    return;
  }
  empty.style.display = 'none';

  const max = Math.max(...entries.map(e => e[1]));

  entries.forEach(([subjectId, minutes]) => {
    const s = STATE.subjects.find(s => s.id === subjectId);
    const name = s ? s.name : 'Unknown';
    const color = s ? s.color : 'var(--amber)';
    const pct = max > 0 ? Math.round((minutes / max) * 100) : 0;

    const row = document.createElement('div');
    row.className = 'chart-row';
    row.innerHTML = `
      <div class="chart-label">${escHtml(name)}</div>
      <div class="chart-bar-wrap">
        <div class="chart-bar-fill" style="width:${pct}%;background:${color}"></div>
      </div>
      <div class="chart-val">${fmtMinutes(minutes)}</div>`;
    chart.appendChild(row);
  });
}

function renderWeeklyBars() {
  const container = document.getElementById('weeklyBars');
  container.innerHTML = '';

  const days = [6, 5, 4, 3, 2, 1, 0]; // oldest to newest
  const mins = days.map(offset => {
    const d = dayOfWeek(offset);
    return STATE.sessions.filter(s => s.date === d).reduce((a, b) => a + b.minutes, 0);
  });
  const maxMin = Math.max(...mins, 1);

  days.forEach((offset, i) => {
    const isToday = offset === 0;
    const heightPct = Math.round((mins[i] / maxMin) * 100);
    const wrap = document.createElement('div');
    wrap.className = 'weekly-bar-wrap';
    wrap.innerHTML = `
      <div class="weekly-bar-inner${isToday ? ' today' : ''}" style="height:${Math.max(heightPct, 2)}%"></div>
      <div class="weekly-label">${weekdayLabel(offset)}</div>`;
    container.appendChild(wrap);
  });
}

// =====================================================
// MODALS
// =====================================================
function openModal(id) {
  const overlay = document.getElementById('modalOverlay');
  overlay.querySelectorAll('.modal').forEach(m => m.classList.remove('shown'));
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('shown');
  overlay.classList.add('open');
}

function closeModal(id) {
  const overlay = document.getElementById('modalOverlay');
  const modal = document.getElementById(id);
  if (modal) modal.classList.remove('shown');

  const anyShown = overlay.querySelector('.modal.shown');
  if (!anyShown) overlay.classList.remove('open');
}

function openDeleteModal(message, cb) {
  document.getElementById('deleteMessage').textContent = message;
  STATE.pendingDeleteCb = cb;
  openModal('deleteModal');
}

// =====================================================
// SECURITY
// =====================================================
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// =====================================================
// EVENT DELEGATION
// =====================================================
function initEvents() {
  // Nav items
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => navigate(btn.dataset.view));
  });

  // Sidebar toggle (desktop collapse)
  document.getElementById('sidebarToggle').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('collapsed');
  });

  // Mobile menu
  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('mobile-open');
    document.querySelector('.sidebar-backdrop').classList.add('show');
  });

  document.querySelector('.sidebar-backdrop').addEventListener('click', closeMobileSidebar);

  // Theme toggles
  document.querySelectorAll('.theme-toggle, .theme-toggle-mobile').forEach(btn => {
    btn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      Storage.set('sst_theme', next);
      updateThemeUI(next);
    });
  });

  // Timer controls
  document.getElementById('startBtn').addEventListener('click', () => {
    STATE.running ? pauseTimer() : startTimer();
  });
  document.getElementById('resetBtn').addEventListener('click', resetTimer);
  document.getElementById('skipBtn').addEventListener('click', skipTimer);

  document.querySelectorAll('.mode-tab').forEach(btn => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });

  // Add Subject
  document.getElementById('addSubjectBtn').addEventListener('click', () => openSubjectModal());

  // Add Task
  document.getElementById('addTaskBtn').addEventListener('click', () => openTaskModal());

  // Save buttons
  document.getElementById('saveSubjectBtn').addEventListener('click', saveSubject);
  document.getElementById('saveTaskBtn').addEventListener('click', saveTask);

  // Delete confirm
  document.getElementById('confirmDeleteBtn').addEventListener('click', () => {
    if (STATE.pendingDeleteCb) {
      STATE.pendingDeleteCb();
      STATE.pendingDeleteCb = null;
    }
    closeModal('deleteModal');
  });

  // Modal close buttons
  document.querySelectorAll('.modal-close, .btn-secondary').forEach(btn => {
    btn.addEventListener('click', () => {
      const mid = btn.dataset.modal;
      if (mid) closeModal(mid);
    });
  });

  // Overlay click to close
  document.getElementById('modalOverlay').addEventListener('click', e => {
    if (e.target === e.currentTarget) {
      document.querySelectorAll('.modal.shown').forEach(m => closeModal(m.id));
    }
  });

  // Color picker
  document.getElementById('colorPicker').addEventListener('click', e => {
    const swatch = e.target.closest('.color-swatch');
    if (!swatch) return;
    STATE.selectedColor = swatch.dataset.color;
    document.querySelectorAll('#colorPicker .color-swatch').forEach(s => {
      s.classList.toggle('active', s === swatch);
    });
  });

  // Icon picker
  document.getElementById('iconPicker').addEventListener('click', e => {
    const swatch = e.target.closest('.icon-swatch');
    if (!swatch) return;
    STATE.selectedIcon = swatch.dataset.icon;
    document.querySelectorAll('#iconPicker .icon-swatch').forEach(s => {
      s.classList.toggle('active', s === swatch);
    });
  });

  // Priority selector
  document.getElementById('prioritySelector').addEventListener('click', e => {
    const btn = e.target.closest('.priority-btn');
    if (!btn) return;
    STATE.selectedPriority = btn.dataset.priority;
    document.querySelectorAll('#prioritySelector .priority-btn').forEach(b => {
      b.classList.toggle('active', b === btn);
    });
  });

  // Task filter tabs
  document.querySelectorAll('.filter-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      STATE.taskFilter = btn.dataset.filter;
      document.querySelectorAll('.filter-tab').forEach(b => b.classList.toggle('active', b === btn));
      renderTasks();
    });
  });

  // Task subject filter
  document.getElementById('taskSubjectFilter').addEventListener('change', renderTasks);

  // Subjects grid — delegated
  document.getElementById('subjectsGrid').addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === 'edit-subject') openSubjectModal(id);
    if (action === 'delete-subject') deleteSubject(id);
  });

  // Tasks list — delegated
  document.getElementById('tasksList').addEventListener('click', e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === 'toggle-task') toggleTask(id);
    if (action === 'edit-task') openTaskModal(id);
    if (action === 'delete-task') deleteTask(id);
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', e => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      STATE.running ? pauseTimer() : startTimer();
    }
    if (e.key === 'r' || e.key === 'R') resetTimer();
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal.shown').forEach(m => closeModal(m.id));
    }
  });

  // Enter key in modals
  document.getElementById('subjectNameInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') saveSubject();
  });
  document.getElementById('taskTitleInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') saveTask();
  });
}

// =====================================================
// INIT
// =====================================================
function init() {
  // Create sidebar backdrop
  const backdrop = document.createElement('div');
  backdrop.className = 'sidebar-backdrop';
  document.body.appendChild(backdrop);

  Storage.load();
  initEvents();
  renderSubjects();
  renderTasks();
  renderQuickTasks();
  updateTodayStats();
  updateRing(1);
  updateSessionDots();

  // Animate weekly bars
  setTimeout(renderWeeklyBars, 200);
}

document.addEventListener('DOMContentLoaded', init);
