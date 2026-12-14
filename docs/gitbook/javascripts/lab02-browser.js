/* A writable, disposable browser database; never a real Primary or Replica. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  const script = document.currentScript;
  if (!script || !script.src) return;
  const workerUrl = new URL('lab02-browser-worker.js', script.src);
  workerUrl.search = new URL(script.src).search;
  const questionsUrl = new URL('../assets/lab02-browser/questions.json', script.src);
  questionsUrl.search = new URL(script.src).search;
  const answersUrl = new URL('../assets/lab02-browser/answers.json', script.src);
  const draftPrefix = 'lab02-browser-answer-v1-';
  const maxSql = 50000;
  let worker = null;
  let pending = null;
  let ready = false;
  let nextId = 0;
  let queue = Promise.resolve();
  let queued = 0;
  let databaseGeneration = 0;

  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }
  function sqlTokens(sql) {
    const pattern = /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:''|[^'])*(?:'|$)|"(?:""|[^"])*(?:"|$)|\b(?:select|from|where|and|or|not|in|is|null|as|join|left|right|inner|outer|full|on|using|group|by|order|having|limit|offset|with|recursive|union|all|distinct|case|when|then|else|end|exists|between|like|ilike|asc|desc|nulls|first|last|over|partition|rows|range|unbounded|preceding|following|current|row|filter|within|true|false|date|interval|cast)\b|\b\d+(?:\.\d+)?\b/gi;
    const tokens = [];
    let pos = 0;
    for (const match of sql.matchAll(pattern)) {
      if (match.index > pos) tokens.push({ text: sql.slice(pos, match.index), kind: '' });
      const text = match[0];
      const kind = text.startsWith('--') || text.startsWith('/*') ? 'comment' : text[0] === "'" || text[0] === '"' ? 'string' : /^\d/.test(text) ? 'number' : 'keyword';
      tokens.push({ text, kind });
      pos = match.index + text.length;
    }
    if (pos < sql.length) tokens.push({ text: sql.slice(pos), kind: '' });
    return tokens;
  }
  function highlightSql(input) {
    const wrap = el('div', 'lab01-sql-input');
    const highlight = el('pre', 'lab01-sql-highlight');
    highlight.setAttribute('aria-hidden', 'true');
    input.before(wrap); wrap.append(highlight, input);
    const update = () => {
      highlight.replaceChildren();
      sqlTokens(input.value).forEach(({text, kind}) => highlight.append(kind ? el('span', `sql-${kind}`, text) : document.createTextNode(text)));
      highlight.append(document.createTextNode('\n'));
      highlight.scrollTop = input.scrollTop; highlight.scrollLeft = input.scrollLeft;
    };
    input.addEventListener('input', update);
    input.addEventListener('scroll', () => { highlight.scrollTop = input.scrollTop; highlight.scrollLeft = input.scrollLeft; });
    update();
  }
  function schemaFor(input, id, reset) {
    const disclosure = el('details', 'lab01-local-schema');
    disclosure.append(el('summary', '', 'Tables & schema'));
    const panel = el('div', 'lab01-reference');
    panel.append(el('p', 'lab01-reference-title', 'Tables & schema'));
    panel.append(el('p', '', 'One row per sale. Both tables begin with the same 3,288 sales. Changes to one do not update the other. Select a column to insert it into your SQL.'));
    for (const name of ['sales_regular', 'sales_partitioned']) {
      const table = el('details'); table.append(el('summary', '', name));
      table.append(el('p', '', name === 'sales_regular' ? 'One unpartitioned table.' : 'RANGE (sale_date): sales_2024, sales_2025 and sales_2026. Each year includes January 1 and excludes the next January 1.'));
      const list = el('ul');
      for (const [column, type] of [['sale_id', 'bigint'], ['sale_date', 'date'], ['customer_id', 'integer'], ['amount', 'numeric(12,2)']]) {
        const row = el('li'); const button = el('button', 'lab01-insert-column', column); button.type = 'button';
        button.setAttribute('aria-label', `Insert ${column} into ${id}`);
        button.addEventListener('click', () => { input.setRangeText(column, input.selectionStart, input.selectionEnd, 'end'); input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); });
        row.append(button, el('span', '', `${type} · required`)); list.append(row);
      }
      table.append(list);
      const actions = el('div', 'lab01-reference-actions');
      const status = el('p'); status.setAttribute('role', 'status');
      const output = el('div', 'lab01-reference-result'); output.dataset.result = '';
      for (const [label, limit] of [['Sample rows', 5], ['Browse rows', 200]]) {
        const button = el('button', '', label); button.type = 'button';
        button.addEventListener('click', async () => {
          button.disabled = true; status.textContent = 'Loading rows…';
          try { renderResults(output, await queueQuery(`SELECT * FROM ${name} ORDER BY sale_date, sale_id LIMIT ${limit}`, reset), `${id}: ${name}`); status.textContent = limit === 200 ? 'Showing up to 200 rows; write a query to explore more.' : 'Sample from the current browser database.'; }
          catch (error) { status.textContent = error.message; }
          finally { button.disabled = false; }
        }); actions.append(button);
      }
      table.append(actions, status, output); panel.append(table);
    }
    disclosure.append(panel); return disclosure;
  }
  function stopDatabase() {
    if (worker) worker.terminate();
    worker = null;
    ready = false;
    databaseGeneration += 1;
  }
  function execute(sql) {
    return new Promise((resolve, reject) => {
      if (!worker) {
        try { worker = new Worker(workerUrl, { type: 'module' }); }
        catch (_) { reject(new Error('Could not start the browser database. Check browser settings and try again.')); return; }
      }
      const id = ++nextId;
      const timedOut = () => {
        const wasReady = ready;
        stopDatabase();
        pending = null;
        reject(new Error(wasReady ? 'The query took too long and was stopped. The browser database will start fresh on your next run.' : 'The browser database did not start in time. Check your connection and try again.'));
      };
      pending = { id, resolve, reject, timer: setTimeout(timedOut, ready ? 20000 : 90000) };
      worker.onmessage = event => {
        if (!pending || event.data.id !== pending.id) return;
        if (event.data.initialized) {
          ready = true;
          clearTimeout(pending.timer);
          pending.timer = setTimeout(timedOut, 20000);
          return;
        }
        const current = pending;
        pending = null;
        clearTimeout(current.timer);
        if (event.data.error) current.reject(new Error(event.data.error));
        else if (!Array.isArray(event.data.results)) current.reject(new Error('The database returned an unexpected response.'));
        else current.resolve(event.data.results);
      };
      worker.onerror = () => {
        if (!pending) return;
        const current = pending;
        pending = null;
        clearTimeout(current.timer);
        stopDatabase();
        current.reject(new Error('The browser database stopped unexpectedly. It will start fresh on your next run.'));
      };
      worker.postMessage({ id, sql });
    });
  }
  function queueQuery(sql, resetButton) {
    const expectedGeneration = databaseGeneration;
    queued += 1;
    resetButton.disabled = true;
    const run = queue.catch(() => {}).then(() => {
      if (expectedGeneration !== databaseGeneration) {
        throw new Error('The browser database was reset after an earlier query stopped. This queued query was not run; review and run it again.');
      }
      return execute(sql);
    });
    queue = run;
    return run.finally(() => {
      queued -= 1;
      resetButton.disabled = queued !== 0;
    });
  }
  function cell(value) {
    if (value === null || value === undefined) return 'NULL';
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }
  function renderResults(output, results, id) {
    output.replaceChildren();
    output.removeAttribute('role'); output.removeAttribute('tabindex'); output.removeAttribute('aria-label');
    if (!results.length) { output.textContent = 'Query completed.'; return; }
    results.forEach((result, index) => {
      const group = el('div', 'lab02-browser__result-group');
      if (results.length > 1) group.append(el('p', '', `Statement ${index + 1}`));
      if (!Array.isArray(result.fields) || !result.fields.length) {
        const count = Number.isInteger(result.affectedRows) ? ` (${result.affectedRows} rows affected)` : '';
        group.append(el('p', '', `Statement completed${count}.`));
      } else {
        const table = el('table');
        const header = table.createTHead().insertRow();
        result.fields.forEach(name => { const th = el('th', '', name); th.scope = 'col'; header.append(th); });
        const body = table.createTBody();
        (result.rows || []).forEach(row => { const tr = body.insertRow(); row.forEach(value => { tr.insertCell().textContent = cell(value); }); });
        group.append(table, el('p', '', result.truncated ? 'Showing the first 200 rows.' : `${result.rows.length} ${result.rows.length === 1 ? 'row' : 'rows'} returned.`));
        output.tabIndex = 0;
        output.setAttribute('role', 'region');
        output.setAttribute('aria-label', `Query results for ${id}`);
      }
      output.append(group);
    });
  }
  function initRealWorkspace() {
    const root = document.querySelector('[data-lab02-real-workspace]');
    if (!root || root.dataset.ready) return;
    root.dataset.ready = 'true';
    const input = root.querySelector('#lab02-workspace-url');
    const button = root.querySelector('[data-embed-workspace]');
    const status = root.querySelector('[data-embed-status]');
    const frame = root.querySelector('[data-workspace-frame]');
    const link = root.querySelector('[data-embed-link]');
    button.addEventListener('click', () => {
      let url;
      try { url = new URL(input.value.trim()); } catch (_) { url = null; }
      const allowed = url && url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?-8766\.app\.github\.dev$/i.test(url.hostname) &&
        url.pathname === '/' && !url.search && !url.hash;
      if (!allowed) {
        frame.hidden = true; frame.removeAttribute('src'); link.hidden = true; link.removeAttribute('href');
        status.textContent = 'Enter the HTTPS root URL of your private Codespaces port 8766, ending in -8766.app.github.dev.';
        return;
      }
      link.href = url.href; link.hidden = false;
      frame.src = url.href; frame.hidden = false;
      status.textContent = 'Attempting to open your workspace below. If it is blocked or asks you to sign in, use the new-tab link.';
    });
  }
  async function init() {
    initRealWorkspace();
    const root = document.querySelector('[data-lab02-browser-workspace]');
    if (!root || root.dataset.ready) return;
    root.dataset.ready = 'true';
    root.classList.add('lab01-practice');
    const state = root.querySelector('[data-workspace-status]');
    let questions;
    let answers = {};
    try { const response = await fetch(answersUrl, { cache: 'no-store' }); if (response.ok) answers = await response.json(); } catch (_) { /* Questions remain usable offline. */ }
    try {
      const response = await fetch(questionsUrl, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      questions = await response.json();
      if (!Array.isArray(questions) || questions.length !== 20 || questions.some(q => !/^[ABCD][1-9]$/.test(q.id) || typeof q.question !== 'string' || typeof q.hint !== 'string' || !Number.isInteger(q.points) || q.points <= 0)) throw new Error('Invalid questions');
    } catch (_) {
      state.textContent = 'Could not load the browser workspace. Use the Codespace worksheet and hints below, or reload this page.';
      return;
    }
    state.textContent = 'The browser database starts when you run your first query.';
    const jump = el('nav', 'lab02-browser__jump');
    jump.setAttribute('aria-label', 'Jump to assignment section');
    jump.append(el('span', '', 'Jump to:'));
    for (const [id, label] of [['a1', 'A · Partitioning'], ['b1', 'B · Replication'], ['c1', 'C · Window functions'], ['d1', 'D · Integration']]) {
      const link = el('a', '', label); link.href = `#lab02-question-${id}`; jump.append(link);
    }
    root.append(jump);
    const controls = el('div', 'lab02-browser__controls');
    const download = el('button', '', 'Download answers'); download.type = 'button';
    const reset = el('button', 'lab02-browser__reset', 'Reset browser database'); reset.type = 'button';
    const resetStatus = el('p', 'lab02-browser__reset-status'); resetStatus.setAttribute('role', 'status'); resetStatus.setAttribute('aria-live', 'polite');
    controls.append(download, reset); root.append(resetStatus);
    reset.addEventListener('click', () => {
      if (queued) return;
      if (!window.confirm('Reset the browser database? Database changes in this browser will be lost. Your SQL drafts will be kept.')) return;
      stopDatabase();
      resetStatus.textContent = 'Browser database reset. It will start fresh on your next query; your drafts were kept.';
      root.querySelectorAll('[data-result]').forEach(output => { output.replaceChildren(); output.removeAttribute('role'); output.removeAttribute('tabindex'); output.removeAttribute('aria-label'); });
    });
    const entries = [];
    let storageAvailable = true;
    questions.forEach(question => {
      const item = el('section', 'lab02-browser__question lab01-question');
      item.dataset.question = question.id;
      item.id = `lab02-question-${question.id.toLowerCase()}`;
      const title = el('h3', '', `Question ${question.id}`);
      item.append(title, el('p', 'lab02-browser__prompt', question.question));
      const explanation = question.id === 'C7' || question.id === 'D2';
      const replicaOnly = /^B[1-5]$/.test(question.id);
      if (replicaOnly) item.append(el('p', 'lab02-browser__scope', 'Requires the real Primary/Replica setup. You can draft SQL here, then run it in your Codespace.'));
      if (question.id === 'B5') item.append(el('p', 'lab02-browser__scope', 'In the Replica terminal, confirm pg_is_in_recovery() is true, start a transaction, attempt the write separately, capture the error, and ROLLBACK. Do not retry on Primary.'));
      if (/^C[1-7]$/.test(question.id)) item.append(el('p', 'lab02-browser__scope', 'Part C: use sales_partitioned, show all requested columns, and use SUM(amount) for monetary aggregations.'));
      if (question.id === 'D1') item.append(el('p', 'lab02-browser__scope', 'Practice the query in the browser; the required comparison on both servers must use the real Codespace setup.'));
      if (explanation) item.append(el('p', 'lab02-browser__scope', 'This is a written explanation; keep it with your report.'));
      const hint = el('details', 'lab02-browser__hint');
      hint.append(el('summary', '', `Question ${question.id} — Thinking guide`), el('p', '', question.hint));
      item.append(hint);
      const editor = el('div', 'lab02-browser__editor lab01-editor');
      const label = el('label', '', explanation ? `Your explanation for ${question.id}` : `Your SQL for ${question.id}`);
      const input = el('textarea'); input.id = `lab02-sql-${question.id.toLowerCase()}`; input.rows = 6; input.spellcheck = false; input.maxLength = maxSql;
      input.placeholder = explanation ? 'Write your explanation here' : 'Write your SQL here'; label.htmlFor = input.id;
      const actions = el('div', 'lab02-browser__editor-actions lab01-editor-actions');
      const status = el('p', 'lab02-browser__status'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
      const output = el('div', 'lab02-browser__result'); output.dataset.result = '';
      try { input.value = localStorage.getItem(draftPrefix + question.id) || ''; }
      catch (_) { storageAvailable = false; }
      input.addEventListener('input', () => {
        try { localStorage.setItem(draftPrefix + question.id, input.value); }
        catch (_) { storageAvailable = false; status.textContent = 'Could not save in this browser. Download your work before leaving.'; }
      });
      if (!explanation && !replicaOnly) {
        const run = el('button', 'lab02-browser__run', 'Run query'); run.type = 'button'; run.dataset.run = '';
        run.addEventListener('click', () => {
          const selected = input.value.slice(input.selectionStart, input.selectionEnd).trim();
          const sql = selected || input.value.trim();
          if (!sql) { status.textContent = 'Write or select a SQL statement first.'; return; }
          if (sql.length > maxSql) { status.textContent = 'Please use at most 50,000 characters per run.'; return; }
          run.disabled = true;
          status.textContent = ready ? 'Running query…' : 'Starting the browser database and running your query…';
          output.replaceChildren(); output.removeAttribute('role'); output.removeAttribute('tabindex'); output.removeAttribute('aria-label');
          queueQuery(sql, reset).then(results => {
            renderResults(output, results, question.id);
            status.textContent = storageAvailable ? 'Query complete.' : 'Query complete. Browser storage is unavailable; download your work.';
          }).catch(error => { status.textContent = `Could not run: ${error.message}`; })
            .finally(() => { run.disabled = false; });
        });
        actions.append(run);
      }
      if (!explanation) actions.append(schemaFor(input, question.id, reset));
      editor.append(label, input, actions, status, output);
      item.append(editor);
      if (answers[question.id]) {
        const answer = el('details', 'lab01-answer');
        answer.append(el('summary', '', 'See answer'));
        answer.append(el('p', '', answers[question.id].note));
        if (answers[question.id].sql) {
          const pre = el('pre'); pre.append(el('code', '', answers[question.id].sql)); answer.append(pre);
        }
        item.append(answer);
      }
      root.append(item);
      if (!explanation) highlightSql(input);
      entries.push({ id: question.id, input, explanation });
    });
    root.append(controls);
    if (!storageAvailable) state.textContent = 'Browser storage is unavailable. Download your answers before leaving.';
    const fallback = document.querySelector('[data-lab02-static-hints]');
    if (fallback) fallback.hidden = true;
    download.addEventListener('click', () => {
      const text = entries.map(({ id, input, explanation }) => {
        const answer = input.value;
        return `-- Question ${id}\n${explanation ? answer.split('\n').map(line => `-- ${line}`).join('\n') : `${answer}\n;`}\n`;
      }).join('\n');
      const url = URL.createObjectURL(new Blob([text], { type: 'text/sql;charset=utf-8' }));
      const anchor = el('a'); anchor.href = url; anchor.download = 'lab02-browser-answers.sql'; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();
}());
