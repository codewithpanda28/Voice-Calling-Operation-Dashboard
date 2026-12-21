'use strict';

const fs = require('fs');
const path = require('path');

const CONFIRM_RE = /^CONFIRM\b/i;
const PLACEHOLDER_CHARS_RE = /^[A-Z0-9 .,\/–—\-]+$/;
const SAMPLE_VARS = {
  '{customerName}': 'Rakesh',
  '{studentName}': 'Aarav',
  '{studentClass}': 'class five',
  '{customerPhone}': '9876543210',
};

const CONTENT_FILE_ORDER = [
  'script.template.md',
  'intro.template.md',
  'knowledge_base.template.md',
  'analysis.template.md',
];

function isPlaceholderToken(rawToken) {
  if (typeof rawToken !== 'string') return false;
  const token = rawToken.trim();
  if (!token) return false;
  if (CONFIRM_RE.test(token)) return false;
  // Allow the common spoken variants: "[ADMISSION RANGE — spoken]" / "[SCHOOL TIMINGS — spoken]"
  let base = token;
  const spokenMatch = token.match(/^(.*?)(?:\s*[—–-]\s*|\s+)(spoken)$/i);
  if (spokenMatch) base = spokenMatch[1].trim();
  if (!base || !/[A-Z]/.test(base)) return false;
  if (!PLACEHOLDER_CHARS_RE.test(base)) return false;
  return true;
}

