'use strict';

const crypto = require('crypto');
const store = require('./store');

function getStore(storeOverride) {
  return storeOverride || store;
}

const SAVED_ID_RE = /^[A-Za-z0-9_-]+$/;

// Kept for backwards compatibility; saved scripts are now stored in Postgres.
async function ensureSavedDir(storeOverride) {
  await getStore(storeOverride).ensureStoreTables();
}

function savedError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function validateSavedId(id) {
  const clean = String(id == null ? '' : id);
  if (!clean || !SAVED_ID_RE.test(clean) || clean.includes('..')) {
    throw savedError('Invalid saved script id', 'INVALID_ID');
  }
  return { id: clean };
}

function generateId() {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  return `${stamp}-${crypto.randomBytes(4).toString('hex')}`;
}

function cleanScriptName(input, fallback) {
  let name = String(input == null ? '' : input)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!name) {
    name = String(fallback == null ? '' : fallback)
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
  }
  return name || 'Saved Script';
}

function templatesFromResult(result, mode) {
  if (mode === 'all' || Array.isArray(result.templates)) {
    return (result.templates || []).map((tpl) => ({
      id: tpl.templateId || tpl.id || tpl.templateName || tpl.name || '',
      name: tpl.templateName || tpl.name || tpl.templateId || tpl.id || '',
      displayName: tpl.displayName || String(tpl.templateName || tpl.name || '').replace(/_/g, ' '),
    }));
  }
  return [
    {
      id: result.templateId || '',
      name: result.templateName || result.templateId || '',
      displayName: result.displayName || String(result.templateName || result.templateId || '').replace(/_/g, ' '),
    },
  ];
}

function countResultFiles(result, mode) {
  if (mode === 'all' || Array.isArray(result.templates)) {
    return (result.templates || []).reduce((sum, tpl) => sum + ((tpl.files && tpl.files.length) || 0), 0);
  }
  return (result.files && result.files.length) || 0;
}

function recordSummary(record) {
  return {
    id: record.id,
    name: record.name,
    schoolName: record.schoolName || '',
    createdAt: record.createdAt,
    mode: record.mode,
    templates: record.templates || [],
    templateCount: (record.templates || []).length,
    fileCount: countResultFiles(record.result || {}, record.mode),
  };
}

async function saveGeneratedScript({ name, values, result, mode }, storeOverride) {
  const db = getStore(storeOverride);
  await db.ensureStoreTables();
  const id = generateId();
  const createdAt = new Date().toISOString();
  const schoolName = String(
    (result && result.schoolName) || (values && values['SCHOOL NAME']) || ''
  ).trim();
  const templates = templatesFromResult(result || {}, mode);
  const fallbackName =
    schoolName ||
    (templates.length === 1 ? templates[0].displayName : `${templates.length} templates script`) ||
    'Saved Script';
  const record = {
    id,
    name: cleanScriptName(name, fallbackName),
    createdAt,
    schoolName,
    mode: mode === 'all' ? 'all' : 'single',
    templates,
    values: values || {},
    result: result || {},
  };
  await db.query(
    `INSERT INTO dashboard_saved_scripts (id, data, created_at)
     VALUES ($1, $2::jsonb, $3::timestamptz)`,
    [id, JSON.stringify(record), createdAt]
  );
  return recordSummary(record);
}

async function listSavedScripts(query, storeOverride) {
  const res = await getStore(storeOverride).query(
    `SELECT data FROM dashboard_saved_scripts
     ORDER BY data->>'createdAt' DESC NULLS LAST, created_at DESC`
  );
  const records = [];
  for (const row of res.rows) {
    const record = row.data;
    if (record && record.id && SAVED_ID_RE.test(record.id)) records.push(record);
  }
  const q = String(query || '').trim().toLowerCase();
  const filtered = q
    ? records.filter((r) => String(r.name || '').toLowerCase().includes(q))
    : records;
  return filtered.map(recordSummary);
}

async function getSavedScript(id, storeOverride) {
  const { id: clean } = validateSavedId(id);
  const res = await getStore(storeOverride).query('SELECT data FROM dashboard_saved_scripts WHERE id = $1', [clean]);
  if (!res.rows.length) throw savedError('Saved script nahi mili', 'NOT_FOUND');
  return res.rows[0].data;
}

async function deleteSavedScript(id, storeOverride) {
  const { id: clean } = validateSavedId(id);
  const res = await getStore(storeOverride).query('DELETE FROM dashboard_saved_scripts WHERE id = $1 RETURNING id', [clean]);
  if (!res.rows.length) throw savedError('Saved script nahi mili', 'NOT_FOUND');
  return { id: clean };
}

function buildSavedZipEntries(record, templateFilter) {
  const result = record.result || {};
  const folder = result.folderName || 'school';
  const entries = [];
  const filter = templateFilter ? String(templateFilter) : '';
  if (record.mode === 'single') {
    if (filter && filter !== result.templateName && filter !== result.templateId) return null;
    for (const file of result.files || []) {
      entries.push({ name: `${folder}/${file.name}`, content: file.content });
    }
    return { entries, templateName: result.templateName || record.templates?.[0]?.name || '' };
  }
  const allTemplates = result.templates || [];
  let chosen = allTemplates;
  if (filter) {
    chosen = allTemplates.filter((tpl) => tpl.templateName === filter || tpl.templateId === filter);
    if (!chosen.length) return null;
  }
  for (const tpl of chosen) {
    const tplName = tpl.templateName || tpl.templateId || 'template';
    for (const file of tpl.files || []) {
      entries.push({ name: `${folder}/${tplName}/${file.name}`, content: file.content });
    }
  }
  return {
    entries,
    templateName: filter && chosen.length === 1 ? chosen[0].templateName || chosen[0].templateId : '',
  };
}

module.exports = {
  ensureSavedDir,
  saveGeneratedScript,
  listSavedScripts,
  getSavedScript,
  deleteSavedScript,
  buildSavedZipEntries,
  recordSummary,
};
