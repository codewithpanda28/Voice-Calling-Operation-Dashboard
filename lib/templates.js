'use strict';

const fs = require('fs');
const path = require('path');
const store = require('./store');

const CONFIRM_RE = /^CONFIRM\b/i;
const PLACEHOLDER_CHARS_RE = /^[A-Z0-9 .,\/–—\-]+$/;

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

const ENGINE_VARIABLE_MEANINGS = {
  '{customerName}': 'Parent ka naam (customer ka naam)',
  '{customerPhone}': 'Parent ka phone number (sirf reference — bolna nahi)',
  '{studentName}': 'Bachche ka naam',
  '{studentClass}': 'Bachche ki class',
  '{DueAmount}': 'Due fee amount',
  '{productName}': 'Product/service ka naam',
  '{orderAmount}': 'Order amount',
  '{orderNumber}': 'Order number',
  '{orderTotal}': 'Order total',
  '{city}': 'City',
  '{address}': 'Address',
  '{order_date}': 'Order date',
  '{order_id}': 'Order ID',
  '{repeat_order_dates}': 'Repeat order dates',
  '{repeat_order_count}': 'Repeat order count',
};

function extractEngineVariables(text) {
  const out = [];
  const seen = new Set();
  const re = /\{[a-zA-Z][a-zA-Z0-9]*\}/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const name = m[0];
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

function variableMeta(name) {
  return {
    name,
    meaning: ENGINE_VARIABLE_MEANINGS[name] || 'Engine variable',
  };
}

function variablesFromTemplates(templates) {
  const out = [];
  const seen = new Set();
  for (const tpl of templates) {
    for (const variable of tpl.variables || []) {
      if (seen.has(variable.name)) continue;
      seen.add(variable.name);
      out.push(variable);
    }
  }
  return out;
}

function countLines(text) {
  if (!text) return 0;
  return text.split(/\r?\n/).length;
}

function stripInlineMarkdown(line) {
  const codes = [];
  let text = String(line == null ? '' : line).replace(/`([^`]+)`/g, (m, code) => {
    codes.push(code);
    return `\u0000CODE${codes.length - 1}\u0000`;
  });
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (m, idx) => codes[Number(idx)] || '');
  return text;
}

function parseMarkdownTableCells(line) {
  let text = String(line).trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|')) text = text.slice(0, -1);
  return text
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function isMarkdownTableSeparator(line) {
  if (!line || !line.includes('-') || !line.includes('|')) return false;
  const cells = parseMarkdownTableCells(line);
  if (!cells.length) return false;
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s+/g, '')));
}

function markdownToPlainText(md) {
  let text = String(md == null ? '' : md);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code blocks: drop fence lines, keep inner text as-is.
    if (/^\s*```/.test(line)) {
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        out.push(lines[i].replace(/[ \t]+$/g, ''));
        i++;
      }
      if (i < lines.length) i++;
      continue;
    }

    // Markdown tables: header + separator + rows -> TAB-separated rows, drop separator.
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      isMarkdownTableSeparator(lines[i + 1])
    ) {
      out.push(parseMarkdownTableCells(line).map(stripInlineMarkdown).join('\t'));
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        if (isMarkdownTableSeparator(lines[i])) {
          i++;
          continue;
        }
        out.push(parseMarkdownTableCells(lines[i]).map(stripInlineMarkdown).join('\t'));
        i++;
      }
      continue;
    }

    // Horizontal rules
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      i++;
      continue;
    }

    // Headings
    const heading = line.match(/^ {0,3}#{1,6} +(.*?)(?:[ \t]+#+)?[ \t]*$/);
    if (heading) {
      out.push(stripInlineMarkdown(heading[1].trim()).replace(/[ \t]+$/g, ''));
      i++;
      continue;
    }

    // Blockquotes
    if (/^\s*>/.test(line)) {
      const unquoted = line.replace(/^(\s*)(?:>\s?)+/, '$1');
      out.push(stripInlineMarkdown(unquoted).replace(/[ \t]+$/g, ''));
      i++;
      continue;
    }

    // Unordered lists
    if (/^\s*[-*+]\s+/.test(line)) {
      const unlisted = line.replace(/^(\s*)[-*+]\s+/, '$1');
      out.push(stripInlineMarkdown(unlisted).replace(/[ \t]+$/g, ''));
      i++;
      continue;
    }

    // Ordered lists
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const unnumbered = line.replace(/^(\s*)\d+[.)]\s+/, '$1');
      out.push(stripInlineMarkdown(unnumbered).replace(/[ \t]+$/g, ''));
      i++;
      continue;
    }

    out.push(stripInlineMarkdown(line).replace(/[ \t]+$/g, ''));
    i++;
  }

  let result = out.join('\n');
  result = result
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n');
  result = result.replace(/\n{3,}/g, '\n\n');
  return result.replace(/^\s+|\s+$/g, '');
}

