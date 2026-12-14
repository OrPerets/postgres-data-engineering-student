import { PGlite } from '../assets/lab03-browser/pglite/index.js';

const seedUrl = new URL('../assets/lab03-invoice/invoices.sql', import.meta.url);
seedUrl.search = new URL(import.meta.url).search;
const maxDisplayRows = 200;
// Return native PostgreSQL date strings so the browser timezone cannot shift a date.
const resultOptions = { rowMode: 'array', parsers: { 1082: text => text } };
let database;
let queue = Promise.resolve();

async function createDatabase() {
  const response = await fetch(seedUrl);
  if (!response.ok) throw new Error(`Could not load the invoice dataset (HTTP ${response.status}).`);
  const sql = await response.text();
  const db = new PGlite();
  try {
    await db.exec(sql);
    return db;
  } catch (error) {
    await db.close();
    throw error;
  }
}

function displayResult(result) {
  const changedRows = ['INSERT', 'UPDATE', 'DELETE', 'COPY', 'MERGE'].includes(result.command);
  return {
    fields: result.fields.map(field => field.name),
    rows: result.rows.slice(0, maxDisplayRows),
    rowCount: result.rows.length,
    truncated: result.rows.length > maxDisplayRows,
    affectedRows: changedRows ? result.rowCount : null,
  };
}

async function readCatalog() {
  const result = await database.query(`
    SELECT n.nspname AS schema, c.relname AS name,
           CASE c.relkind WHEN 'v' THEN 'View' WHEN 'm' THEN 'Materialized view'
                WHEN 'f' THEN 'Foreign table' ELSE 'Table' END AS kind
    FROM pg_catalog.pg_namespace n
    LEFT JOIN pg_catalog.pg_class c ON c.relnamespace = n.oid
      AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    WHERE (n.nspname !~ '^pg_' OR n.oid = pg_catalog.pg_my_temp_schema())
      AND n.nspname <> 'information_schema'
    ORDER BY n.nspname, c.relname`);
  return result.rows;
}

async function handle({ id, action, sql }) {
  let response;
  try {
    if (action === 'reset' || !database) {
      const replacement = await createDatabase();
      if (database) await database.close();
      database = replacement;
    }
    if (action === 'init' || action === 'reset') {
      response = { ready: true };
    } else {
      if (action !== 'run') throw new Error('Unknown notebook action.');
      if (typeof sql !== 'string' || !sql.trim()) throw new Error('Enter a SQL statement.');
      const results = await database.exec(sql, resultOptions);
      response = { results: results.map(displayResult) };
    }
  } catch (error) {
    response = { error: error instanceof Error ? error.message : String(error) };
  }
  // A failed transaction can also prevent catalog reads until the student rolls it back.
  const catalog = database ? await readCatalog().catch(() => null) : null;
  self.postMessage({ id, ...response, catalog });
}

// A notebook shares one session. Finish each cell before running the next request.
self.onmessage = ({ data }) => { queue = queue.then(() => handle(data)); };
