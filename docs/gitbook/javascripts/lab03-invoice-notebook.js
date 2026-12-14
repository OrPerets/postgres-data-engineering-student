(() => {
  'use strict';

  if (!document.querySelector('.invoice-notebook') || !document.currentScript) return;
  const workerUrl = new URL('lab03-invoice-worker.js', document.currentScript.src);
  workerUrl.search = new URL(document.currentScript.src).search;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(label, className) {
    const control = element('button', className, label);
    control.type = 'button';
    return control;
  }

  const sidebar = document.querySelector('.md-sidebar--primary');
  const navigation = sidebar?.querySelector('.md-nav--primary');
  const tree = element('div', 'invoice-db-tree', 'Opening database…');
  if (navigation) {
    const menu = element('details', 'invoice-sidebar-group');
    navigation.before(menu);
    menu.append(element('summary', '', 'Menu'), navigation);
    const db = element('details', 'invoice-sidebar-group');
    db.open = true;
    db.append(element('summary', '', 'DB'), tree);
    menu.after(db);
  }
  let previousCatalog;
  function renderCatalog(rows) {
    const snapshot = JSON.stringify(rows);
    if (snapshot === previousCatalog) return;
    previousCatalog = snapshot;
    if (!rows) {
      tree.textContent = 'Database list unavailable. Run a cell to refresh.';
      return;
    }
    const closed = new Set([...tree.querySelectorAll('details:not([open])')].map(node => node.dataset.schema));
    const schemas = new Map();
    for (const row of rows) {
      let group = schemas.get(row.schema);
      if (!group) {
        group = element('details', 'invoice-db-schema');
        group.dataset.schema = row.schema;
        group.open = !closed.has(row.schema);
        group.append(element('summary', '', row.schema));
        schemas.set(row.schema, group);
      }
      if (row.name) {
        const item = element('div', 'invoice-db-object');
        item.append(element('span', '', row.name), element('small', '', row.kind));
        group.append(item);
      }
    }
    tree.replaceChildren(...schemas.values());
  }
  const headerTitle = document.querySelector('.md-header__title');
  if (sidebar && headerTitle) {
    sidebar.id = 'workshop-course-navigation';
    const toggle = button('Show navigation', 'invoice-nav-toggle');
    toggle.setAttribute('aria-controls', sidebar.id);
    headerTitle.before(toggle);
    const preference = 'shenkar-invoice-navigation-expanded';
    let expanded = true;
    try { expanded = localStorage.getItem(preference) !== 'false'; } catch {}

    function updateNavigation() {
      sidebar.classList.toggle('invoice-nav-collapsed', !expanded);
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = expanded ? 'Hide navigation' : 'Show navigation';
    }
    toggle.addEventListener('click', () => {
      expanded = !expanded;
      updateNavigation();
      try { localStorage.setItem(preference, String(expanded)); } catch {}
    });
    updateNavigation();
  }

  function readDrafts(key) {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    const saved = JSON.parse(raw);
    if (!Array.isArray(saved) || !saved.length || !saved.every(cell =>
      cell && typeof cell.title === 'string' && typeof cell.sql === 'string')) {
      throw new Error('Invalid notebook data');
    }
    return saved;
  }

  function loadCells(key, status) {
    try {
      const saved = readDrafts(key);
      if (saved) return saved;
    } catch {
      status.textContent = 'Could not load saved SQL cells.';
    }
    return [{title: 'SQL cell 1', sql: ''}];
  }

  const cells = [];
  let worker = null;
  let opening = null;
  let pending = null;
  let sequence = 0;
  let busy = false;

  function stopDatabase(message) {
    if (worker) worker.terminate();
    worker = null;
    renderCatalog(null);
    if (pending) {
      const request = pending;
      pending = null;
      clearTimeout(request.timer);
      request.reject(new Error(message));
    }
  }

  function request(action, sql) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timeoutMessage = action === 'init'
        ? 'The database took too long to start. Run the cell to try again.'
        : 'The query timed out. The next run starts with the original invoices.';
      const timer = setTimeout(() => stopDatabase(timeoutMessage), action === 'init' ? 90000 : 30000);
      pending = {id, resolve, reject, timer};
      worker.postMessage({id, action, sql});
    });
  }

  async function openDatabase() {
    worker = new Worker(workerUrl, {type: 'module'});
    worker.onmessage = event => {
      if (!pending || event.data.id !== pending.id) return;
      const request = pending;
      pending = null;
      clearTimeout(request.timer);
      renderCatalog(event.data.catalog);
      if (event.data.error) request.reject(new Error(event.data.error));
      else request.resolve(event.data);
    };
    worker.onerror = () => stopDatabase('The database stopped. Run the cell again to start with the original invoices.');
    try {
      const result = await request('init');
      if (!result.ready) throw new Error('Could not open the invoice database.');
    } catch (error) {
      stopDatabase();
      throw error;
    }
  }

  function ensureDatabase() {
    if (!opening && !worker) opening = openDatabase().finally(() => { opening = null; });
    return opening;
  }
  ensureDatabase().catch(() => renderCatalog(null));

  function quantity(n, singular) {
    return n + ' ' + singular + (n === 1 ? '' : 's');
  }

  function renderResults(output, results, title) {
    if (!Array.isArray(results)) throw new Error('The database returned an unreadable result.');
    output.replaceChildren();
    const summaries = [];
    results.forEach((result, index) => {
      const prefix = results.length > 1 ? 'Statement ' + (index + 1) + ' · ' : '';
      if (!result.fields.length) {
        const summary = Number.isInteger(result.affectedRows)
          ? quantity(result.affectedRows, 'row') + ' affected.' : 'Statement completed.';
        summaries.push(prefix + summary);
        if (results.length > 1) output.append(element('p', 'invoice-summary', prefix + summary));
        return;
      }
      const summary = result.truncated
        ? 'Showing ' + result.rows.length + ' of ' + quantity(result.rowCount, 'row') + '.'
        : quantity(result.rowCount, 'row') + ' returned.';
      summaries.push(prefix + summary);
      const viewport = element('div', 'invoice-table');
      viewport.tabIndex = 0;
      viewport.setAttribute('role', 'region');
      viewport.setAttribute('aria-label', prefix + 'Results for ' + title);
      const table = element('table');
      const header = table.createTHead().insertRow();
      result.fields.forEach(name => {
        const th = element('th', '', name);
        th.scope = 'col';
        header.append(th);
      });
      const body = table.createTBody();
      result.rows.forEach(row => {
        const tr = body.insertRow();
        row.forEach(value => {
          const td = tr.insertCell();
          if (value === null) {
            td.textContent = 'NULL';
            td.classList.add('invoice-null');
          } else if (typeof value === 'object') {
            td.append(element('pre', 'invoice-json', JSON.stringify(value, null, 2)));
          } else {
            td.textContent = String(value);
          }
        });
      });
      viewport.append(table);
      if (results.length > 1) output.append(element('p', 'invoice-summary', prefix + summary));
      output.append(viewport);
    });
    if (results.length > 1) return quantity(results.length, 'statement') + ' completed.';
    return summaries[0] || 'Statement completed.';
  }

  async function runCell(cell) {
    if (busy) return;
    const sql = cell.input.value.trim();
    cell.output.replaceChildren();
    cell.status.classList.remove('invoice-error');
    if (!sql) {
      cell.status.textContent = 'Write a SQL statement first.';
      cell.input.focus();
      return;
    }

    busy = true;
    cells.forEach(item => { item.run.disabled = true; });
    cell.stop.hidden = false;
    try {
      if (!worker || opening) {
        cell.status.textContent = 'Opening the invoice database…';
        await ensureDatabase();
      }
      cell.status.textContent = 'Running SQL…';
      const response = await request('run', sql);
      cell.status.textContent = renderResults(cell.output, response.results, cell.title);
    } catch (error) {
      cell.status.classList.add('invoice-error');
      cell.status.textContent = error.message || 'The database could not run this cell.';
    } finally {
      busy = false;
      cell.stop.hidden = true;
      cells.forEach(item => { item.run.disabled = false; });
    }
  }

  function appendCell(section, title, sql, save) {
    const number = section.cells.length + 1;
    const panel = element('section', 'invoice-cell');
    const label = element('label', 'invoice-label', title);
    const input = element('textarea');
    input.id = 'invoice-' + section.name + '-sql-' + number;
    label.htmlFor = input.id;
    panel.setAttribute('aria-label', title);
    input.rows = Math.max(4, Math.min(8, sql.split('\n').length));
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocomplete', 'off');
    input.value = sql;
    input.addEventListener('input', save);

    const actions = element('div', 'invoice-actions');
    const run = button('Run cell', 'invoice-run');
    run.disabled = busy;
    run.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
    const stop = button('Stop session', 'invoice-stop');
    stop.title = 'Stop the query and reset the database';
    stop.hidden = true;
    const status = element('p', 'invoice-status');
    status.setAttribute('role', 'status');
    const output = element('div', 'invoice-output');
    const cell = {title, input, run, stop, status, output};
    cells.push(cell);
    section.cells.push(cell);

    run.addEventListener('click', () => runCell(cell));
    stop.addEventListener('click', () => {
      stopDatabase('Session stopped. Your SQL cells are kept. The next run starts with the original invoices.');
      input.focus();
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        runCell(cell);
      }
    });
    actions.append(run, stop, status);
    panel.append(label, input, actions, output);
    section.list.append(panel);
    return input;
  }

  for (const name of ['datalake', 'dwh']) {
    const root = document.getElementById('invoice-' + name + '-notebook');
    if (!root) continue;
    const section = {
      name,
      cells: [],
      list: element('div', 'invoice-cells')
    };
    const draftKey = 'shenkar-invoice-notebook-v4-' + name;
    const saveStatus = element('p', 'invoice-note');
    saveStatus.setAttribute('role', 'status');
    const add = button('New cell', 'invoice-add');
    root.replaceChildren(section.list, add, saveStatus);

    function save() {
      try {
        const drafts = section.cells.map(cell => ({title: cell.title, sql: cell.input.value}));
        localStorage.setItem(draftKey, JSON.stringify(drafts));
        if (saveStatus.textContent) saveStatus.textContent = '';
      } catch {
        saveStatus.textContent = 'Browser storage is unavailable. Copy your SQL before leaving.';
      }
    }

    for (const cell of loadCells(draftKey, saveStatus)) {
      appendCell(section, cell.title, cell.sql, save);
    }
    add.addEventListener('click', () => {
      const input = appendCell(section, 'SQL cell ' + (section.cells.length + 1), '', save);
      save();
      input.focus();
    });
  }

  const dwh = document.getElementById('invoice-dwh-notebook');
  if (!dwh) return;
  const endpoint = dwh.dataset.reviewEndpoint;
  const recipient = 'orperets11@gmail.com';
  const review = element('form', 'invoice-review');
  const hint = element('p', 'invoice-note', endpoint
    ? 'Send your Datalake and DWH SQL to ' + recipient + ' for review.'
    : 'Open an email to ' + recipient + ' with your Datalake and DWH SQL. Press Send in your email app.');
  const email = element('input');
  if (endpoint) {
    email.type = 'email';
    email.required = true;
    email.autocomplete = 'email';
    email.placeholder = 'Your email for feedback';
    email.setAttribute('aria-label', email.placeholder);
    review.append(email);
  }
  const send = button('Send for review', 'invoice-run');
  send.type = 'submit';
  const download = button('Download SQL');
  const status = element('p', 'invoice-note');
  status.setAttribute('role', 'status');
  review.append(send, download, hint, status);
  dwh.append(review);

  function collectSql() {
    const blocks = [];
    for (const section of ['Datalake', 'DWH']) {
      const root = document.getElementById('invoice-' + section.toLowerCase() + '-notebook');
      root.querySelectorAll('.invoice-cell textarea').forEach((input, index) => {
        if (input.value.trim()) blocks.push('-- ' + section + ' / SQL cell ' + (index + 1) + '\n' + input.value);
      });
    }
    status.textContent = blocks.length ? '' : 'Enter SQL in at least one cell first.';
    return blocks.join('\n\n');
  }

  function saveSql(sql) {
    const file = element('a');
    file.download = 'etl-dwh-workshop.sql';
    file.href = URL.createObjectURL(new Blob([sql], {type: 'text/plain;charset=utf-8'}));
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href), 30000);
  }
  download.addEventListener('click', () => {
    const sql = collectSql();
    if (sql) saveSql(sql);
  });
  review.addEventListener('submit', async event => {
    event.preventDefault();
    if (send.disabled) return;
    const sql = collectSql();
    if (!sql) return;
    if (!endpoint) {
      const prefix = 'mailto:' + recipient + '?subject=ETL%20%26%20DWH%20workshop%20review&body=';
      const body = encodeURIComponent(sql.replace(/\r?\n/g, '\r\n'));
      if (prefix.length + body.length > 1800) {
        saveSql(sql);
        status.textContent = 'Your SQL is too long for an email link. Attach etl-dwh-workshop.sql before sending.';
        location.href = prefix + encodeURIComponent('Please review my workshop SQL in the attached etl-dwh-workshop.sql file.');
      } else {
        status.textContent = 'If no email app opens, download the SQL and email it to ' + recipient + '.';
        location.href = prefix + body;
      }
      return;
    }
    send.disabled = true;
    status.textContent = 'Sending…';
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: email.value.trim(), sql})
      });
      const result = await response.json();
      status.textContent = response.ok && result.sent ? 'Sent for review.' : result.error || 'Could not confirm delivery.';
    } catch {
      status.textContent = 'Could not confirm delivery. You can download the SQL and email it manually.';
    } finally {
      send.disabled = false;
    }
  });
})();