function hasMarkdownSyntax(text) {
  const value = String(text == null ? '' : text);
  return (
    /^ {0,3}#{1,6} +\S/m.test(value) ||
    /\*\*[^*\n]+\*\*/.test(value) ||
    /^\s*```/m.test(value) ||
    /^\s*>/m.test(value) ||
    /^\s*\|?[^\s|][^\n]*\|[^\n]*\n\s*\|?\s*:?-{2,}/m.test(value)
  );
}

function parseConfirmItems(clientDataText) {
  const lines = String(clientDataText || '').split(/\r?\n/);
  let inConfirmSection = false;
  const items = [];
  for (const line of lines) {
    if (/^#{1,6}\s/.test(line.trim())) {
      if (/^#{1,6}\s*\[CONFIRM/i.test(line.trim())) {
        inConfirmSection = true;
        continue;
      }
      if (inConfirmSection) break;
    }
    if (!inConfirmSection) continue;
    const match = line.match(/^\s*[-*+]\s+(.+?)\s*$/);
    if (match && match[1].trim()) {
      items.push(stripInlineMarkdown(match[1]).trim());
    }
  }
  return items;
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
    'Yeh call school fees ke liye parents ko hoti hai.',
    'Bachche ki fees due hone ki yaad dilayi jaati hai.',
    'Parent se payment kab tak hoga, yeh poochha jaata hai.',
  ].join('\n'),
  Parent_Feedback: [
    'Yeh call parents ko hoti hai.',
    'Bachche ki padhai, exam aur school ke baare me baat hoti hai.',
    'Parent ki raay sun kar school tak pahunchayi jaati hai.',
  ].join('\n'),
  Parent_Feedback_Overall: [
    'Yeh call parents ko hoti hai.',
    'Padhai, exam, school aur admission ke baare me baat hoti hai.',
    'School ke Admin, Accounts, Admissions aur Academics hisson ka feedback liya jaata hai.',
  ].join('\n'),
  Academics_Feedback: [
    'Yeh call parents aur students ko hoti hai.',
    'Academics Department ke liye feedback liya jaata hai.',
    'Padhai, teachers, labs aur activities ke baare me baat hoti hai.',
  ].join('\n'),
  Admission_Calling: [
    'Yeh call admission ke liye enquiry karne wale parents ko hoti hai.',
    'Unka naam, city aur admission class poochha jaata hai.',
    'Phir school ke baare me thoda intro diya jaata hai.',
  ].join('\n'),
  Uniform_Reminder: [
    'Yeh Hindi call parents ko hoti hai.',
    'Bachche ne school uniform kyun nahi pehna, yeh poochha jaata hai.',
    'Phir agle din se uniform pehnne ki yaad dilayi jaati hai.',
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
  const candidates = [];
  if (process.env.TEMPLATES_DIR) candidates.push(process.env.TEMPLATES_DIR);
  candidates.push(path.join(process.cwd(), 'templates'));
  candidates.push(path.join(__dirname, '..', 'templates'));
  candidates.push(path.join(__dirname, 'templates'));
  candidates.push('/var/task/templates');
  for (const candidate of candidates) {
    if (!candidate) continue;
    const resolved = path.resolve(candidate);
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) return resolved;
    } catch {
      /* try next candidate */
    }
  }
  return path.resolve(candidates[0] || path.join(__dirname, '..', 'templates'));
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

function filesMapFromOverride(files) {
  const map = {};
  if (Array.isArray(files)) {
    for (const entry of files) {
      if (entry && typeof entry.name === 'string' && typeof entry.content === 'string') {
        map[entry.name] = entry.content;
      }
    }
  } else if (files && typeof files === 'object') {
    for (const [name, value] of Object.entries(files)) {
      if (typeof value === 'string') map[name] = value;
      else if (value && typeof value.content === 'string') map[name] = value.content;
    }
  }
  return map;
}

function fallbackTemplateDescription(id, displayName, clientDataText) {
  if (FALLBACK_DESCRIPTIONS[id]) return FALLBACK_DESCRIPTIONS[id];
  const label = String(displayName || id).replace(/_/g, ' ');
  return parseDescription(clientDataText, `${label} ke liye school script template.`);
}

function buildTemplateFromFiles({ id, filesByName, description, displayName }) {
  const allFiles = Object.keys(filesByName || {})
    .filter((file) => file.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b));

  const clientDataFile = allFiles.find((file) => file === 'client_data.template.md');
  const clientDataText = clientDataFile ? String(filesByName[clientDataFile] || '') : '';
  const clientDataRows = parseClientDataRows(clientDataText);
  const confirmItems = parseConfirmItems(clientDataText);

  const contentFileNames = orderContentFiles(
    allFiles.filter((file) => file.endsWith('.template.md') && file !== 'client_data.template.md')
  );

  const contentFiles = contentFileNames.map((name) => {
    const text = String(filesByName[name] || '');
    return { name, text, tokens: extractPlaceholders(text) };
  });

  const usedTokensOrdered = [];
  const usedSet = new Set();
  const variableNamesOrdered = [];
  const variableSeen = new Set();
  for (const file of contentFiles) {
    for (const token of file.tokens) {
      if (!usedSet.has(token)) {
        usedSet.add(token);
        usedTokensOrdered.push(token);
      }
    }
    for (const variable of extractEngineVariables(file.text)) {
      if (!variableSeen.has(variable)) {
        variableSeen.add(variable);
        variableNamesOrdered.push(variable);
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
    id,
    name: id,
    displayName: displayName || id.replace(/_/g, ' '),
    description,
    files: allFiles,
    contentFiles,
    usedTokens: usedTokensOrdered,
    variables: variableNamesOrdered.map(variableMeta),
    fields,
    confirmItems,
    clientDataRows,
  };
}

function buildTemplateFromOverrideData(slug, data) {
  const filesByName = filesMapFromOverride(data.files);
  const clientDataText = filesByName['client_data.template.md'] || '';
  const displayName =
    String(data.displayName || data.name || slug.replace(/_/g, ' ')).trim() ||
    slug.replace(/_/g, ' ');
  const explicitDesc = typeof data.description === 'string' ? cleanDescriptionText(data.description) : '';
  const description = explicitDesc || fallbackTemplateDescription(slug, displayName, clientDataText);
  return buildTemplateFromFiles({
    id: slug,
    filesByName,
    description,
    displayName,
  });
}

async function loadTemplateSource(dirName) {
  const { clean, dir } = resolveTemplateDir(dirName);
  const res = await store.query(
    'SELECT data, deleted FROM dashboard_template_overrides WHERE slug = $1',
    [clean]
  );
  const row = res.rows[0];
  if (row && row.deleted) throw templateError('Template nahi mila', 'NOT_FOUND');
  if (row && row.data) {
    const data = row.data;
    const filesByName = filesMapFromOverride(data.files);
    const clientDataText = filesByName['client_data.template.md'] || '';
    const displayName =
      String(data.displayName || data.name || clean.replace(/_/g, ' ')).trim() ||
      clean.replace(/_/g, ' ');
    const explicitDesc = typeof data.description === 'string' ? cleanDescriptionText(data.description) : '';
    const description = explicitDesc || fallbackTemplateDescription(clean, displayName, clientDataText);
    return { clean, dir, filesByName, description, displayName };
  }
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw templateError('Template nahi mila', 'NOT_FOUND');
  }
  const allFiles = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b));
  const filesByName = {};
  for (const file of allFiles) {
    filesByName[file] = fs.readFileSync(path.join(dir, file), 'utf8');
  }
  const clientDataText = filesByName['client_data.template.md'] || '';
  const description = readTemplateDescription(dir, clean, clientDataText);
  return { clean, dir, filesByName, description, displayName: clean.replace(/_/g, ' ') };
}

async function loadTemplate(dirName) {
  const source = await loadTemplateSource(dirName);
  return buildTemplateFromFiles({
    id: source.clean,
    filesByName: source.filesByName,
    description: source.description,
    displayName: source.displayName,
  });
}

// Sync fallback used only for unknown-template success criteria parsing.
function loadTemplateSync(dirName) {
  const { clean, dir } = resolveTemplateDir(dirName);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw templateError('Template nahi mila', 'NOT_FOUND');
  }
  const allFiles = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b));
  const filesByName = {};
  for (const file of allFiles) {
    filesByName[file] = fs.readFileSync(path.join(dir, file), 'utf8');
  }
  const clientDataText = filesByName['client_data.template.md'] || '';
  const description = readTemplateDescription(dir, clean, clientDataText);
  return buildTemplateFromFiles({
    id: clean,
    filesByName,
    description,
    displayName: clean.replace(/_/g, ' '),
  });
}

async function loadAllTemplates() {
  const builtins = listTemplateDirNames();
  const res = await store.query('SELECT slug, data, deleted FROM dashboard_template_overrides');
  const overrideMap = new Map(res.rows.map((row) => [row.slug, row]));
  const slugs = new Set(builtins);
  for (const row of res.rows) {
    if (row.deleted) slugs.delete(row.slug);
    else if (row.data) slugs.add(row.slug);
  }
  const sorted = [...slugs].sort((a, b) => a.localeCompare(b));
  return sorted.map((slug) => {
    const row = overrideMap.get(slug);
    if (row && row.data && !row.deleted) return buildTemplateFromOverrideData(slug, row.data);
    return loadTemplateSync(slug);
  });
}

async function listTemplatesSummary(preloadedTemplates) {
  const templates = preloadedTemplates || (await loadAllTemplates());
  return templates.map((tpl) => ({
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
    variables: tpl.variables,
    confirmItems: tpl.confirmItems,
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

  const variables = variablesFromTemplates(templates);

  const requestFields = [];
  const requestSeen = new Set();
  for (const tpl of templates) {
    for (const field of tpl.fields) {
      if (requestSeen.has(field.token)) continue;
      requestSeen.add(field.token);
      requestFields.push({
        token: field.token,
        label: field.label,
        hint: field.hint || '',
        required: field.required,
      });
    }
  }

  const confirmItems = [];
  const confirmSeen = new Set();
  for (const tpl of templates) {
    for (const item of tpl.confirmItems || []) {
      const key = String(item).trim().toLowerCase();
      if (!key || confirmSeen.has(key)) continue;
      confirmSeen.add(key);
      confirmItems.push(String(item).trim());
    }
  }

  return { fields, unionTokens: orderedUnion, variables, requestFields, confirmItems };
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

function buildFileObject(outName, rendered) {
  const file = {
    name: outName,
    content: rendered,
    lines: countLines(rendered),
  };
  if (outName === 'intro.md') {
    file.introMessages = parseIntroMessages(rendered);
  }
  return file;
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
  const warnings = [];

  for (const file of tpl.contentFiles) {
    const outName = file.name.replace(/\.template\.md$/, '.md');
    const rawRendered = applyValues(file.text, values, fieldTokens, replacedSet);
    const rendered = outName === 'intro.md' ? rawRendered : markdownToPlainText(rawRendered);
    baseFiles.push(buildFileObject(outName, rendered));

    const remaining = findUnknownRemaining(rendered);
    for (const token of remaining) {
      warnings.push(`${outName}: [${token}] abhi bhi bacha hua hai`);
    }
  }

  return {
    templateId: tpl.id,
    templateName: tpl.name,
    displayName: tpl.displayName,
    description: tpl.description,
    variables: tpl.variables,
    files: baseFiles,
    warnings,
  };
}

async function generateSingle(templateId, values) {
  const tpl = await loadTemplate(templateId);
  const result = generateForTemplate(tpl, values || {});
  const schoolName = (values && values['SCHOOL NAME']) || '';
  return {
    ...result,
    folderName: slugify(schoolName),
    schoolName: String(schoolName || '').trim(),
  };
}

async function generateAll(values) {
  const templates = await loadAllTemplates();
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
    variables: meta.variables,
    templates: results.map((r) => ({ ...r, warnings: r.warnings })),
    warnings,
  };
}

const REQUIRED_TEMPLATE_FILES = [
  'script.template.md',
  'intro.template.md',
  'knowledge_base.template.md',
  'analysis.template.md',
  'client_data.template.md',
];
const MAX_TEMPLATE_FILE_BYTES = 500 * 1024;
const MAX_DESCRIPTION_BYTES = 20 * 1024;

function templateError(message, code, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function sanitizeTemplateSlug(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) throw templateError('Template name zaroori hai', 'INVALID_SLUG');
  if (raw.includes('\0') || raw.includes('/') || raw.includes('\\') || raw.includes('..')) {
    throw templateError('Template name me / ya .. nahi ho sakta', 'INVALID_SLUG');
  }
  let slug = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  if (!slug || !/[A-Za-z0-9]/.test(slug)) {
    throw templateError('Template name se valid folder name nahi bana', 'INVALID_SLUG');
  }
  return slug;
}

function resolveTemplateDir(slug) {
  const clean = String(slug == null ? '' : slug);
  if (
    !clean ||
    clean !== path.basename(clean) ||
    clean.includes('/') ||
    clean.includes('\\') ||
    clean.includes('..') ||
    clean.includes('\0')
  ) {
    throw templateError('Invalid template name', 'INVALID_SLUG');
  }
  const root = getTemplatesRoot();
  const dir = path.join(root, clean);
  if (!dir.startsWith(root + path.sep)) {
    throw templateError('Invalid template path', 'INVALID_SLUG');
  }
  return { clean, dir, root };
}

function requireExistingTemplateDir(slug) {
  const info = resolveTemplateDir(slug);
  const known = listTemplateDirNames();
  if (!known.includes(info.clean)) {
    throw templateError('Template nahi mila', 'NOT_FOUND');
  }
  if (!fs.existsSync(info.dir) || !fs.lstatSync(info.dir).isDirectory() || fs.lstatSync(info.dir).isSymbolicLink()) {
    throw templateError('Template nahi mila', 'NOT_FOUND');
  }
  return info;
}

function normalizeTemplateDescriptionInput(description) {
  if (description === undefined || description === null) return '';
  if (typeof description !== 'string') {
    throw templateError('Description text hona chahiye', 'VALIDATION', { details: ['description'] });
  }
  if (description.includes('\0')) {
    throw templateError('Description valid text hona chahiye', 'VALIDATION', { details: ['description'] });
  }
  if (Buffer.byteLength(description, 'utf8') > MAX_DESCRIPTION_BYTES) {
    throw templateError('Description bahut badi hai', 'VALIDATION', { details: ['description'] });
  }
  return cleanDescriptionText(description);
}

function validateTemplateFiles(files) {
  if (!files || typeof files !== 'object' || Array.isArray(files)) {
    throw templateError('5 template files zaroori hain', 'VALIDATION', { details: ['files'] });
  }
  const errors = [];
  for (const name of REQUIRED_TEMPLATE_FILES) {
    const content = files[name];
    if (typeof content !== 'string' || !content.trim()) {
      errors.push(`${name} khaali hai`);
      continue;
    }
    if (content.includes('\0')) {
      errors.push(`${name} valid text file nahi hai`);
      continue;
    }
    if (Buffer.byteLength(content, 'utf8') > MAX_TEMPLATE_FILE_BYTES) {
      errors.push(`${name} 500KB se badi hai`);
    }
  }
  if (errors.length) {
    throw templateError(errors.join('; '), 'VALIDATION', { details: errors });
  }
}

async function createTemplate({ name, description, files }) {
  const slug = sanitizeTemplateSlug(name);
  validateTemplateFiles(files);
  const desc = normalizeTemplateDescriptionInput(description);
  let exists = false;
  try {
    await loadTemplateSource(slug);
    exists = true;
  } catch (err) {
    if (!err || err.code !== 'NOT_FOUND') throw err;
  }
  if (exists) throw templateError('Is naam ka template pehle se hai', 'EXISTS');
  const rawName = String(name == null ? '' : name).trim() || slug.replace(/_/g, ' ');
  const data = {
    name: rawName,
    displayName: rawName,
    description: desc,
    files: REQUIRED_TEMPLATE_FILES.map((filename) => ({
      name: filename,
      content: files[filename],
    })),
  };
  await store.query(
    `INSERT INTO dashboard_template_overrides (slug, data, deleted, updated_at)
     VALUES ($1, $2::jsonb, FALSE, NOW())
     ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data, deleted = FALSE, updated_at = NOW()`,
    [slug, JSON.stringify(data)]
  );
  return { slug };
}

async function getTemplateForEdit(slug) {
  const source = await loadTemplateSource(slug);
  const files = {};
  for (const filename of REQUIRED_TEMPLATE_FILES) {
    files[filename] = Object.prototype.hasOwnProperty.call(source.filesByName, filename)
      ? String(source.filesByName[filename] == null ? '' : source.filesByName[filename])
      : '';
  }
  return {
    slug: source.clean,
    description: source.description,
    files,
    requiredFiles: [...REQUIRED_TEMPLATE_FILES],
  };
}

async function updateTemplate(slug, { description, files, hasDescription } = {}) {
  const source = await loadTemplateSource(slug);
  validateTemplateFiles(files);
  const updateDesc = hasDescription !== undefined ? Boolean(hasDescription) : description !== undefined;
  const desc = updateDesc ? normalizeTemplateDescriptionInput(description) : source.description;
  const displayName = source.displayName || source.clean.replace(/_/g, ' ');
  const data = {
    name: displayName,
    displayName,
    description: desc,
    files: REQUIRED_TEMPLATE_FILES.map((filename) => ({
      name: filename,
      content: files[filename],
    })),
  };
  await store.query(
    `INSERT INTO dashboard_template_overrides (slug, data, deleted, updated_at)
     VALUES ($1, $2::jsonb, FALSE, NOW())
     ON CONFLICT (slug) DO UPDATE SET data = EXCLUDED.data, deleted = FALSE, updated_at = NOW()`,
    [source.clean, JSON.stringify(data)]
  );
  return { slug: source.clean };
}

async function deleteTemplate(slug) {
  const source = await loadTemplateSource(slug);
  const clean = source.clean;
  const isBuiltin = listTemplateDirNames().includes(clean);
  if (isBuiltin) {
    await store.query(
      `INSERT INTO dashboard_template_overrides (slug, data, deleted, updated_at)
       VALUES ($1, NULL, TRUE, NOW())
       ON CONFLICT (slug) DO UPDATE SET data = NULL, deleted = TRUE, updated_at = NOW()`,
      [clean]
    );
  } else {
    await store.query('DELETE FROM dashboard_template_overrides WHERE slug = $1', [clean]);
  }
  return { slug: clean };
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
  loadTemplateSync,
  loadAllTemplates,
  getTemplatesRoot,
  listTemplatesSummary,
  getAllScriptsMeta,
  parseIntroMessages,
  generateSingle,
  generateAll,
  collectZipEntries,
  validateRequired,
  markdownToPlainText,
  hasMarkdownSyntax,
  parseConfirmItems,
  REQUIRED_TEMPLATE_FILES,
  ENGINE_VARIABLE_MEANINGS,
  extractEngineVariables,
  sanitizeTemplateSlug,
  createTemplate,
  getTemplateForEdit,
  updateTemplate,
  deleteTemplate,
};
