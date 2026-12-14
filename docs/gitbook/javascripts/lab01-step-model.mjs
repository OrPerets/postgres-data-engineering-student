/* Pure learning-state, result-comparison and window inspection helpers. */
const numericTypes = new Set([20, 21, 23, 700, 701, 1700]);

function decimal(value) {
  const match = String(value).match(/^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
  if (!match || !(match[2] || match[3])) return String(value);
  let digits = (match[2] + (match[3] || '')).replace(/^0+/, '') || '0';
  if (digits === '0') return '0';
  let exponent = Number(match[4] || 0) - (match[3] || '').length;
  while (digits.endsWith('0')) { digits = digits.slice(0, -1); exponent++; }
  return `${match[1] === '-' ? '-' : ''}${digits}e${exponent}`;
}

function canonical(value, type) {
  if (value === null) return ['null'];
  if (numericTypes.has(type) || (!type && typeof value === 'number')) return ['numeric', decimal(value)];
  if (type === 1082) return ['date', value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10)];
  if (value instanceof Date) return ['date-time', value.toISOString()];
  return [typeof value, value];
}

export function compareResults(actual, expected, { columns = expected.fields, ordered = false } = {}) {
  if (JSON.stringify(actual.fields) !== JSON.stringify(columns)) {
    return { passed: false, message: `Return these columns in this order: ${columns.join(', ')}. Check your SELECT list and aliases.` };
  }
  const key = (row, result) => JSON.stringify(row.map((value, i) => canonical(value, result.fieldTypes?.[i])));
  const actualRows = actual.rows.map(row => key(row, actual));
  const expectedRows = expected.rows.map(row => key(row, expected));
  const counts = rows => { const map = new Map(); rows.forEach(row => map.set(row, (map.get(row) || 0) + 1)); return map; };
  const got = counts(actualRows), want = counts(expectedRows);
  let missing = 0, extra = 0;
  want.forEach((count, row) => { missing += Math.max(0, count - (got.get(row) || 0)); });
  got.forEach((count, row) => { extra += Math.max(0, count - (want.get(row) || 0)); });
  if (missing || extra) {
    return { passed: false, message: `Expected ${expected.rows.length} rows; your query returned ${actual.rows.length}. ${missing} expected rows are missing or have different values; ${extra} returned rows are extra or have different values. Check the row meaning, duplicate rows, and NULL versus zero.` };
  }
  if (ordered && actualRows.some((row, i) => row !== expectedRows[i])) {
    return { passed: false, message: 'The values match, but their order differs. Check the final ORDER BY, including the requested tie-breaker.' };
  }
  return { passed: true, message: 'Matches the expected result for this practice case.' };
}

export function cleanProgress(raw, activities) {
  const state = { drafts: {}, help: {}, passed: {}, predictions: {}, active: activities[0]?.id || '' };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return state;
  for (const activity of activities) {
    const id = activity.id;
    const draft = raw.drafts?.[id];
    if (typeof draft === 'string' && draft.length <= 50000) state.drafts[id] = draft;
    const help = raw.help?.[id];
    if (help && typeof help === 'object') state.help[id] = { hints: Number.isInteger(help.hints) ? Math.max(0, Math.min(3, help.hints)) : 0, solution: help.solution === true };
    if (help?.inspected === true) state.help[id].inspected = true;
    const pass = raw.passed?.[id];
    if (pass && typeof pass.sql === 'string' && pass.sql.length <= 50000) state.passed[id] = { sql: pass.sql, independent: pass.independent === true && !state.help[id]?.hints && !state.help[id]?.solution && !state.help[id]?.inspected };
    const prediction = raw.predictions?.[id];
    if (activity.prediction && Number.isInteger(prediction?.choice) && prediction.choice >= 0 && prediction.choice < activity.prediction.choices.length) {
      state.predictions[id] = { choice: prediction.choice, attempts: Number.isInteger(prediction.attempts) ? Math.max(1, prediction.attempts) : 1 };
    }
  }
  if (activities.some(activity => activity.id === raw.active)) state.active = raw.active;
  return state;
}

/* Rows are authored, explicitly ordered SQL results. No execution-plan simulation. */
export function traceMembership(rows, index, trace) {
  if (!rows[index]) return [];
  const current = rows[index];
  const partition = rows.map((row, i) => ({ row, i })).filter(({ row }) => row[trace.partitionColumn] === current[trace.partitionColumn]);
  const position = partition.findIndex(({ i }) => i === index);
  if (trace.mode === 'partition') return partition.map(({ i }) => i);
  if (trace.mode === 'previous') return position > 0 ? [partition[position - 1].i] : [];
  if (trace.mode === 'moving3') return partition.slice(Math.max(0, position - 2), position + 1).map(({ i }) => i);
  if (trace.mode === 'peers') {
    const dateKey = value => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
    return partition.filter(({ row }) => dateKey(row[trace.dateColumn]) <= dateKey(current[trace.dateColumn])).map(({ i }) => i);
  }
  return partition.slice(0, position + 1).map(({ i }) => i);
}
