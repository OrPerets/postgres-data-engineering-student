/* Check the learning path using the same PostgreSQL engine shipped to students. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'docs/gitbook/assets');
const scripts = path.join(root, 'docs/gitbook/javascripts');
const readAsset = file => fs.readFile(path.join(assets, file), 'utf8');
const course = () => readAsset('lab01-step-by-step/course.json').then(JSON.parse);
const model = () => import(pathToFileURL(path.join(scripts, 'lab01-step-model.mjs')).href);
const worker = () => import(pathToFileURL(path.join(scripts, 'lab01-step-worker.js')).href);
const result = (rows, fieldTypes = [23], fields = ['value']) => ({ fields, fieldTypes, rows });
const names = value => value.fields.map(field => typeof field === 'string' ? field : field.name);
const firstTable = value => Array.isArray(value) ? value[0] : value;
const objectRows = table => table.rows.map(row => Object.fromEntries(names(table).map((name, index) => [name, row[index]])));
const day = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
const round2 = value => Math.sign(value) * Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100;
const sequence = (a, b) => a.customer_id - b.customer_id || day(a.order_date).localeCompare(day(b.order_date)) || a.order_id - b.order_id;

// These small JavaScript oracles derive results from input records rather than
// repeating the reference SQL. They verify the integrated learning objectives.
function challengeOracle(id, customers, totals) {
  const byCustomer = customer => totals.filter(order => order.customer_id === customer.customer_id).sort(sequence);
  if (id === 'challenge-customer-report') return customers.map(customer => {
    const orders = byCustomer(customer), sum = orders.reduce((total, order) => total + order.revenue, 0);
    return [customer.customer_id, customer.full_name, orders.length, sum,
      orders.length ? round2(sum / orders.length) : null, orders.length ? day(orders.at(-1).order_date) : null];
  });
  if (id === 'challenge-order-history') return customers.flatMap(customer => {
    const orders = byCustomer(customer);
    let running = 0;
    return orders.map((order, index) => {
      running += order.revenue;
      const previous = index ? orders[index - 1].revenue : null;
      const frame = orders.slice(Math.max(0, index - 2), index + 1);
      return [order.order_id, customer.customer_id, day(order.order_date), order.revenue, previous,
        previous === null || previous === 0 ? null : round2(100 * (order.revenue - previous) / previous),
        running, round2(frame.reduce((sum, member) => sum + member.revenue, 0) / frame.length)];
    });
  });
  if (id === 'challenge-missing-months') return customers.flatMap(customer => {
    const orders = byCustomer(customer);
    const months = ['2026-01-01', '2026-02-01', '2026-03-01'];
    const revenues = months.map(month => orders.filter(order => day(order.order_date).slice(0, 7) === month.slice(0, 7)).reduce((sum, order) => sum + order.revenue, 0));
    return months.map((month, index) => {
      const previous = index ? revenues[index - 1] : null;
      return [customer.customer_id, month, revenues[index], previous,
        previous === null || previous === 0 ? null : round2(100 * (revenues[index] - previous) / previous)];
    });
  });
  if (id === 'challenge-threshold-crossing') return customers.flatMap(customer => {
    let cumulative = 0;
    for (const order of byCustomer(customer)) {
      cumulative += order.revenue;
      if (cumulative >= 500) return [[customer.customer_id, order.order_id, day(order.order_date), cumulative]];
    }
    return [];
  });
  if (id === 'challenge-city-rankings') {
    const groups = new Map();
    for (const customer of customers) {
      const orders = byCustomer(customer);
      if (!orders.length) continue;
      const group = groups.get(customer.city) || [];
      group.push({ ...customer, revenue: orders.reduce((sum, order) => sum + order.revenue, 0) });
      groups.set(customer.city, group);
    }
    const rows = [];
    for (const [city, members] of groups) {
      members.sort((a, b) => b.revenue - a.revenue || a.customer_id - b.customer_id);
      const levels = [...new Set(members.map(member => member.revenue))];
      members.forEach((member, index) => {
        const dense = levels.indexOf(member.revenue) + 1;
        if (dense <= 2) rows.push([member.customer_id, city, member.revenue, index + 1,
          members.findIndex(other => other.revenue === member.revenue) + 1, dense]);
      });
    }
    return rows.sort((a, b) => (a[1] === b[1] ? 0 : a[1] === null ? 1 : b[1] === null ? -1 : a[1].localeCompare(b[1])) || a[5] - b[5] || a[0] - b[0]);
  }
  return null;
}

test('course offers six open units, thirty distinct activities and usable learning support', async () => {
  const content = await course();
  assert.equal(content.units.length, 6);
  assert.equal(content.activities.length, 30);
  assert.equal(new Set(content.activities.map(activity => activity.id)).size, 30);
  for (const unit of content.units) {
    const activities = content.activities.filter(activity => activity.unit === unit.id);
    assert.equal(activities.length, 5, unit.title);
    assert.ok(activities.some(activity => activity.kind === 'checkpoint'), unit.title);
  }
  for (const activity of content.activities) {
    for (const key of ['id', 'title', 'goal', 'grain', 'explanation', 'starter', 'solution']) {
      assert.equal(typeof activity[key], 'string', `${activity.id}: ${key}`);
      assert.ok(activity[key].trim(), `${activity.id}: empty ${key}`);
    }
    assert.equal(activity.hints.length, 3, activity.id);
    assert.ok(activity.hints.every(hint => typeof hint === 'string' && hint.trim()), activity.id);
    assert.ok(activity.columns.length > 0, activity.id);
    assert.ok(['small', 'lab'].includes(activity.dataset), activity.id);
    assert.equal(typeof activity.ordered, 'boolean', activity.id);
    assert.ok(activity.transfer?.href && activity.transfer?.label, activity.id);
    if (activity.kind === 'predict' || activity.kind === 'checkpoint') {
      assert.ok(activity.prediction, `${activity.id}: conceptual checkpoint`);
    }
    if (activity.prediction) {
      const prediction = activity.prediction;
      assert.ok(prediction.choices.length >= 2, activity.id);
      assert.ok(Number.isInteger(prediction.answer), activity.id);
      assert.ok(prediction.answer >= 0 && prediction.answer < prediction.choices.length, activity.id);
      assert.ok(prediction.explanation, activity.id);
    }
  }
});

test('checking compares complete row multisets, preserves NULLs and respects requested ordering', async () => {
  const { compareResults } = await model();
  const options = { columns: ['value'], ordered: false };
  assert.equal(compareResults(result([[2], [1], [1]]), result([[1], [2], [1]]), options).passed, true);
  assert.equal(compareResults(result([[2], [1]]), result([[1], [2], [1]]), options).passed, false);
  assert.equal(compareResults(result([[0]]), result([[null]]), options).passed, false);
  assert.equal(compareResults(result([[null]]), result([[null]]), options).passed, true);
  assert.equal(compareResults(result([[2], [1]]), result([[1], [2]]), { ...options, ordered: true }).passed, false);
  assert.equal(compareResults(result([[1]], [23], ['wrong_name']), result([[1]]), options).passed, false);
  const expected = Array.from({ length: 101 }, (_, index) => [index]);
  const wrong = expected.map(row => [...row]);
  wrong[100] = [999];
  assert.equal(compareResults(result(wrong), result(expected), options).passed, false, 'compare beyond the first 100 display rows');
});

test('checking normalizes numeric and date representations without erasing text or numeric precision', async () => {
  const { compareResults } = await model();
  const options = { columns: ['value'], ordered: false };
  assert.equal(compareResults(result([['1.000']], [1700]), result([[1]], [23]), options).passed, true);
  assert.equal(compareResults(result([['-0.00']], [1700]), result([[0]], [23]), options).passed, true);
  assert.equal(compareResults(result([['9007199254740993.00']], [1700]), result([['9007199254740993']], [1700]), options).passed, true);
  assert.equal(compareResults(result([['9007199254740992']], [1700]), result([['9007199254740993']], [1700]), options).passed, false);
  assert.equal(compareResults(result([['001']], [25]), result([['1']], [25]), options).passed, false);
  assert.equal(compareResults(result([[new Date('2026-01-05T00:00:00Z')]], [1082]), result([['2026-01-05']], [1082]), options).passed, true);
});

test('stored progress accepts only known activities and valid state', async () => {
  const { cleanProgress } = await model();
  const activities = (await course()).activities;
  const id = activities[0].id;
  const clean = cleanProgress({
    drafts: { [id]: 'SELECT 1;', unknown: 'SELECT 2;' },
    help: { [id]: { hints: 2, solution: true }, unknown: { hints: 3 } },
    passed: { [id]: { sql: 'SELECT 1;', independent: true }, unknown: { sql: 'SELECT 2;', independent: true } },
    predictions: { [id]: { choice: 0, attempts: 1 }, unknown: { choice: 0, attempts: 1 } },
    active: id,
  }, activities);
  assert.equal(clean.active, id);
  assert.equal(clean.drafts[id], 'SELECT 1;');
  assert.deepEqual(clean.help[id], { hints: 2, solution: true });
  assert.deepEqual(clean.passed[id], { sql: 'SELECT 1;', independent: false });
  assert.deepEqual(clean.predictions[id], { choice: 0, attempts: 1 });
  for (const key of ['drafts', 'help', 'passed', 'predictions']) assert.ok(!Object.hasOwn(clean[key], 'unknown'));
  const inspected = cleanProgress({
    drafts: { [id]: 'SELECT 1;' },
    help: { [id]: { hints: 0, solution: false, inspected: true } },
    passed: { [id]: { sql: 'SELECT 1;', independent: true } },
  }, activities);
  assert.deepEqual(inspected.help[id], { hints: 0, solution: false, inspected: true });
  assert.equal(inspected.passed[id].independent, false, 'an inspected worked query counts as assistance');
  assert.equal(inspected.help[id].solution, false, 'inspection does not auto-reveal the full solution on reload');
  for (const raw of [null, 'not an object', [], { drafts: null, help: 'bad', passed: 1, predictions: [] }]) {
    const recovered = cleanProgress(raw, activities);
    assert.ok(activities.some(activity => activity.id === recovered.active));
    for (const key of ['drafts', 'help', 'passed', 'predictions']) assert.equal(typeof recovered[key], 'object');
  }
});

test('window contribution highlighting matches partition, row frames, predecessor and date peers', async () => {
  const { traceMembership } = await model();
  const rows = [
    { customer_id: 1, order_date: '2026-01-01', revenue: 10 },
    { customer_id: 1, order_date: '2026-02-01', revenue: 20 },
    { customer_id: 1, order_date: '2026-02-01', revenue: 30 },
    { customer_id: 1, order_date: '2026-03-01', revenue: 40 },
    { customer_id: 2, order_date: '2026-01-01', revenue: 100 },
  ];
  const trace = { partitionColumn: 'customer_id', dateColumn: 'order_date', valueColumn: 'revenue' };
  assert.deepEqual(traceMembership(rows, 1, { ...trace, mode: 'partition' }), [0, 1, 2, 3]);
  assert.deepEqual(traceMembership(rows, 1, { ...trace, mode: 'running' }), [0, 1]);
  assert.deepEqual(traceMembership(rows, 0, { ...trace, mode: 'previous' }), []);
  assert.deepEqual(traceMembership(rows, 4, { ...trace, mode: 'previous' }), []);
  assert.deepEqual(traceMembership(rows, 2, { ...trace, mode: 'previous' }), [1]);
  assert.deepEqual(traceMembership(rows, 3, { ...trace, mode: 'moving3' }), [1, 2, 3]);
  assert.deepEqual(traceMembership(rows, 0, { ...trace, mode: 'moving3' }), [0]);
  assert.deepEqual(traceMembership(rows, 1, { ...trace, mode: 'peers' }), [0, 1, 2]);
  assert.deepEqual(traceMembership(rows, 4, { ...trace, mode: 'peers' }), [4]);
  assert.deepEqual(traceMembership(rows, 99, { ...trace, mode: 'running' }), []);
});

test('all reference answers and intermediate queries execute on main and alternative PostgreSQL fixtures', async () => {
  const content = await course();
  const { createPracticeDatabase, executeReadOnly, checkActivity } = await worker();
  const { compareResults } = await model();
  for (const dataset of ['small', 'lab']) {
    for (const alternative of [false, true]) {
      const db = await createPracticeDatabase(dataset, alternative, readAsset);
      try {
        // Independently derive the provided order-level relation from source
        // rows. This catches NULL/discount/grain mistakes in shared setup that
        // comparing a student answer with its reference alone cannot reveal.
        const queryObjects = async sql => objectRows(firstTable(await executeReadOnly(db, sql)));
        const customers = await queryObjects('SELECT * FROM customers ORDER BY customer_id');
        const orders = await queryObjects('SELECT * FROM orders ORDER BY order_id');
        const items = await queryObjects('SELECT * FROM order_items ORDER BY order_id, line_no');
        const revenues = await queryObjects('SELECT * FROM order_revenue ORDER BY order_id');
        const completed = orders.filter(order => order.status === 'completed');
        const independentTotals = [];
        assert.equal(revenues.length, completed.length, `${dataset}: one row per completed order`);
        for (const order of completed) {
          const expected = items.filter(item => item.order_id === order.order_id).reduce((total, item) =>
            total + Number(item.quantity) * Number(item.unit_price) * (1 - Number(item.discount_pct ?? 0) / 100), 0);
          const actual = revenues.find(row => row.order_id === order.order_id);
          assert.ok(actual, `Missing completed order ${order.order_id}`);
          assert.equal(actual.customer_id, order.customer_id);
          assert.ok(Math.abs(Number(actual.revenue) - expected) < 1e-9, `Revenue for order ${order.order_id}`);
          independentTotals.push({ ...order, revenue: expected });
        }
        if (dataset === 'small') {
          assert.ok(customers.some(customer => !orders.some(order => order.customer_id === customer.customer_id)), 'no-order customer');
          assert.ok(completed.some(order => !items.some(item => item.order_id === order.order_id)), 'empty completed order');
          assert.ok(items.some(item => item.discount_pct === null), 'missing discount');
          assert.ok(revenues.some(order => Number(order.revenue) === 0), 'zero-revenue order');
          assert.ok(orders.some(order => items.filter(item => item.order_id === order.order_id).length > 1), 'multiple item lines');
        }
        if (dataset === 'lab' && !alternative) {
          assert.equal(orders.length, 34, 'original lab fixture stays unchanged');
          assert.equal(items.length, 43, 'original lab fixture stays unchanged');
        }
        for (const activity of content.activities.filter(item => item.dataset === dataset)) {
          const label = `${activity.id}, ${alternative ? 'alternative' : 'main'} fixture`;
          const table = firstTable(await executeReadOnly(db, activity.solution));
          assert.deepEqual(names(table), activity.columns, label);
          const checked = await checkActivity(db, activity, activity.solution);
          assert.equal(checked.passed, true, `${label}: ${checked.message}`);
          if (activity.kind === 'debug') {
            const incorrect = await checkActivity(db, activity, activity.starter);
            assert.equal(incorrect.passed, false, `${label}: the supplied bug must be observable`);
          }
          const oracle = challengeOracle(activity.id, customers, independentTotals);
          if (oracle) {
            const compared = compareResults(table, { fields: activity.columns, fieldTypes: table.fieldTypes, rows: oracle }, activity);
            assert.equal(compared.passed, true, `${label}: independent oracle: ${compared.message}`);
          }
          for (const inspect of activity.inspect || []) {
            assert.ok(firstTable(await executeReadOnly(db, inspect.sql)).rows, `${label}: ${inspect.label}`);
          }
          if (activity.trace) assert.ok(firstTable(await executeReadOnly(db, activity.trace.sql)).rows.length, label);
        }
      } finally {
        await db.close();
      }
    }
  }
});

test('practice SQL is read-only, one result table is required, and query errors recover cleanly', async () => {
  const { createPracticeDatabase, executeReadOnly, checkActivity } = await worker();
  const db = await createPracticeDatabase('small', false, readAsset);
  const activity = { solution: 'SELECT 1 AS value', columns: ['value'], ordered: false };
  try {
    await assert.rejects(executeReadOnly(db, 'DELETE FROM customers'), /read.only|permission|SELECT|read only/i);
    await assert.rejects(executeReadOnly(db, 'WITH removed AS (DELETE FROM customers RETURNING *) SELECT * FROM removed'), /read.only|permission|SELECT|read only/i);
    await assert.rejects(executeReadOnly(db, 'SELECT 1 / 0'), /division by zero/i);
    assert.deepEqual(firstTable(await executeReadOnly(db, 'SELECT 1 AS value')).rows, [[1]]);
    const wrong = await checkActivity(db, activity, 'SELECT 2 AS value');
    assert.equal(wrong.passed, false);
    assert.ok(wrong.message);
    // Multi-statement checking must not silently take a matching last SELECT.
    try {
      const multi = await checkActivity(db, activity, 'SELECT 2 AS value; SELECT 1 AS value;');
      assert.equal(multi.passed, false);
    } catch (error) {
      assert.match(error.message, /one|single|statement|result/i);
    }
    assert.equal((await checkActivity(db, activity, 'SELECT 1::numeric AS value')).passed, true);
    const longActivity = { solution: 'SELECT n AS value FROM generate_series(1, 101) n ORDER BY n', columns: ['value'], ordered: true };
    const truncatedTrap = await checkActivity(db, longActivity,
      'SELECT CASE WHEN n = 101 THEN 999 ELSE n END AS value FROM generate_series(1, 101) n ORDER BY n');
    assert.equal(truncatedTrap.passed, false, 'worker checks values after the display limit');
    assert.equal(truncatedTrap.results[0].rows.length, 101, 'checking retains the full result');
  } finally {
    await db.close();
  }
});
