'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SAVED_DIR = path.join(__dirname, '..', 'data', 'saved_scripts');
const SAVED_ID_RE = /^[A-Za-z0-9_-]+$/;

function ensureSavedDir() {
  if (!fs.existsSync(SAVED_DIR)) {
    fs.mkdirSync(SAVED_DIR, { recursive: true });
  }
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
  const filePath = path.join(SAVED_DIR, `${clean}.json`);
  if (!filePath.startsWith(SAVED_DIR + path.sep)) {
    throw savedError('Invalid saved script path', 'INVALID_ID');
  }
  return { id: clean, filePath };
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

function saveGeneratedScript({ name, values, result, mode }) {
  ensureSavedDir();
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
  const { filePath } = validateSavedId(id);
  fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');
  return recordSummary(record);
}

function listSavedScripts(query) {
  if (!fs.existsSync(SAVED_DIR)) return [];
  let files = [];
  try {
    files = fs.readdirSync(SAVED_DIR).filter((file) => file.endsWith('.json'));
  } catch {
    return [];
  }
  const records = [];
  for (const file of files) {
    try {
      const raw = fs.readFileSync(path.join(SAVED_DIR, file), 'utf8');
      const record = JSON.parse(raw);
      if (record && record.id && SAVED_ID_RE.test(record.id)) {
        records.push(record);
      }
    } catch {
      /* skip unreadable/corrupt saved file */
    }
  }
  records.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const q = String(query || '').trim().toLowerCase();
  const filtered = q
    ? records.filter((r) => String(r.name || '').toLowerCase().includes(q))
    : records;
  return filtered.map(recordSummary);
}

function getSavedScript(id) {
  const { filePath } = validateSavedId(id);
  if (!fs.existsSync(filePath)) throw savedError('Saved script nahi mili', 'NOT_FOUND');
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    throw savedError('Saved script read nahi hui', 'NOT_FOUND');
  }
}

function deleteSavedScript(id) {
  const { id: clean, filePath } = validateSavedId(id);
  if (!fs.existsSync(filePath)) throw savedError('Saved script nahi mili', 'NOT_FOUND');
  fs.unlinkSync(filePath);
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
  SAVED_DIR,
  ensureSavedDir,
  saveGeneratedScript,
  listSavedScripts,
  getSavedScript,
  deleteSavedScript,
  buildSavedZipEntries,
  recordSummary,
};
