/* Exercise the actual Lab 03 setup using the vendored browser PostgreSQL. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');

test('invoice notebook ships a raw JSON feed with all fields, payment schedules and quality issues', async () => {
  const docs = path.join(root, 'docs/gitbook');
  const { PGlite } = await import(pathToFileURL(path.join(docs, 'assets/lab01-practice/pglite/index.js')).href);
  const db = new PGlite();
  try {
    await db.exec(await fs.readFile(path.join(docs, 'assets/lab03-invoice/invoices.sql'), 'utf8'));
    const schema = await db.query(`SELECT column_name, data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'invoices' ORDER BY ordinal_position`, [], { rowMode: 'array' });
    assert.deepEqual(schema.rows, [['id', 'integer'], ['payload', 'jsonb']]);
    const ids = await db.query('SELECT COUNT(*) = COUNT(DISTINCT id) AS unique_ids FROM invoices');
    assert.equal(ids.rows[0].unique_ids, true);
    const expectedKeys = [
      'ACCOUNT_CODE', 'ACCOUNT_NAME', 'ACCOUNT_COUNTRY_NAME', 'ACCOUNT_TERMS', 'COMPANY_CODE',
      'COMPANY_COUNTRY', 'PROJECT_CODE', 'INVOICE_NUMBER', 'INVOICE_POSTING_DATE',
      'INVOICE_DUE_DATE', 'CLEARING_DATE', 'INVOICE_AMOUNT',
    ];
    const { rows: shapes } = await db.query(`SELECT DISTINCT ARRAY(
      SELECT key FROM jsonb_object_keys(payload) AS keys(key) ORDER BY key
    ) AS keys FROM invoices`);
    assert.deepEqual(shapes.map(shape => shape.keys), [expectedKeys.sort()]);
    const schedules = await db.query(`SELECT DISTINCT upper(trim(payload->>'ACCOUNT_TERMS')),
      (payload->>'INVOICE_DUE_DATE')::date - (payload->>'INVOICE_POSTING_DATE')::date AS days
      FROM invoices ORDER BY days`, [], { rowMode: 'array' });
    assert.deepEqual(schedules.rows, [['IMMEDIATELY PAY', 0], ['+30', 30], ['+60', 60]]);
    const { rows: [counts] } = await db.query(`SELECT COUNT(*) AS total,
      COUNT(DISTINCT payload) AS unique_records,
      COUNT(DISTINCT payload->>'INVOICE_NUMBER') AS unique_invoices,
      COUNT(*) FILTER (WHERE payload->>'CLEARING_DATE' IS NULL) AS open,
      COUNT(*) FILTER (WHERE payload->>'CLEARING_DATE' IS NOT NULL) AS cleared,
      COUNT(*) FILTER (WHERE payload->>'ACCOUNT_NAME' IS NULL) AS missing_names,
      COUNT(*) FILTER (WHERE jsonb_typeof(payload->'INVOICE_AMOUNT') = 'number') AS numeric_amounts,
      COUNT(*) FILTER (WHERE jsonb_typeof(payload->'INVOICE_AMOUNT') = 'string') AS text_amounts,
      COUNT(*) FILTER (WHERE jsonb_typeof(payload->'INVOICE_AMOUNT') = 'null') AS missing_amounts,
      COUNT(DISTINCT payload->>'ACCOUNT_TERMS') AS raw_terms
      FROM invoices`);
    assert.ok(counts.unique_invoices >= 12000);
    assert.ok(counts.total > counts.unique_records);
    assert.equal(counts.unique_records, counts.unique_invoices);
    assert.ok(counts.open > 0 && counts.cleared > 0 && counts.missing_names > 0);
    assert.ok(counts.numeric_amounts > 0 && counts.text_amounts > 0 && counts.missing_amounts > 0);
    assert.ok(counts.raw_terms > 3);

    const deliveries = ['a', 'b', 'c'].map(source =>
      `SELECT '${source}' AS source, payload FROM payments_${source}`).join(' UNION ALL ');
    await db.exec(`CREATE TEMP VIEW receipts AS
      SELECT DISTINCT source, payload->>'PAYMENT_ID' AS payment_id,
        payload->>'INVOICE_NUMBER' AS invoice, (payload->>'PAYMENT_AMOUNT')::numeric AS amount,
        (payload->>'PAYMENT_DATE')::date AS paid_on FROM (${deliveries}) AS deliveries`);
    const example = await db.query(`SELECT source, amount FROM receipts
      WHERE invoice = 'INV-2024-00001' ORDER BY source`);
    assert.deepEqual(example.rows.map(row => [row.source, Number(row.amount)]),
      [['a', 45.57], ['b', 45.57], ['c', 45.57]]);
    const {rows: [audit]} = await db.query(`WITH invoice AS (
        SELECT DISTINCT payload->>'INVOICE_NUMBER' AS invoice,
          (payload->>'CLEARING_DATE')::date AS cleared, (payload->>'INVOICE_AMOUNT')::numeric AS billed
        FROM invoices
      ), paid AS (
        SELECT invoice, SUM(amount) AS total, MAX(paid_on) AS last_payment FROM receipts GROUP BY invoice
      )
      SELECT COUNT(*) FILTER (WHERE invoice.invoice IS NULL OR total > billed OR
        (cleared IS NOT NULL AND (total IS NULL OR total <> billed OR last_payment <> cleared)) OR
        (cleared IS NULL AND total = billed)) AS invalid,
        COUNT(*) FILTER (WHERE total IS NULL) AS unpaid,
        COUNT(*) FILTER (WHERE total > 0 AND total < billed) AS partial,
        (SELECT COUNT(*) FROM (${deliveries}) d) - (SELECT COUNT(*) FROM receipts) AS replays
      FROM invoice FULL JOIN paid USING(invoice)`);
    assert.equal(audit.invalid, 0);
    assert.ok(audit.unpaid > 0 && audit.partial > 0 && audit.replays > 0);
  } finally {
    await db.close();
  }
});

test('browser warehouse preserves sample provenance, missing values and repeat-load semantics', async () => {
  const engine = path.join(root, 'docs/gitbook/assets/lab01-practice/pglite/index.js');
  const { PGlite } = await import(pathToFileURL(engine).href);
  const db = new PGlite();
  try {
    const stage = await fs.readFile(path.join(root, 'labs/03-dwh-etl/sql/01_stage.sql'), 'utf8');
    const warehouse = await fs.readFile(path.join(root, 'labs/03-dwh-etl/sql/02_dwh.sql'), 'utf8');
    await db.exec(stage);
    await db.exec(warehouse);
    const stats = await db.exec(`SELECT source_code, count(*) FROM stage_schema.usage GROUP BY source_code ORDER BY source_code;
      SELECT count(*) FROM dwh_schema.fact_usage;
      SELECT source_code, cost_basis FROM dwh_schema.dim_source ORDER BY source_code;
      SELECT cost_usd, total_tokens, token_consistent, quality_flags, status
      FROM dwh_schema.fact_usage WHERE batch_id='dk-sample-v1' AND row_no=4;`, { rowMode: 'array' });
    assert.deepEqual(stats[0].rows, [['DATAIKU', 5], ['SNOWFLAKE', 5]]);
    assert.deepEqual(stats[1].rows, [[10]]);
    assert.deepEqual(stats[2].rows, [['DATAIKU', 'Estimated USD'], ['SNOWFLAKE', 'Reported USD']]);
    assert.deepEqual(stats[3].rows[0].slice(0, 3), [null, null, null]);
    assert.ok(stats[3].rows[0][3].includes('MISSING_COST'));
    assert.ok(stats[3].rows[0][3].includes('MISSING_TOTAL_TOKENS'));
    assert.ok(stats[3].rows[0][3].includes('STATUS_UNAVAILABLE'));
    assert.equal(stats[3].rows[0][4], null);

    // Views reflect a source correction; a repeat of the supplied fixed-batch
    // DO NOTHING load skips the old fact instead of propagating the change.
    await db.exec("UPDATE src_schema.dataiku_raw SET estimated_cost_usd='0.123' WHERE batch_id='dk-sample-v1' AND row_no=1");
    await db.exec(warehouse);
    const correction = (await db.exec(`SELECT
      (SELECT cost_usd FROM stage_schema.usage WHERE batch_id='dk-sample-v1' AND row_no=1),
      (SELECT cost_usd FROM dwh_schema.fact_usage WHERE batch_id='dk-sample-v1' AND row_no=1),
      (SELECT count(*) FROM dwh_schema.fact_usage);`, { rowMode: 'array' }))[0];
    assert.equal(Number(correction.rows[0][0]), 0.123);
    assert.equal(Number(correction.rows[0][1]), 0.008205);
    assert.equal(correction.rows[0][2], 10);

    await db.exec("UPDATE src_schema.dataiku_raw SET estimated_cost_usd='not-a-number' WHERE batch_id='dk-sample-v1' AND row_no=1");
    const invalid = (await db.exec("SELECT cost_usd, invalid_number FROM stage_schema.usage WHERE batch_id='dk-sample-v1' AND row_no=1", { rowMode: 'array' }))[0];
    assert.deepEqual(invalid.rows, [[null, true]]);
  } finally {
    await db.close();
  }
});
