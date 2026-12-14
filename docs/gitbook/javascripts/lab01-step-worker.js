/* SQL executes in browser PostgreSQL, isolated from other course exercises. */
import { PGlite } from '../assets/lab01-practice/pglite/index.js';
const version = new URL(import.meta.url).search;
// Do not top-level-await: the first posted message can otherwise arrive before
// the worker's handler is registered and disappear during module evaluation.
const modelReady = import(`./lab01-step-model.mjs${version}`);
const assetBase = new URL('../assets/', import.meta.url);
async function readAsset(path) {
  const url = new URL(path, assetBase);
  url.search = version;
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not load the practice data. Check your connection and retry.');
  return response.text();
}

export async function createPracticeDatabase(dataset, alternative, reader = readAsset) {
  if (!['small', 'lab'].includes(dataset)) throw new Error('Unknown practice dataset.');
  const db = new PGlite();
  try {
    await db.exec(await reader('lab01-practice/schema.sql'));
    await db.exec(await reader(dataset === 'small' ? `lab01-step-by-step/small${alternative ? '-alt' : ''}.sql` : 'lab01-practice/seed.sql'));
    if (dataset === 'lab' && alternative) await db.exec(await reader('lab01-step-by-step/lab-extra.sql'));
    await db.exec(`CREATE VIEW order_revenue AS
      SELECT o.order_id, o.customer_id, o.order_date,
        COALESCE(SUM(i.quantity * i.unit_price * (1 - COALESCE(i.discount_pct, 0) / 100.0)), 0)::numeric AS revenue
      FROM orders o LEFT JOIN order_items i USING (order_id)
      WHERE o.status = 'completed'
      GROUP BY o.order_id, o.customer_id, o.order_date;
      CREATE ROLE step_reader;
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;
      GRANT USAGE ON SCHEMA public TO step_reader;
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO step_reader;
      SET SESSION AUTHORIZATION step_reader;
      SET default_transaction_read_only = on;`);
    return db;
  } catch (error) { await db.close(); throw error; }
}

function resultTable(result) {
  return { fields: result.fields.map(field => field.name), fieldTypes: result.fields.map(field => field.dataTypeID), rows: result.rows };
}

export async function executeReadOnly(db, sql) {
  if (typeof sql !== 'string' || !sql.trim() || sql.length > 50000) throw new Error('Enter a query of at most 50,000 characters.');
  // The parser enforces a single statement; database privileges enforce read-only data.
  const beginning = sql.replace(/^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, '');
  if (!/^(SELECT|WITH)\b/i.test(beginning)) throw new Error('Use one SELECT or WITH … SELECT query for this activity.');
  await db.exec('BEGIN READ ONLY');
  try { return resultTable(await db.query(sql, [], { rowMode: 'array' })); }
  finally { await db.exec('ROLLBACK'); }
}

export async function checkActivity(db, activity, sql) {
  const { compareResults } = await modelReady;
  const actual = await executeReadOnly(db, sql);
  const expected = await executeReadOnly(db, activity.solution);
  return { ...compareResults(actual, expected, activity), results: [actual] };
}

let database, databaseKey, course;
async function getDatabase(dataset, alternative) {
  const key = `${dataset}:${alternative}`;
  if (databaseKey !== key) {
    if (database) await database.close();
    database = null; databaseKey = null;
    database = await createPracticeDatabase(dataset, alternative);
    databaseKey = key;
  }
  return database;
}
const tables = {
  customers: 'SELECT * FROM customers ORDER BY customer_id',
  orders: 'SELECT * FROM orders ORDER BY order_id',
  order_items: 'SELECT * FROM order_items ORDER BY order_id, line_no',
  order_revenue: 'SELECT * FROM order_revenue ORDER BY customer_id, order_date, order_id'
};
function display(result) { return { ...result, rows: result.rows.slice(0, 100), truncated: result.rows.length > 100 }; }

if (typeof self !== 'undefined') self.onmessage = async ({ data }) => {
  const { id, activityId, action, sql, alternative = false, table, inspectIndex } = data;
  try {
    course ||= JSON.parse(await readAsset('lab01-step-by-step/course.json'));
    const activity = course.activities.find(item => item.id === activityId);
    if (!activity) throw new Error('Unknown activity. Reload this page.');
    const db = await getDatabase(activity.dataset, alternative);
    self.postMessage({ id, initialized: true });
    if (action === 'check') {
      async function checkCase(instance, isAlternative) {
        try { return await checkActivity(instance, activity, sql); }
        catch (error) { throw new Error(`${isAlternative ? 'Alternative' : 'Main'} case: ${error.message}`); }
      }
      const first = await checkCase(db, alternative);
      const secondDb = await getDatabase(activity.dataset, !alternative);
      const second = await checkCase(secondDb, !alternative);
      self.postMessage({ id, passed: first.passed && second.passed,
        message: first.passed && second.passed ? 'Matches the expected result for both practice cases.' : `${!first.passed ? (alternative ? 'Alternative' : 'Main') : (alternative ? 'Main' : 'Alternative')} case: ${!first.passed ? first.message : second.message}`,
        results: first.results.map(display), cases: [{ alternative, passed: first.passed }, { alternative: !alternative, passed: second.passed }] });
    } else {
      let query = sql;
      if (action === 'table') query = tables[table];
      else if (action === 'inspect') query = activity.inspect?.[inspectIndex]?.sql;
      else if (action === 'trace') query = activity.trace?.sql;
      else if (action !== 'run') throw new Error('Unknown practice action.');
      const result = await executeReadOnly(db, query);
      self.postMessage({ id, results: [display(result)] });
    }
  } catch (error) { self.postMessage({ id, error: error instanceof Error ? error.message : String(error) }); }
};