(() => {
  const workshop = document.getElementById('invoice-datalake-notebook');
  if (!workshop) return;
  const hosted = location.origin === 'https://orperets.github.io';
  const endpoint = hosted ? 'https://shenkar-etl-workshop.vercel.app/api/chat' : workshop.dataset.chatEndpoint;
  if (!endpoint) return;

  const panel = document.createElement('aside');
  panel.id = 'invoice-chat';
  panel.setAttribute('aria-labelledby', 'invoice-chat-heading');
  panel.innerHTML = `
    <div class="invoice-chat-header">
      <h2 id="invoice-chat-heading">Talk with AI</h2>
      <button type="button" aria-label="Close AI chat">Close</button>
    </div>
    <div class="invoice-chat-log" role="log" aria-label="Conversation"></div>
    <form>
      <textarea id="invoice-chat-question" aria-label="Chat message" rows="3" maxlength="4000" required></textarea>
      <p role="status"></p>
      <button type="submit">Send</button>
    </form>`;
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'invoice-chat-toggle';
  open.textContent = 'AI chat';
  open.setAttribute('aria-controls', panel.id);
  document.querySelector('.md-header__title').after(open);
  document.querySelector('.md-main__inner').append(panel);
  const main = panel.closest('.md-main');
  const divider = document.createElement('div');
  divider.className = 'invoice-chat-divider';
  divider.tabIndex = 0;
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-orientation', 'vertical');
  divider.setAttribute('aria-controls', panel.id);
  divider.setAttribute('aria-label', 'Resize chat panel');
  divider.title = 'Drag or use the left and right arrow keys to resize';
  panel.prepend(divider);

  const widthKey = 'shenkar-invoice-chat-width';
  let preferredWidth = 0;
  try { preferredWidth = Number(localStorage.getItem(widthKey)); } catch {}
  function resizeChat(width) {
    const viewport = document.documentElement.clientWidth;
    const desktop = window.matchMedia('(min-width: 76.25em)').matches;
    const maximum = Math.floor(desktop ? viewport * 0.55 : viewport - 12);
    const minimum = Math.min(224, maximum);
    const initial = desktop ? Math.min(400, Math.max(300, viewport * 0.24)) : 420;
    const pixels = Math.round(Math.min(maximum, Math.max(minimum, width || initial)));
    main.style.setProperty('--invoice-chat-width', pixels + 'px');
    divider.setAttribute('aria-valuemin', minimum);
    divider.setAttribute('aria-valuemax', maximum);
    divider.setAttribute('aria-valuenow', pixels);
    divider.setAttribute('aria-valuetext', pixels + ' pixels');
    return pixels;
  }
  function saveWidth() {
    try { localStorage.setItem(widthKey, String(preferredWidth)); } catch {}
  }
  resizeChat(preferredWidth);
  window.addEventListener('resize', () => resizeChat(preferredWidth));
  let grabOffset = 0;
  divider.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    grabOffset = event.clientX - panel.getBoundingClientRect().left;
    divider.setPointerCapture(event.pointerId);
  });
  divider.addEventListener('pointermove', event => {
    if (divider.hasPointerCapture(event.pointerId)) {
      preferredWidth = resizeChat(panel.getBoundingClientRect().right - event.clientX + grabOffset);
    }
  });
  divider.addEventListener('lostpointercapture', saveWidth);
  divider.addEventListener('keydown', event => {
    const current = Number(divider.getAttribute('aria-valuenow'));
    const widths = {ArrowLeft: current + 24, ArrowRight: current - 24,
      Home: Number(divider.getAttribute('aria-valuemin')), End: Number(divider.getAttribute('aria-valuemax'))};
    if (!(event.key in widths)) return;
    event.preventDefault();
    preferredWidth = resizeChat(widths[event.key]);
    saveWidth();
  });
  const log = panel.querySelector('[role="log"]');
  const input = panel.querySelector('textarea');
  const status = panel.querySelector('[role="status"]');
  const send = panel.querySelector('[type="submit"]');
  const messages = [];

  function showPanel(visible, focus) {
    panel.hidden = !visible;
    open.setAttribute('aria-expanded', String(visible));
    if (focus) (visible ? input : open).focus();
  }
  showPanel(window.matchMedia('(min-width: 76.25em)').matches, false);
  open.addEventListener('click', () => showPanel(panel.hidden, true));
  panel.querySelector('[aria-label="Close AI chat"]').addEventListener('click', () => showPanel(false, true));
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') showPanel(false, true);
  });

  function display(speaker, message) {
    const turn = document.createElement('div');
    const label = document.createElement('strong');
    label.textContent = speaker;
    turn.append(label);
    message.split(/```/).forEach((part, i) => {
      const block = document.createElement(i % 2 ? 'pre' : 'p');
      block.textContent = i % 2 ? part.replace(/^\w*\n/, '').trimEnd() : part.trim();
      if (block.textContent) turn.append(block);
    });
    log.append(turn);
    log.scrollTop = log.scrollHeight;
    return turn;
  }

  const form = panel.querySelector('form');
  const code = document.createElement('input');
  const codeKey = 'shenkar-etl-class-code';
  if (hosted) {
    code.type = 'password';
    code.placeholder = 'Class code';
    code.setAttribute('aria-label', 'Class code');
    code.autocomplete = 'off';
    code.required = true;
    code.maxLength = 64;
    try { code.value = sessionStorage.getItem(codeKey) || ''; } catch {}
    code.hidden = Boolean(code.value);
    const note = document.createElement('small');
    note.textContent = 'Messages go to OpenAI. Leave out personal data and passwords.';
    form.prepend(code, note);
  }
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!event.repeat && !send.disabled && input.value.trim()) form.requestSubmit(send);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const draft = input.value;
    const question = draft.trim();
    if (!question || send.disabled) return;
    const user = {role: 'user', content: question};
    const turn = display('You', question);
    send.disabled = true;
    input.value = '';
    input.readOnly = true;
    status.classList.add('is-thinking');
    status.textContent = 'Thinking…';
    try {
      const headers = {'Content-Type': 'application/json'};
      if (hosted) headers['X-Workshop-Code'] = code.value.trim().toUpperCase();
      const history = [...messages.slice(-14), user];
      while (history.reduce((n, m) => n + m.content.length, 0) > 24000) history.splice(0, 2);
      const response = await fetch(endpoint, {
        method: 'POST', headers, body: JSON.stringify({messages: history})
      });
      if (hosted && response.status === 401) {
        code.hidden = false;
        code.value = '';
        try { sessionStorage.removeItem(codeKey); } catch {}
        code.focus();
      }
      const data = await response.json();
      if (!response.ok || !data.reply) throw new Error(data.error || 'Could not get a reply.');
      if (hosted) {
        try { sessionStorage.setItem(codeKey, headers['X-Workshop-Code']); } catch {}
        code.hidden = true;
      }
      messages.push(user, {role: 'assistant', content: data.reply});
      display('AI tutor', data.reply);
      status.textContent = '';
    } catch (error) {
      turn.remove();
      input.value = draft;
      status.textContent = error.message || 'Could not send your question. Try again.';
    } finally {
      status.classList.remove('is-thinking');
      input.readOnly = false;
      send.disabled = false;
    }
  });
})();
