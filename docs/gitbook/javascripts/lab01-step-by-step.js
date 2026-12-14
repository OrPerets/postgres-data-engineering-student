/* A resumable, open learning path. No accounts or remote query execution. */
(function () {
  'use strict';
  const script = document.currentScript;
  if (!script) return;
  const version = new URL(script.src).search;
  const url = path => { const value = new URL(path, script.src); value.search = version; return value; };
  const storageKey = 'lab01-steps-v1';
  const element = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
  const button = (text, action, className) => { const node = element('button', text, className); node.type = 'button'; node.addEventListener('click', action); return node; };
  const code = sql => { const pre = element('pre'); pre.append(element('code', sql)); return pre; };
  const live = () => { const node = element('p', '', 'steps-status'); node.setAttribute('role', 'status'); node.setAttribute('aria-live', 'polite'); return node; };
  function format(value, type) {
    if (value === null) return 'NULL';
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if ([20, 21, 23, 700, 701, 1700].includes(type) && typeof value === 'string') return value.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
    return String(value);
  }
  function renderTable(target, result, caption = 'Query result') {
    target.replaceChildren();
    const wrap = element('div', undefined, 'steps-table');
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', caption);
    const table = element('table'); table.append(element('caption', caption));
    const head = table.createTHead().insertRow();
    result.fields.forEach(name => { const th = element('th', name); th.scope = 'col'; head.append(th); });
    result.rows.forEach(row => { const tr = (table.tBodies[0] || table.createTBody()).insertRow(); row.forEach((value, i) => tr.append(element('td', format(value, result.fieldTypes?.[i])))); });
    wrap.append(table); target.append(wrap, element('p', result.truncated ? 'Showing the first 100 rows. Checking uses the complete result.' : `${result.rows.length} rows`, 'steps-small'));
    return table;
  }

  class Engine {
    stop(message = 'Stopped. Your SQL draft is saved.') {
      this.worker?.terminate(); this.worker = null;
      if (this.pending) { clearTimeout(this.pending.timer); this.pending.reject(new Error(message)); this.pending = null; }
    }
    request(payload) {
      if (this.pending) return Promise.reject(new Error('Wait for the current query or stop it first.'));
      if (!this.worker) this.worker = new Worker(url('lab01-step-worker.js'), { type: 'module' });
      const id = this.sequence = (this.sequence || 0) + 1;
      return new Promise((resolve, reject) => {
        const timeout = () => this.stop('This query took too long and was stopped. Retry to restart the practice database; your draft is safe.');
        this.pending = { resolve, reject, id, timer: setTimeout(timeout, 60000) };
        this.worker.onmessage = ({ data }) => {
          if (data.id !== this.pending?.id) return;
          if (data.initialized) { clearTimeout(this.pending.timer); this.pending.timer = setTimeout(timeout, 12000); return; }
          const pending = this.pending; clearTimeout(pending.timer); this.pending = null;
          if (data.error) pending.reject(new Error(data.error)); else pending.resolve(data);
        };
        this.worker.onerror = () => this.stop('The browser database stopped. Retry to start it again.');
        this.worker.postMessage({ id, ...payload });
      });
    }
  }

  async function mount(root) {
    if (root.dataset.stepsMounted) return;
    root.dataset.stepsMounted = 'true';
    const loading = live(); loading.textContent = 'Loading your practice path…'; root.prepend(loading);
    try {
      const [model, response] = await Promise.all([import(url('lab01-step-model.mjs')), fetch(url('../assets/lab01-step-by-step/course.json'))]);
      if (!response.ok) throw new Error('The activity content could not be loaded.');
      const course = await response.json();
      let raw, storageAvailable = true;
      try { raw = JSON.parse(localStorage.getItem(storageKey) || 'null'); } catch { storageAvailable = false; }
      const state = model.cleanProgress(raw, course.activities);
      const hashId = decodeURIComponent(location.hash.slice(1));
      if (course.activities.some(item => item.id === hashId)) state.active = hashId;
      const engine = new Engine();
      let revision = 0;
      const shell = element('div', undefined, 'sql-steps');
      const progress = element('p', '', 'steps-progress');
      const storage = element('p', '', 'steps-small');
      function save() {
        try { localStorage.setItem(storageKey, JSON.stringify(state)); storageAvailable = true; }
        catch { storageAvailable = false; }
        storage.textContent = storageAvailable ? 'Drafts and progress are saved in this browser. You can revisit any unit.' : 'Browser storage is unavailable. Keep this page open or download your SQL to save your work.';
      }
      function isPassed(activity) {
        return state.passed[activity.id]?.sql === (state.drafts[activity.id] ?? activity.starter)
          && (!activity.prediction || state.predictions[activity.id]?.choice === activity.prediction.answer);
      }
      function updateProgress() {
        const completed = course.activities.filter(isPassed);
        const independent = completed.filter(item => item.kind === 'checkpoint' && state.passed[item.id].independent).length;
        progress.textContent = `${completed.length} / ${course.activities.length} activities complete · ${independent} independent checkpoints`;
      }
      const units = element('nav', undefined, 'steps-units'); units.setAttribute('aria-label', 'Practice units');
      const body = element('section', undefined, 'steps-activity');
      const download = button('Download my SQL', () => {
        const text = course.activities.map(item => `-- ${item.title}\n${state.drafts[item.id] ?? item.starter}\n;\n`).join('\n');
        const objectUrl = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        const link = element('a'); link.href = objectUrl; link.download = 'sql-step-by-step.sql'; link.click(); setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      });
      const top = element('div', undefined, 'steps-top'); top.append(progress, download);
      shell.append(top, storage, units, body);
      root.querySelector('[data-steps-fallback]')?.setAttribute('hidden', ''); loading.remove(); root.append(shell);

      function choose(id, focus = true) {
        revision++; engine.stop(); state.active = id; save(); render();
        history.replaceState(null, '', `#${id}`);
        if (focus) body.querySelector('h2')?.focus();
      }
      function render() {
        const thisRevision = revision;
        const activity = course.activities.find(item => item.id === state.active);
        const unit = course.units.find(item => item.id === activity.unit);
        const inUnit = course.activities.filter(item => item.unit === activity.unit);
        const stateHelp = () => (state.help[activity.id] ||= { hints: 0, solution: false });
        units.replaceChildren();
        course.units.forEach(item => {
          const node = button(`${item.id}. ${item.title}`, () => choose(course.activities.find(a => a.unit === item.id).id));
          if (item.id === activity.unit) node.setAttribute('aria-current', 'step');
          units.append(node);
        });
        body.replaceChildren(); updateProgress();
        const eyebrow = element('p', `Unit ${unit.id} · ${unit.title}`, 'steps-eyebrow');
        const heading = element('h2', activity.title); heading.tabIndex = -1;
        const switcher = element('select'); switcher.id = 'steps-activity-select';
        inUnit.forEach((item, i) => { const option = element('option', `${i + 1}. ${item.title}`); option.value = item.id; option.selected = item.id === activity.id; switcher.append(option); });
        switcher.addEventListener('change', () => choose(switcher.value));
        const switchLabel = element('label', 'Choose an activity'); switchLabel.htmlFor = switcher.id;
        const selector = element('div', undefined, 'steps-selector'); selector.append(switchLabel, switcher);
        const grain = element('p', `Row meaning: ${activity.grain}`, 'steps-grain');
        body.append(eyebrow, selector, heading);
        if (activity.lesson) body.append(element('p', activity.lesson, 'steps-lesson'));
        body.append(element('p', activity.goal), grain);
        const completion = live();
        function recordInspectionHelp(details) {
          details.addEventListener('toggle', () => {
            if (!details.open || revision !== thisRevision || activity.kind !== 'checkpoint') return;
            stateHelp().inspected = true;
            if (state.passed[activity.id]) state.passed[activity.id].independent = false;
            save(); updateCompletion();
          });
        }
        function updateCompletion() {
          const pass = state.passed[activity.id];
          completion.textContent = isPassed(activity) ? (pass.independent ? (activity.kind === 'checkpoint' ? 'Checkpoint passed independently.' : 'Activity complete.') : 'Activity complete with help.') : pass ? 'Your answer changed. Check it again to update completion.' : '';
          updateProgress();
        }

        // A prediction is a deliberate learner action; results never choose an answer for them.
        if (activity.prediction) {
          const fieldset = element('fieldset', undefined, 'steps-prediction');
          fieldset.append(element('legend', activity.prediction.prompt));
          const feedback = live();
          const revealPrediction = () => {
            const prediction = state.predictions[activity.id];
            if (!prediction) return;
            feedback.textContent = `${prediction.choice === activity.prediction.answer ? 'Correct. ' : 'Try again. '}${activity.prediction.explanation}`;
          };
          activity.prediction.choices.forEach((choice, index) => {
            const label = element('label'); const input = element('input'); input.type = 'radio'; input.name = 'steps-prediction'; input.value = String(index); input.checked = state.predictions[activity.id]?.choice === index;
            label.append(input, document.createTextNode(choice)); fieldset.append(label);
          });
          fieldset.append(button('Check prediction', () => {
            const selected = fieldset.querySelector('input:checked');
            if (!selected) { feedback.textContent = 'Choose a prediction first.'; return; }
            const previous = state.predictions[activity.id];
            state.predictions[activity.id] = { choice: Number(selected.value), attempts: (previous?.attempts || 0) + 1 };
            if (Number(selected.value) !== activity.prediction.answer && state.passed[activity.id]) state.passed[activity.id].independent = false;
            save(); revealPrediction(); updateCompletion();
          }), feedback);
          revealPrediction(); body.append(fieldset);
        }

        const controls = [], derivedOutputs = [], status = live(); let alternative = false, busy = false;
        const stop = button('Stop query', () => engine.stop()); stop.hidden = true;
        async function request(action, extra = {}, target) {
          if (busy) return;
          busy = true; controls.forEach(node => { node.disabled = true; }); stop.hidden = false;
          status.textContent = 'Loading practice data and running SQL in your browser…';
          target?.setAttribute('aria-busy', 'true');
          try {
            const result = await engine.request({ action, activityId: activity.id, alternative, ...extra });
            if (revision !== thisRevision) return;
            if (target && result.results?.[0]) renderTable(target, result.results[0], action === 'table' ? `${extra.table} · ${alternative ? 'alternative' : 'main'} case` : 'Your query result');
            status.textContent = result.message || 'Query complete. These values were calculated by PostgreSQL in your browser.';
            if (['run', 'check'].includes(action) && editor.value !== extra.sql) status.textContent += ' These results belong to the earlier SQL. Run or check your edited query again.';
            return result;
          } catch (error) { if (revision === thisRevision) status.textContent = `Could not run: ${error.message}`; }
          finally {
            if (revision === thisRevision) { busy = false; controls.forEach(node => { node.disabled = false; }); stop.hidden = true; target?.setAttribute('aria-busy', 'false'); }
          }
        }
        const dataPanel = element('details', undefined, 'steps-data'); dataPanel.open = true;
        dataPanel.append(element('summary', 'Input data and schema'));
        dataPanel.append(element('p', activity.dataset === 'small' ? 'Small synthetic practice data. Try the alternative case to see different values and edge cases.' : 'The original Lab 1 sample data. The alternative case adds teaching examples, including a customer without orders and an empty completed order.'));
        const datasetLabel = element('label', 'Practice case'); const dataset = element('select'); dataset.id = 'steps-dataset'; datasetLabel.htmlFor = dataset.id;
        [['Main case', 'main'], ['Alternative case', 'alternative']].forEach(([label, value]) => { const option = element('option', label); option.value = value; dataset.append(option); });
        const schema = element('p', 'customers: customer_id, full_name, city · orders: order_id, customer_id, order_date, status · order_items: order_id, line_no, product_name, category, quantity, unit_price, discount_pct', 'steps-small');
        const tableArea = element('div'); const tableControls = element('div', undefined, 'steps-actions');
        let currentTable = activity.unit === 1 ? 'order_items' : activity.unit >= 4 && activity.unit <= 5 ? 'order_revenue' : activity.unit === 6 ? 'customers' : 'orders';
        function loadTable() { return request('table', { table: currentTable }, tableArea); }
        ['customers', 'orders', 'order_items', 'order_revenue'].forEach(table => {
          const b = button(table, () => { currentTable = table; loadTable(); }); controls.push(b); tableControls.append(b);
        });
        dataset.addEventListener('change', () => { alternative = dataset.value === 'alternative'; tableArea.replaceChildren(); derivedOutputs.forEach(node => node.replaceChildren()); loadTable(); }); controls.push(dataset);
        dataPanel.append(datasetLabel, dataset, schema, element('p', 'order_revenue is a prepared result: one row per completed order, including empty orders at zero revenue.', 'steps-small'), tableControls, tableArea);
        body.append(dataPanel);

        const editorLabel = element('label', 'Your SQL'); editorLabel.htmlFor = 'steps-sql';
        const editor = element('textarea'); editor.id = 'steps-sql'; editor.spellcheck = false; editor.rows = 9; editor.value = state.drafts[activity.id] ?? activity.starter; editor.setAttribute('aria-describedby', 'steps-sql-rule');
        const rule = element('p', `Return: ${activity.columns.join(', ')}. Use one SELECT or WITH query.${activity.ordered ? ' Result order matters for this activity.' : ' Result row order is not checked.'}`, 'steps-small'); rule.id = 'steps-sql-rule';
        editor.addEventListener('input', () => { state.drafts[activity.id] = editor.value; save(); updateCompletion(); });
        const output = element('div', undefined, 'steps-output');
        derivedOutputs.push(output);
        const run = button('Run SQL', () => request('run', { sql: editor.value }, output));
        const check = button('Check answer', async () => {
          const attemptedSql = editor.value;
          const result = await request('check', { sql: attemptedSql }, output);
          if (!result || revision !== thisRevision || editor.value !== attemptedSql) return;
          const predictionCorrect = !activity.prediction || state.predictions[activity.id]?.choice === activity.prediction.answer;
          if (result.passed && predictionCorrect) {
            const help = stateHelp();
            state.drafts[activity.id] = attemptedSql;
            state.passed[activity.id] = { sql: attemptedSql, independent: !help.hints && !help.solution && !help.inspected && (!activity.prediction || state.predictions[activity.id].attempts === 1) };
            save(); updateCompletion();
          } else {
            delete state.passed[activity.id]; save(); updateCompletion();
            if (result.passed) status.textContent += ' Complete the prediction above to finish this activity.';
            else status.textContent += ` Target row meaning: ${activity.grain.replace(/\.$/, '')}. Use a hint if you need a next step.`;
          }
        }, 'steps-primary');
        const reset = button('Reset SQL', () => { editor.value = activity.starter; state.drafts[activity.id] = editor.value; save(); updateCompletion(); output.replaceChildren(); status.textContent = 'Starter SQL restored. Previously used help is still recorded.'; });
        controls.push(run, check, reset);
        const editorActions = element('div', undefined, 'steps-actions'); editorActions.append(run, check, reset, stop);
        const editorPanel = element('div', undefined, 'steps-editor'); editorPanel.append(editorLabel, rule, editor, editorActions, status, completion, output); body.append(editorPanel);

        const helpPanel = element('div', undefined, 'steps-help');
        const hints = element('ol');
        const hint = button('Show next hint', () => {
          const help = stateHelp(); help.hints = Math.min(3, help.hints + 1);
          if (state.passed[activity.id]) state.passed[activity.id].independent = false;
          showHints(); save(); updateCompletion();
        });
        function showHints() { hints.replaceChildren(...activity.hints.slice(0, stateHelp().hints).map(text => element('li', text))); hint.disabled = stateHelp().hints >= activity.hints.length; hint.textContent = hint.disabled ? 'All hints shown' : `Show hint ${stateHelp().hints + 1} of ${activity.hints.length}`; }
        showHints(); helpPanel.append(hint, hints);
        const solution = element('details'); solution.append(element('summary', 'Explained solution'), code(activity.solution), element('p', activity.explanation));
        solution.open = stateHelp().solution;
        solution.addEventListener('toggle', () => {
          if (!solution.open || revision !== thisRevision) return;
          stateHelp().solution = true;
          if (state.passed[activity.id]) state.passed[activity.id].independent = false;
          save(); updateCompletion();
        });
        const copy = button('Use worked SQL', () => {
          stateHelp().solution = true; editor.value = activity.solution; state.drafts[activity.id] = editor.value;
          if (state.passed[activity.id]) state.passed[activity.id].independent = false;
          save(); updateCompletion(); editor.focus();
        }); solution.append(copy); helpPanel.append(solution); body.append(helpPanel);

        if (activity.inspect?.length) {
          const inspect = element('details'); inspect.append(element('summary', 'Inspect an intermediate result'));
          recordInspectionHelp(inspect);
          inspect.append(element('p', 'These separate queries expose the logical steps. They do not show PostgreSQL’s physical execution order.', 'steps-small'));
          const inspectOutput = element('div');
          derivedOutputs.push(inspectOutput);
          activity.inspect.forEach((item, index) => {
            const b = button(`Run: ${item.label}`, () => request('inspect', { inspectIndex: index }, inspectOutput)); controls.push(b);
            inspect.append(element('h3', item.label), code(item.sql), b);
          }); inspect.append(inspectOutput); body.append(inspect);
        }
        const traceArea = element('div');
        derivedOutputs.push(traceArea);
        if (activity.trace) {
          const trace = element('details'); trace.append(element('summary', 'See which rows contribute'));
          recordInspectionHelp(trace);
          trace.append(element('p', 'Run this worked query, then choose a current row. Labels show the rows contributing to its window value.', 'steps-small'), code(activity.trace.sql));
          const load = button('Load window walkthrough', async () => {
            const response = await request('trace');
            if (!response || revision !== thisRevision) return;
            const result = response.results[0];
            const rows = result.rows.map(values => Object.fromEntries(result.fields.map((name, i) => [name, values[i]])));
            traceArea.replaceChildren();
            const select = element('select'); select.id = 'steps-current-row';
            rows.forEach((row, index) => { const option = element('option', `Order ${row.order_id} · customer ${row[activity.trace.partitionColumn]}`); option.value = String(index); select.append(option); });
            const label = element('label', 'Current row'); label.htmlFor = select.id;
            const explanation = element('p'); const table = element('div');
            function show() {
              const index = Number(select.value), members = model.traceMembership(rows, index, activity.trace);
              const tableResult = { ...result, fields: ['Role', ...result.fields], fieldTypes: [25, ...result.fieldTypes], rows: result.rows.map((row, i) => [`${i === index ? 'Current row' : ''}${members.includes(i) ? (i === index ? ' · contributes' : 'Contributes') : i === index ? '' : 'Outside calculation'}`, ...row]) };
              const rendered = renderTable(table, tableResult, 'Window rows and calculated values');
              [...rendered.tBodies[0]?.rows || []].forEach((tr, i) => { if (members.includes(i)) tr.classList.add('steps-contributes'); if (i === index) tr.classList.add('steps-current'); });
              explanation.textContent = members.length ? `Contributing orders: ${members.map(i => rows[i].order_id).join(', ')}. The calculated window value is shown beside each order.` : 'No previous row exists in this customer’s partition. LAG returns NULL.';
            }
            select.addEventListener('change', show); traceArea.append(label, select, explanation, table); show();
          }); controls.push(load); trace.append(load, traceArea); body.append(trace);
        }
        const transfer = element('a', activity.transfer.label); transfer.href = activity.transfer.href; body.append(element('p', 'Apply this idea in the lab:', 'steps-small'), transfer);
        const index = course.activities.indexOf(activity); const navigation = element('div', undefined, 'steps-bottom');
        const previous = button('← Previous activity', () => choose(course.activities[index - 1].id)); previous.disabled = index === 0;
        const next = button(index === course.activities.length - 1 ? 'Return to Lab 1 practice →' : 'Next activity →', () => { if (index === course.activities.length - 1) location.href = '../01-tutorial-practice/'; else choose(course.activities[index + 1].id); });
        navigation.append(previous, next); body.append(navigation); updateCompletion();
        loadTable();
      }
      save(); render();
      window.addEventListener('hashchange', () => {
        const id = decodeURIComponent(location.hash.slice(1));
        if (id !== state.active && course.activities.some(item => item.id === id)) choose(id);
      });
      window.addEventListener('pagehide', () => engine.stop());
    } catch (error) { loading.textContent = `${error.message} The written guide below is still available. Reload to retry.`; root.dataset.stepsMounted = ''; }
  }
  document.querySelectorAll('[data-sql-steps]').forEach(mount);
})();
