// Builds "SET col1 = $2, col2 = $3" for PATCH-style updates from an object of
// { jsProperty: value }. Only properties listed in `columnMap` are allowed, so a
// client can never choose an arbitrary column name (column names cannot be
// parameterised, so this whitelist is what keeps dynamic SQL safe).
function buildUpdateSet(changes, columnMap, firstParamIndex) {
  const assignments = [];
  const values = [];
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined || !Object.hasOwn(columnMap, key)) continue; // not inherited keys like 'constructor'
    values.push(value);
    assignments.push(`${columnMap[key]} = $${firstParamIndex + values.length - 1}`);
  }
  return { setClause: assignments.join(', '), values };
}

// Escapes % and _ so user text is matched literally inside LIKE/ILIKE patterns.
function escapeLike(text) {
  return text.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

module.exports = { buildUpdateSet, escapeLike };