function extractPlaceholders(text) {
  const out = [];
  const seen = new Set();
  const re = /\[([^\[\]\n]+)\](?!\()/g;
  let m;
  while ((m = re.exec(text))) {
    const token = m[1].trim();
    if (!isPlaceholderToken(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

function prettifyToken(token) {
  const spoken = /\bspoken$/i.test(token);
  let base = token.replace(/\s*[—–-]\s*spoken$/i, '').replace(/\bspoken$/i, '').trim();
  base = base
    .split(/\s+/)
    .map((word) => {
      if (/^[A-Z0-9]{2,}$/.test(word) && word.length <= 4) return word; // keep CBSE/ICSE-ish acronyms
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
  if (spoken) base += ' — spoken';
  return base;
}

function countLines(text) {
  if (!text) return 0;
  return text.split(/\r?\n/).length;
}

function slugify(input) {
  const slug = String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'school';
}

function parseDescription(clientDataText, fallback) {
  const firstHeading = String(clientDataText || '')
    .split(/\r?\n/)
    .find((line) => line.trim().startsWith('#'));
  if (firstHeading) {
    let title = firstHeading.replace(/^#+\s*/, '').trim();
    title = title.replace(/^\[[^\]]+\]\s*[—–-]\s*/, '');
    title = title.replace(/:\s*Client Data.*$/i, '').trim();
    title = title.replace(/\s*\(fill this\)\s*$/i, '').trim();
    if (title) return title;
  }
  return fallback;
}

const FALLBACK_DESCRIPTIONS = {
  Fee_Reminder: [
    'Parents ko school fees ki polite reminder call.',
    'Agent fee due ki yaad dilati hai, parent se payment ka time poochhti hai aur note karti hai.',
    'Fee amount {DueAmount} variable se aata hai; discount / late fee / online link par [CONFIRM] safe line.',
    '2–3 minute ki Hinglish call — school staff jaisa apnapan, koi dabaav nahi.',
  ].join('\n'),
  Parent_Feedback: [
    'Parents se bachche ki padhai, exam aur school ke baare me feedback call.',
    'Chaar kaam: padhai kaise chal rahi hai, exam kaisa gaya, school ke baare me raay, aur kya sudhar chahiye.',
    'Parent ki baat sunkar note ki jaati hai, readback kar ke confirm hota hai aur school office tak pahunchaya jaata hai.',
    '2–3 minute ki Hinglish call — koi fees ya admission ki baat nahi.',
  ].join('\n'),
  Parent_Feedback_Overall: [
    'Parents se detailed feedback call — padhai, exam, school raay, sudhar aur admission queries.',
    'Paanch kaam + overall feedback ke 4 areas: Admin (teachers/faculty), Accounts (fees payment), Admissions (classes), Academics (parents & students).',
    'Admission ke sawal (registration, entrance, date, TC, fees) par safe jawab + admission contact number.',
    '3–5 minute ki Hinglish call — readback ke saath poora feedback note hota hai.',
  ].join('\n'),
  Academics_Feedback: [
    'Academics Department ki taraf se parents aur age-appropriate students se feedback call.',
    '7 client-given sawal: teaching quality, Smart Classroom/ABL, Science/Computer/Robotics/STEAM labs, skill programmes, academic updates, co-curricular activities, overall facilities + improvement.',
    'Har jawab note hota hai (positive / negative / suggestion) aur Academics Department tak pahunchaya jaata hai.',
    'Hinglish call — school ke paas jo programme na ho uske liye [CONFIRM] safe line.',
  ].join('\n'),
  Admission_Calling: [
    'Admission enquiry leads (Instagram/Facebook enquiry) ko call — 3 basic details lene ke liye.',
    'Parent ka naam, city/area aur admission class (Nursery se Class 9 jaisa range) poochhti hai.',
    'Phir school ka short intro 3 chhote parts me (board/est. year, facilities/activities, boarding/vision) + current school poochna.',
    'Thank you closing; fees, seat ya admission ki koi guarantee nahi — hamari team aage contact karti hai.',
  ].join('\n'),
  Uniform_Reminder: [
    'Parents ko school uniform ki polite reminder call (Hindi / Devanagari).',
    'Pehle parent confirm, phir reason poochhna: bachcha aaj poori uniform me kyun nahi aaya (wash / uniform nahi hai / bhool gaya).',
    'Har jawab ka client-given soft line, phir uniform ki importance ka reminder + kal se dhyan rakhne ki confirmation.',
    '1–2 minute ki Hindi call — closing line client ki di hui.',
  ].join('\n'),
};

function cleanDescriptionText(text) {
  const lines = String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.join('\n');
}

function readTemplateDescription(dir, dirName, clientDataText) {
  const txtPath = path.join(dir, 'description.txt');
  try {
    if (fs.existsSync(txtPath) && fs.statSync(txtPath).isFile()) {
      const desc = cleanDescriptionText(fs.readFileSync(txtPath, 'utf8'));
      if (desc) return desc;
    }
  } catch {
    /* ignore unreadable description.txt */
  }

  const metaPath = path.join(dir, 'meta.json');
  try {
    if (fs.existsSync(metaPath) && fs.statSync(metaPath).isFile()) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta && typeof meta.description === 'string') {
        const desc = cleanDescriptionText(meta.description);
        if (desc) return desc;
      }
    }
  } catch {
    /* ignore invalid meta.json */
  }

  if (FALLBACK_DESCRIPTIONS[dirName]) return FALLBACK_DESCRIPTIONS[dirName];
  return parseDescription(clientDataText, `${dirName.replace(/_/g, ' ')} ke liye school script template.`);
}

function parseClientDataRows(clientDataText) {
  const rows = [];
  const lines = String(clientDataText || '').split(/\r?\n/);
  for (const line of lines) {
    if (!line.includes('|')) continue;
    const trimmed = line.trim();
    const parts = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|');
    if (parts.length < 2) continue;
    const field = parts[0].trim();
    const value = parts.slice(1).join('|').trim();
    if (!field || !value) continue;
    if (/^field$/i.test(field) || /^value$/i.test(value)) continue;
    if (/^:?-{2,}/.test(field) || /^-{2,}/.test(value)) continue;
    const tokens = extractPlaceholders(value);
    if (!tokens.length) continue; // fixed literal row (e.g. Language)

    const hintMatch = value.match(/\(e\.g\.\s*([^)]*)\)/i);
    const hint = hintMatch ? hintMatch[1].trim() : '';

    let labels = tokens.map(() => field);
    if (tokens.length > 1) {
      const splitFields = field.split('/').map((s) => s.trim()).filter(Boolean);
      if (splitFields.length === tokens.length) {
        const firstWord = splitFields[0].split(/\s+/)[0];
        labels = splitFields.map((part, idx) => {
          if (idx > 0 && firstWord && !part.toLowerCase().startsWith(firstWord.toLowerCase())) {
            return `${firstWord} ${part}`;
          }
          return part;
        });
      } else {
        labels = tokens.map((token) => `${field} (${prettifyToken(token)})`);
      }
    }

    tokens.forEach((token, idx) => {
      rows.push({ token, label: labels[idx] || field, hint });
    });
  }
  return rows;
}

function getTemplatesRoot() {
  return path.join(__dirname, '..', 'templates');
}

function listTemplateDirNames() {
  const root = getTemplatesRoot();
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => !name.startsWith('.'))
    .filter((name) => {
      const dir = path.join(root, name);
      try {
        return fs.readdirSync(dir).some((file) => file.endsWith('.template.md'));
      } catch {
        return false;
      }
    })
    .sort((a, b) => a.localeCompare(b));
}

function orderContentFiles(fileNames) {
  const present = [...fileNames];
  const ordered = [];
  for (const name of CONTENT_FILE_ORDER) {
    if (present.includes(name)) {
      ordered.push(name);
    }
  }
  for (const name of present.sort((a, b) => a.localeCompare(b))) {
    if (!ordered.includes(name)) ordered.push(name);
  }
  return ordered;
}

function loadTemplate(dirName) {
  const root = getTemplatesRoot();
  const dir = path.join(root, dirName);
  if (!dir.startsWith(root + path.sep)) throw new Error('Invalid template');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('Template not found');

  const allFiles = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b));

  const clientDataFile = allFiles.find((file) => file === 'client_data.template.md');
  const clientDataText = clientDataFile ? fs.readFileSync(path.join(dir, clientDataFile), 'utf8') : '';
  const clientDataRows = parseClientDataRows(clientDataText);

  const contentFileNames = orderContentFiles(
    allFiles.filter((file) => file.endsWith('.template.md') && file !== 'client_data.template.md')
  );

  const contentFiles = contentFileNames.map((name) => {
    const text = fs.readFileSync(path.join(dir, name), 'utf8');
    return { name, text, tokens: extractPlaceholders(text) };
  });

  const usedTokensOrdered = [];
  const usedSet = new Set();
  for (const file of contentFiles) {
    for (const token of file.tokens) {
      if (!usedSet.has(token)) {
        usedSet.add(token);
        usedTokensOrdered.push(token);
      }
    }
  }

  // Build fields from client_data rows first, then content-only placeholders.
  const fieldMap = new Map();
  const orderedTokens = [];
  for (const row of clientDataRows) {
    if (!fieldMap.has(row.token)) {
      fieldMap.set(row.token, {
        token: row.token,
        label: row.label,
        hint: row.hint || '',
        required: usedSet.has(row.token),
        source: 'client_data',
      });
      orderedTokens.push(row.token);
    } else {
      const existing = fieldMap.get(row.token);
      if (!existing.hint && row.hint) existing.hint = row.hint;
      if (usedSet.has(row.token)) existing.required = true;
    }
  }
  for (const token of usedTokensOrdered) {
    if (!fieldMap.has(token)) {
      fieldMap.set(token, {
        token,
        label: prettifyToken(token),
        hint: '',
        required: true,
        source: 'content',
      });
      orderedTokens.push(token);
    }
  }

  const fields = orderedTokens.map((token) => fieldMap.get(token));

  return {
    id: dirName,
    name: dirName,
    displayName: dirName.replace(/_/g, ' '),
    description: readTemplateDescription(dir, dirName, clientDataText),
    files: allFiles,
    contentFiles,
    usedTokens: usedTokensOrdered,
    fields,
    clientDataRows,
  };
}

function loadAllTemplates() {
  return listTemplateDirNames().map((name) => loadTemplate(name));
}

function listTemplatesSummary() {
  return loadAllTemplates().map((tpl) => ({
    id: tpl.id,
    name: tpl.name,
    displayName: tpl.displayName,
    description: tpl.description,
    files: tpl.files,
    generatedFiles: tpl.contentFiles.map((f) => ({
      template: f.name,
      output: f.name.replace(/\.template\.md$/, '.md'),
    })),
    fieldCount: tpl.fields.length,
    requiredCount: tpl.fields.filter((f) => f.required).length,
    requiredFields: tpl.fields.filter((f) => f.required).map((f) => f.token),
  }));
}

function getAllScriptsMeta(templates) {
  const globalMeta = new Map();
  const tokenOrder = [];
  const seen = new Set();

  // Labels/hints from every client_data file (sorted template order).
  for (const tpl of templates) {
    for (const row of tpl.clientDataRows) {
      if (!globalMeta.has(row.token)) {
        globalMeta.set(row.token, { label: row.label, hint: row.hint || '' });
        if (!seen.has(row.token)) {
          seen.add(row.token);
          tokenOrder.push(row.token);
        }
      } else if (!globalMeta.get(row.token).hint && row.hint) {
        globalMeta.get(row.token).hint = row.hint;
      }
    }
  }

  const contentTokens = [];
  const contentSeen = new Set();
  for (const tpl of templates) {
    for (const token of tpl.usedTokens) {
      if (!contentSeen.has(token)) {
        contentSeen.add(token);
        contentTokens.push(token);
      }
    }
  }

  // Keep client_data-derived order, then content-only extras; union is content placeholders.
  const orderedUnion = [];
  const unionSet = new Set(contentTokens);
  for (const token of tokenOrder) {
    if (unionSet.has(token)) orderedUnion.push(token);
  }
  for (const token of contentTokens) {
    if (!orderedUnion.includes(token)) orderedUnion.push(token);
  }

  const fields = orderedUnion.map((token) => {
    const meta = globalMeta.get(token);
    const usedIn = templates.filter((tpl) => tpl.usedTokens.includes(token)).map((tpl) => tpl.id);
    return {
      token,
      label: meta ? meta.label : prettifyToken(token),
      hint: meta ? meta.hint : '',
      required: true,
      usedIn,
    };
  });

  return { fields, unionTokens: orderedUnion };
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function applyValues(text, values, fieldTokens, replacedSet) {
  const tokens = [...fieldTokens].sort((a, b) => b.length - a.length);
  if (!tokens.length) return String(text);
  const pattern = new RegExp('\\[(' + tokens.map(escapeRegex).join('|') + ')\\]', 'g');
  return String(text).replace(pattern, (match, token) => {
    const value = values[token];
    if (value === undefined || value === null) return match;
    const str = String(value).trim();
    if (!str) return match;
    if (replacedSet) replacedSet.add(token);
    return str;
  });
}

function normalizeMessage(lines) {
  const cleaned = lines
    .map((line) => line.replace(/^\s*>\s?/, '').trim())
    .filter((line) => line.length > 0);
  return cleaned.join(' ').replace(/[ \t]+/g, ' ').trim();
}

function collectFieldMessage(lines, startIdx) {
  let i = startIdx;
  while (i < lines.length) {
    const line = lines[i];
    if (/^#+\s/.test(line)) return '';
    if (/^\s*```/.test(line)) {
      const block = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        block.push(lines[i]);
        i++;
      }
      return normalizeMessage(block);
    }
    if (/^\s*>\s?/.test(line)) {
      const block = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        block.push(lines[i]);
        i++;
      }
      return normalizeMessage(block);
    }
    if (line.trim() !== '') {
      if (/^\s*[-*+]\s/.test(line) || /^\s*\|/.test(line)) return '';
      return normalizeMessage([line]);
    }
    i++;
  }
  return '';
}

function parseIntroMessages(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');

  function extractProperty(field) {
    const re = new RegExp('^\\s*' + field + '\\s*:\\s*(.*)$', 'i');
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(re);
      if (!m) continue;
      const inline = normalizeMessage([m[1]]);
      if (inline) return inline;
      const collected = collectFieldMessage(lines, i + 1);
      if (collected) return collected;
    }
    return '';
  }

  function extractHeading(pattern) {
    for (let i = 0; i < lines.length; i++) {
      if (!/^#+\s/.test(lines[i])) continue;
      if (!pattern.test(lines[i])) continue;
      const collected = collectFieldMessage(lines, i + 1);
      if (collected) return collected;
    }
    return '';
  }

  const initialGreeting = extractProperty('initialGreeting') || extractHeading(/initialGreeting/i);
  const firstTurn = extractProperty('firstTurn') || extractHeading(/first[\s_-]*turn/i);
  return { initialGreeting, firstTurn };
}

function buildFileObject(outName, rendered, isTest) {
  const file = {
    name: outName,
    content: rendered,
    lines: countLines(rendered),
    isTest: Boolean(isTest),
  };
  if (/^intro(?:_test)?\.md$/.test(outName)) {
    file.introMessages = parseIntroMessages(rendered);
  }
  return file;
}

function applySampleVariables(text) {
  let output = text;
  for (const [key, sample] of Object.entries(SAMPLE_VARS)) {
    output = output.split(key).join(sample);
  }
  return output;
}

function findUnknownRemaining(text) {
  const unknown = [];
  const seen = new Set();
  const re = /\[([^\[\]\n]+)\](?!\()/g;
  let m;
  while ((m = re.exec(text))) {
    const token = m[1].trim();
    if (!isPlaceholderToken(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    unknown.push(token);
  }
  return unknown;
}

function validateRequired(fields, values) {
  const missing = [];
  for (const field of fields) {
    if (!field.required) continue;
    const val = values ? values[field.token] : '';
    if (val === undefined || val === null || !String(val).trim()) {
      missing.push(field.token);
    }
  }
  return missing;
}

function generateForTemplate(tpl, values) {
  const missing = validateRequired(tpl.fields, values);
  if (missing.length) {
    const err = new Error('Required fields missing');
    err.code = 'MISSING_FIELDS';
    err.missing = missing;
    err.templateId = tpl.id;
    throw err;
  }

  const fieldTokens = tpl.fields.map((f) => f.token);
  const replacedSet = new Set();
  const baseFiles = [];
  const testFiles = [];
  const warnings = [];

  for (const file of tpl.contentFiles) {
    const outName = file.name.replace(/\.template\.md$/, '.md');
    const rendered = applyValues(file.text, values, fieldTokens, replacedSet);
    baseFiles.push(buildFileObject(outName, rendered, false));

    const remaining = findUnknownRemaining(rendered);
    for (const token of remaining) {
      warnings.push(`${outName}: [${token}] abhi bhi bacha hua hai`);
    }

    if (outName === 'script.md' || outName === 'intro.md') {
      const testContent = applySampleVariables(rendered);
      testFiles.push(buildFileObject(outName.replace(/\.md$/, '_test.md'), testContent, true));
    }
  }

  return {
    templateId: tpl.id,
    templateName: tpl.name,
    displayName: tpl.displayName,
    description: tpl.description,
    files: [...baseFiles, ...testFiles],
    warnings,
  };
}

function generateSingle(templateId, values) {
  const tpl = loadTemplate(templateId);
  const result = generateForTemplate(tpl, values || {});
  const schoolName = (values && values['SCHOOL NAME']) || '';
  return {
    ...result,
    folderName: slugify(schoolName),
    schoolName: String(schoolName || '').trim(),
  };
}

function generateAll(values) {
  const templates = loadAllTemplates();
  const meta = getAllScriptsMeta(templates);
  const missing = validateRequired(meta.fields, values || {});
  if (missing.length) {
    const err = new Error('Required fields missing');
    err.code = 'MISSING_FIELDS';
    err.missing = missing;
    throw err;
  }

  const results = templates.map((tpl) => {
    // Only tokens relevant to this template are in tpl.fields; but all union values passed.
    const result = generateForTemplate(tpl, values || {});
    return result;
  });
  const schoolName = (values && values['SCHOOL NAME']) || '';
  const warnings = [];
  for (const r of results) {
    for (const w of r.warnings) warnings.push(`${r.templateName}: ${w}`);
  }
  return {
    folderName: slugify(schoolName),
    schoolName: String(schoolName || '').trim(),
    fields: meta.fields,
    templates: results.map((r) => ({ ...r, warnings: r.warnings })),
    warnings,
  };
}

function collectZipEntries(result, mode) {
  const entries = [];
  if (mode === 'single') {
    const base = result.folderName || 'school';
    for (const file of result.files) {
      entries.push({ name: `${base}/${file.name}`, content: file.content });
    }
  } else {
    const base = result.folderName || 'school';
    for (const tpl of result.templates) {
      for (const file of tpl.files) {
        entries.push({ name: `${base}/${tpl.templateName}/${file.name}`, content: file.content });
      }
    }
  }
  return entries;
}

module.exports = {
  isPlaceholderToken,
  extractPlaceholders,
  prettifyToken,
  slugify,
  loadTemplate,
  loadAllTemplates,
  listTemplatesSummary,
  getAllScriptsMeta,
  parseIntroMessages,
  generateSingle,
  generateAll,
  collectZipEntries,
  validateRequired,
  SAMPLE_VARS,
};
