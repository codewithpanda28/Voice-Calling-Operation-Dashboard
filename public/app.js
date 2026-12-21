'use strict';

const state = {
  templates: [],
  allFields: [],
  selectedTemplate: null,
  values: {},
  singleResult: null,
  singleValuesUsed: null,
  singleActiveFile: 0,
  allResult: null,
  allValuesUsed: null,
  allFileIndex: {},
  allExpanded: new Set(),
  homeMode: 'gallery',
  allFieldsRendered: false,
  operatorUnlocked: false,
  editingSlug: null,
  deleteSlug: null,
  deleteKind: 'template',
  deleteSavedId: null,
  voicePending: null,
  voiceSubmitting: false,
  voiceAddedByTemplate: {},
  allRequestFields: [],
  allConfirmItems: [],
  choiceContext: null,
  choiceMessage: '',
  allVariables: [],
  savedScripts: [],
  savedQuery: '',
  savedDetailRecord: null,
  savedDetailFileIndex: 0,
  savedAllFileIndex: {},
  savedAllExpanded: new Set(),
};

const REQUIRED_TEMPLATE_FILES = [
  'script.template.md',
  'intro.template.md',
  'knowledge_base.template.md',
  'analysis.template.md',
  'client_data.template.md',
];
const MAX_TEMPLATE_FILE_BYTES = 500 * 1024;
const MAX_DESCRIPTION_BYTES = 20 * 1024;
const VOICE_CALLING_TOOLTIP =
  'Is script ko aapke Voice Calling dashboard me naye script ke roop me add kar dega — script, intro, first turn, knowledge base aur analysis prompt sab set ho jayenge. API key maangega.';
const VOICE_CALLING_ALL_TOOLTIP =
  'Sabhi templates ke scripts ek saath Voice Calling me add ho jayenge — ek hi API key se.';
const VOICE_API_KEY_STORAGE = 'voice_calling_api_key';

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMarkdown(source) {
  const text = String(source == null ? '' : source)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const out = [];

  const inline = (raw) => {
    let str = esc(raw);
    const codes = [];
    str = str.replace(/`([^`]+)`/g, (m, code) => {
      codes.push(`<code>${code}</code>`);
      return `\u0000CODE${codes.length - 1}\u0000`;
    });
    str = str.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    str = str.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    str = str.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      (m, label, url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );
    str = str.replace(/\u0000CODE(\d+)\u0000/g, (m, idx) => codes[Number(idx)] || '');
    return str;
  };

  const splitRow = (row) =>
    row
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    if (/^\s*```/.test(line)) {
      const codeLines = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre class="md-code"><code>${esc(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = line.match(/^\s*(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`);
      i++;
      continue;
    }

    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      out.push('<hr>');
      i++;
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}/.test(lines[i + 1]) &&
      lines[i + 1].includes('|')
    ) {
      const header = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      out.push(
        `<div class="md-table-wrap"><table><thead><tr>${header
          .map((cell) => `<th>${inline(cell)}</th>`)
          .join('')}</tr></thead><tbody>${rows
          .map(
            (row) =>
              `<tr>${header
                .map((_, idx) => `<td>${inline(row[idx] || '')}</td>`)
                .join('')}</tr>`
          )
          .join('')}</tbody></table></div>`
      );
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push(
        `<blockquote>${quoteLines
          .map((q) => (q.trim() ? `<div>${inline(q)}</div>` : '<div class="md-empty"></div>'))
          .join('')}</blockquote>`
      );
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*[-*+]\s+/, '');
        item = item.replace(/^\[([ xX])\]\s*/, (m, mark) =>
          mark.toLowerCase() === 'x' ? '☑ ' : '☐ '
        );
        items.push(`<li>${inline(item)}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(`<li>${inline(lines[i].replace(/^\s*\d+[.)]\s+/, ''))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    const para = [line];
    i++;
    while (i < lines.length) {
      const next = lines[i];
      if (!next.trim()) break;
      if (/^\s*(?:#{1,6}\s|```|>|[-*+]\s+|\d+[.)]\s+)/.test(next)) break;
      if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(next)) break;
      if (
        next.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?\s*:?-{2,}/.test(lines[i + 1]) &&
        lines[i + 1].includes('|')
      ) {
        break;
      }
      para.push(next);
      i++;
    }
    out.push(`<p>${para.map((l) => inline(l)).join('<br>')}</p>`);
  }

  return out.join('\n');
}

function looksLikeMarkdown(text) {
  const value = String(text == null ? '' : text);
  return (
    /^ {0,3}#{1,6} +\S/m.test(value) ||
    /\*\*[^*\n]+\*\*/.test(value) ||
    /^\s*```/m.test(value) ||
    /^\s*>/m.test(value) ||
    /^\s*\|?[^\s|][^\n]*\|[^\n]*\n\s*\|?\s*:?-{2,}/m.test(value)
  );
}

function setPreviewContent(el, content) {
  if (!el) return;
  const text = String(content == null ? '' : content);
  if (looksLikeMarkdown(text)) {
    el.classList.add('markdown-body');
    el.classList.remove('plain-preview');
    el.innerHTML = renderMarkdown(text);
  } else {
    el.classList.remove('markdown-body');
    el.classList.add('plain-preview');
    el.textContent = text;
  }
}

let toastTimer = null;
function showToast(message) {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
}

function showGlobalError(message) {
  const el = $('globalError');
  if (!message) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.textContent = message;
  el.classList.remove('hidden');
}

async function apiJson(url, options) {
  const res = await fetch(url, options);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request fail (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/* ---------------- Theme (light default, dark optional) ---------------- */
const THEME_KEY = 'school-templates-theme';

function applyTheme(theme) {
  const dark = theme === 'dark';
  document.body.classList.toggle('dark', dark);
  const btn = $('themeToggle');
  if (btn) btn.textContent = dark ? '☀️ Light mode' : '🌙 Dark mode';
}

function initTheme() {
  let stored = null;
  try {
    stored = window.localStorage.getItem(THEME_KEY);
  } catch {
    stored = null;
  }
  // Light is always the default on first load.
  applyTheme(stored === 'dark' ? 'dark' : 'light');
  $('themeToggle').addEventListener('click', () => {
    const next = document.body.classList.contains('dark') ? 'light' : 'dark';
    applyTheme(next);
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      /* ignore */
    }
  });
}

/* ---------------- Input placeholder examples ---------------- */
// Fictional, generic examples only — never real client/school data.
const PLACEHOLDER_EXAMPLES = {
  'SCHOOL NAME': 'ABC Public School',
  'CITY': 'Bhopal',
  'CITY, STATE': 'Bhopal, Madhya Pradesh',
  'AGENT NAME': 'Puja',
  'PRINCIPAL NAME': 'S. K. Sharma ji',
  'SCHOOL TIMINGS': '8:00–3:00',
  'SCHOOL TIMINGS SPOKEN': '8:00 se 3:00',
  'SCHOOL TIMINGS — spoken': '8:00 se 3:00',
  'SCHOOL ADDRESS': '12, MG Road, Bhopal',
  'SCHOOL PHONE': '9000000001',
  'ADMISSION PHONE 1': '9000000001',
  'ADMISSION PHONE 2': '9000000002',
  'BOARD': 'CBSE',
  'EST. YEAR': '2005',
  'ADMISSION RANGE': 'Nursery se Class 10 tak',
  'ADMISSION RANGE — spoken': 'Nursery se Class das tak',
  'ADMISSION CLASSES': 'Nursery se Class 10 tak',
  'MEDIUM': 'English',
  'FACILITIES LIST': 'Smart Classrooms, Science Lab, Computer Lab, Library',
  'ACTIVITIES LIST': 'Sports, Music, Dance, Art & Craft',
  'BOARDING OPTIONS': 'Day Boarding aur Week Boarding',
  'APPROACH LINE': 'activity-based learning par focus',
  'VISION LINE': 'Har bachche ke overall development par dhyan.',
};

function exampleForField(field) {
  const token = String(field.token || '').trim();
  if (PLACEHOLDER_EXAMPLES[token]) return PLACEHOLDER_EXAMPLES[token];

  const upper = token.toUpperCase();
  for (const [key, value] of Object.entries(PLACEHOLDER_EXAMPLES)) {
    if (key.toUpperCase() === upper) return value;
  }

  // "[SCHOOL TIMINGS — spoken]" style variants -> look up "[SCHOOL TIMINGS SPOKEN]" / base token.
  if (/spoken/i.test(token)) {
    const base = token
      .replace(/\s*[—–-]\s*spoken\s*$/i, '')
      .replace(/\bspoken\s*$/i, '')
      .trim()
      .toUpperCase();
    if (base && PLACEHOLDER_EXAMPLES[`${base} SPOKEN`]) return PLACEHOLDER_EXAMPLES[`${base} SPOKEN`];
    if (base && PLACEHOLDER_EXAMPLES[base]) return PLACEHOLDER_EXAMPLES[base];
  }

  // Any other/extra field: generic fictional hint only.
  return 'Example value';
}

/* ---------------- Shared field rendering ---------------- */

function tokenId(token) {
  return String(token).replace(/[^A-Za-z0-9]+/g, '_').toLowerCase();
}

function isLongField(token) {
  return /ADDRESS|LIST|FACILITIES|ACTIVITIES|BOARDING|OPTIONS|APPROACH|VISION|LINE/i.test(token);
}

function fieldHtml(field, prefix) {
  const id = `field_${prefix}_${tokenId(field.token)}`;
  const value = state.values[field.token] || '';
  const long = isLongField(field.token);
  const hint = field.hint ? `Example: ${field.hint}` : '';
  const placeholder = exampleForField(field);
  const usedBadge = field.usedIn && field.usedIn.length
    ? `<span class="used-in">${field.usedIn.length} template${field.usedIn.length > 1 ? 's' : ''} me use hota hai</span>`
    : '';
  const reqAttr = field.required ? 'true' : 'false';
  const input = long
    ? `<textarea id="${id}" data-token="${esc(field.token)}" data-required="${reqAttr}" rows="2" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
    : `<input id="${id}" type="text" data-token="${esc(field.token)}" data-required="${reqAttr}" value="${esc(value)}" placeholder="${esc(placeholder)}" />`;

  return `
    <div class="field ${long ? 'full' : ''}" data-field-wrap="${esc(field.token)}">
      <label for="${id}">
        ${esc(field.label)}
        ${field.required ? '<span class="req-star" title="Zaroori">*</span>' : '<span class="token-badge">optional</span>'}
        <span class="token-badge">${esc(field.token)}</span>
        ${usedBadge}
      </label>
      ${hint ? `<div class="field-hint">${esc(hint)}</div>` : ''}
      ${input}
    </div>`;
}

function bindFieldInputs(container, onInput) {
  container.querySelectorAll('[data-token]').forEach((el) => {
    el.addEventListener('input', () => {
      const token = el.dataset.token;
      state.values[token] = el.value;
      el.classList.remove('invalid');
      onInput();
    });
    el.addEventListener('blur', () => {
      const required = el.dataset.required === 'true';
      if (required && !el.value.trim()) el.classList.add('invalid');
      else el.classList.remove('invalid');
    });
  });
}

/* ---------------- Variables box + saved helpers ---------------- */

function variablesBoxHtml(variables) {
  const list = (variables || []).filter((v) => v && v.name);
  if (!list.length) return '';
  return `
    <div class="variables-box">
      <div class="variables-head">
        <div>
          <h4 class="variables-title">Variables</h4>
          <p class="muted small">Ye engine variables calling system lead data se auto-fill karta hai — inhe bharna nahi hai.</p>
        </div>
        <button type="button" class="btn btn-sm" data-copy-all-variables="1">📋 Copy all variables</button>
      </div>
      <div class="variables-list">
        ${list
          .map(
            (v) => `
          <div class="variable-chip">
            <code class="variable-name">${esc(v.name)}</code>
            <span class="variable-meaning">${esc(v.meaning || 'Engine variable')}</span>
            <button type="button" class="btn btn-sm variable-copy-btn" data-copy-variable="${esc(v.name)}" aria-label="${esc(v.name)} copy karo">📋 Copy</button>
          </div>`
          )
          .join('')}
      </div>
    </div>`;
}

function renderAllVariables() {
  const el = $('allVariables');
  if (!el) return;
  el.innerHTML = variablesBoxHtml(state.allVariables);
}

function formatSavedDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return d.toLocaleString();
  }
}

function buildVoiceCallingPayload(result, template) {
  const source = template || result;
  const files = {};
  for (const file of source.files || []) {
    if (file && file.name) files[file.name] = file.content;
  }
  return {
    templateId: source.templateId || result.templateId || '',
    templateName: source.templateName || source.name || result.templateName || '',
    displayName: source.displayName || result.displayName || '',
    description: source.description || result.description || '',
    schoolName: result.schoolName || '',
    files,
  };
}

function clearVoiceKeyError() {
  const el = $('voiceKeyError');
  if (!el) return;
  el.textContent = '';
  el.classList.add('hidden');
}

function openVoiceKeyModal(payload, btn, options) {
  if (!btn) return;
  const opts = options && typeof options === 'object' ? options : {};
  state.voicePending = {
    mode: 'single',
    payload,
    btn,
    originalText: btn.textContent,
    templateKey: opts.templateKey || null,
  };
  state.voiceSubmitting = false;
  clearVoiceKeyError();
  const input = $('voiceApiKeyInput');
  let savedKey = '';
  try {
    savedKey = window.localStorage.getItem(VOICE_API_KEY_STORAGE) || '';
  } catch {
    savedKey = '';
  }
  input.value = savedKey;
  const label = [payload.schoolName, payload.displayName || payload.templateName || 'Script']
    .filter(Boolean)
    .join(' — ');
  $('voiceKeySubtitle').textContent = label;
  const submitBtn = $('voiceKeySubmitBtn');
  submitBtn.disabled = false;
  submitBtn.textContent = 'Add Script';
  $('voiceKeyCancelBtn').disabled = false;
  $('voiceKeyCloseBtn').disabled = false;
  openModal('voiceKeyModal');
  setTimeout(() => {
    input.focus();
    if (savedKey) input.select();
  }, 30);
}

function openVoiceKeyModalAll(result, btn) {
  if (!btn || !result) return;
  const templates = result.templates || [];
  if (!templates.length) return;
  state.voicePending = {
    mode: 'all',
    result,
    btn,
    originalText: btn.textContent,
  };
  state.voiceSubmitting = false;
  clearVoiceKeyError();
  const input = $('voiceApiKeyInput');
  let savedKey = '';
  try {
    savedKey = window.localStorage.getItem(VOICE_API_KEY_STORAGE) || '';
  } catch {
    savedKey = '';
  }
  input.value = savedKey;
  const schoolPart = result.schoolName ? ` — ${result.schoolName}` : '';
  $('voiceKeySubtitle').textContent = `Sabhi Scripts (${templates.length} templates)${schoolPart}`;
  const submitBtn = $('voiceKeySubmitBtn');
  submitBtn.disabled = false;
  submitBtn.textContent = 'Add All Scripts';
  $('voiceKeyCancelBtn').disabled = false;
  $('voiceKeyCloseBtn').disabled = false;
  openModal('voiceKeyModal');
  setTimeout(() => {
    input.focus();
    if (savedKey) input.select();
  }, 30);
}

function closeVoiceKeyModal() {
  if (state.voiceSubmitting) return;
  closeModal('voiceKeyModal');
  state.voicePending = null;
  clearVoiceKeyError();
}

async function handleVoiceAllSubmit(pending, apiKey) {
  const result = pending.result;
  const templates = result.templates || [];
  const total = templates.length;
  const entries = templates.map((tpl, idx) => ({
    tpl,
    idx,
    key: tpl.templateId || tpl.templateName || String(idx),
    payload: buildVoiceCallingPayload(result, tpl),
  }));
  const pendingEntries = entries.filter((entry) => !state.voiceAddedByTemplate[entry.key]);
  if (!pendingEntries.length) {
    state.voicePending = null;
    closeModal('voiceKeyModal');
    clearVoiceKeyError();
    showToast(`✅ Sabhi ${total} scripts pehle se added hain`);
    return;
  }

  state.voiceSubmitting = true;
  const submitBtn = $('voiceKeySubmitBtn');
  const originalSubmitText = submitBtn.textContent;
  const pendingBtn = pending.btn;
  const pendingOriginal = pending.originalText;
  const startAdded = entries.filter((entry) => !!state.voiceAddedByTemplate[entry.key]).length;
  clearVoiceKeyError();
  submitBtn.disabled = true;
  submitBtn.textContent = `⏳ ${startAdded}/${total} add ho rahe hain…`;
  $('voiceKeyCancelBtn').disabled = true;
  $('voiceKeyCloseBtn').disabled = true;
  if (pendingBtn) {
    pendingBtn.disabled = true;
    pendingBtn.textContent = `⏳ ${startAdded}/${total} add ho rahe hain…`;
  }

  const failures = [];
  try {
    for (let i = 0; i < pendingEntries.length; i++) {
      const entry = pendingEntries[i];
      const doneCount = startAdded + i + 1;
      const progressText = `⏳ ${doneCount}/${total} add ho rahe hain…`;
      submitBtn.textContent = progressText;
      if (pendingBtn) pendingBtn.textContent = progressText;
      const cardBtn = document.querySelector(`[data-voice-add-card="${entry.idx}"]`);
      if (cardBtn) {
        cardBtn.disabled = true;
        cardBtn.classList.remove('voice-added');
        cardBtn.textContent = '⏳ Add ho raha hai…';
      }
      try {
        const data = await apiJson('/api/voice-calling/add', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ apiKey, ...entry.payload }),
        });
        state.voiceAddedByTemplate[entry.key] = data.id;
        try {
          window.localStorage.setItem(VOICE_API_KEY_STORAGE, apiKey);
        } catch {
          /* ignore localStorage failure */
        }
        if (cardBtn) {
          cardBtn.textContent = `✅ Added (ID ${data.id})`;
          cardBtn.classList.add('voice-added');
          cardBtn.disabled = true;
        }
      } catch (err) {
        const msg =
          (err && err.data && err.data.error) ||
          (err && err.message) ||
          'Voice Calling API se connect nahi hua';
        const label = entry.tpl.displayName || entry.tpl.templateName || 'Template';
        failures.push({ name: label, error: msg });
        if (cardBtn) {
          cardBtn.disabled = false;
          cardBtn.classList.remove('voice-added');
          cardBtn.textContent = 'Add to Voice Calling';
        }
      }
    }
  } finally {
    state.voiceSubmitting = false;
    submitBtn.disabled = false;
    submitBtn.textContent = originalSubmitText;
    $('voiceKeyCancelBtn').disabled = false;
    $('voiceKeyCloseBtn').disabled = false;
    if (pendingBtn) {
      pendingBtn.disabled = false;
      pendingBtn.textContent = pendingOriginal;
    }
  }

  const addedCount = entries.filter((entry) => !!state.voiceAddedByTemplate[entry.key]).length;
  if (!failures.length && addedCount === total) {
    if (pendingBtn) {
      pendingBtn.disabled = true;
      pendingBtn.classList.add('voice-added');
    }
    state.voicePending = null;
    closeModal('voiceKeyModal');
    clearVoiceKeyError();
    const idsList = entries
      .map((entry) => state.voiceAddedByTemplate[entry.key])
      .filter((id) => id !== undefined && id !== null);
    showToast(`✅ Sabhi ${total} scripts add ho gaye (IDs: ${idsList.join(', ')})`);
    return;
  }

  const summary = `⚠️ ${addedCount}/${total} add hue, ${failures.length} fail: ${failures
    .map((f) => `${f.name}: ${f.error}`)
    .join('; ')}`;
  const errEl = $('voiceKeyError');
  errEl.textContent = summary;
  errEl.classList.remove('hidden');
  showToast(summary);
}

async function handleVoiceKeySubmit(event) {
  event.preventDefault();
  if (state.voiceSubmitting) return;
  const pending = state.voicePending;
  if (!pending) return;
  const input = $('voiceApiKeyInput');
  const apiKey = input.value.trim();
  clearVoiceKeyError();
  if (!apiKey) {
    const errEl = $('voiceKeyError');
    errEl.textContent = 'API key daalo';
    errEl.classList.remove('hidden');
    input.focus();
    return;
  }
  if (pending.mode === 'all') {
    await handleVoiceAllSubmit(pending, apiKey);
    return;
  }

  state.voiceSubmitting = true;
  const submitBtn = $('voiceKeySubmitBtn');
  const originalSubmitText = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = '⏳ Add ho raha hai…';
  $('voiceKeyCancelBtn').disabled = true;
  $('voiceKeyCloseBtn').disabled = true;

  const pendingBtn = pending.btn;
  const pendingOriginal = pending.originalText;
  if (pendingBtn) {
    pendingBtn.disabled = true;
    pendingBtn.textContent = '⏳ Add ho raha hai…';
  }

  try {
    const data = await apiJson('/api/voice-calling/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey, ...pending.payload }),
    });
    try {
      window.localStorage.setItem(VOICE_API_KEY_STORAGE, apiKey);
    } catch {
      /* ignore localStorage failure */
    }
    if (pending.templateKey) {
      state.voiceAddedByTemplate[pending.templateKey] = data.id;
    }
    if (pendingBtn) {
      pendingBtn.textContent = `✅ Added (ID ${data.id})`;
      pendingBtn.classList.add('voice-added');
      pendingBtn.disabled = true;
    }
    state.voiceSubmitting = false;
    closeModal('voiceKeyModal');
    state.voicePending = null;
    clearVoiceKeyError();
    showToast(`✅ Voice Calling me add ho gaya (script ID ${data.id})`);
    if (data.warning) {
      setTimeout(() => showToast(`⚠️ ${data.warning}`), 2400);
    }
  } catch (err) {
    if (pendingBtn) {
      pendingBtn.disabled = false;
      pendingBtn.textContent = pendingOriginal;
    }
    const errEl = $('voiceKeyError');
    errEl.textContent =
      (err.data && err.data.error) ||
      err.message ||
      'Voice Calling API se connect nahi hua';
    errEl.classList.remove('hidden');
    input.focus();
  } finally {
    state.voiceSubmitting = false;
    submitBtn.disabled = false;
    submitBtn.textContent = originalSubmitText;
    $('voiceKeyCancelBtn').disabled = false;
    $('voiceKeyCloseBtn').disabled = false;
  }
}

/* ---------------- Choice modal (form vs request client details) ---------------- */

function buildDetailsRequestMessage({ title, fields, isAll }) {
  const lines = [];
  lines.push(
    isAll
      ? 'Naya client se sabhi scripts ke liye please ye details bhej dijiye:'
      : 'Naya script banane ke liye please ye details bhej dijiye:'
  );
  lines.push('');
  lines.push(
    isAll
      ? `Sabhi Scripts (${state.templates.length} templates) — ye details ek hi baar bhej dijiye:`
      : `Template: ${title}`
  );
  lines.push('');
  const list = (fields || []).filter((f) => f && f.token);
  if (list.length) {
    list.forEach((field, idx) => {
      const example = exampleForField(field);
      const optional = field.required === false ? ' (optional)' : '';
      const tokenLabel = String(field.token).startsWith('[') ? field.token : `[${field.token}]`;
      lines.push(`${idx + 1}. ${field.label}${optional}: ${tokenLabel} (jaise ${example})`);
    });
  } else {
    lines.push('Fields load nahi hue — form khol kar details dekh lo.');
  }
  lines.push('');
  lines.push('Thanks!');
  return lines.join('\n');
}

function resetChoiceModalViews() {
  $('choiceOptions').classList.remove('hidden');
  $('choiceRequestView').classList.add('hidden');
  $('choiceMessageBox').textContent = '';
  $('choiceCopyBtn').disabled = false;
  state.choiceMessage = '';
}

function openChoiceModal(title, subtitle) {
  resetChoiceModalViews();
  $('choiceTitle').textContent = title || 'Kya karna hai?';
  $('choiceSubtitle').textContent = subtitle || '';
  openModal('choiceModal');
}

function openTemplateChoiceModal(templateId) {
  const tpl = state.templates.find((t) => t.id === templateId);
  state.choiceContext = {
    type: 'template',
    id: templateId,
    displayName: tpl ? tpl.displayName : templateId,
  };
  openChoiceModal('Kya karna hai?', `Template: ${state.choiceContext.displayName}`);
}

function openAllScriptsChoiceModal() {
  state.choiceContext = { type: 'all', id: '', displayName: 'Sabhi Scripts ek saath' };
  openChoiceModal('Kya karna hai?', 'Sabhi Scripts ek saath');
}

function closeChoiceModal() {
  closeModal('choiceModal');
  state.choiceContext = null;
  state.choiceMessage = '';
}

function handleChoiceOpenForm() {
  const ctx = state.choiceContext;
  closeChoiceModal();
  if (!ctx) return;
  if (ctx.type === 'all') setHomeMode('all');
  else openTemplateForm(ctx.id);
}

function handleChoiceBack() {
  resetChoiceModalViews();
}

async function handleChoiceRequest() {
  const ctx = state.choiceContext;
  if (!ctx) return;
  $('choiceOptions').classList.add('hidden');
  $('choiceRequestView').classList.remove('hidden');
  $('choiceMessageBox').textContent = 'Message ban raha hai…';
  $('choiceCopyBtn').disabled = true;
  state.choiceMessage = '';
  try {
    let fields;
    let title;
    if (ctx.type === 'all') {
      fields = state.allRequestFields.length ? state.allRequestFields : state.allFields;
      title = 'Sabhi Scripts ek saath';
    } else {
      const data = await apiJson(`/api/templates/${encodeURIComponent(ctx.id)}`);
      fields = data.template.fields || [];
      title = data.template.displayName || ctx.displayName;
    }
    const message = buildDetailsRequestMessage({
      title,
      fields,
      isAll: ctx.type === 'all',
    });
    state.choiceMessage = message;
    $('choiceMessageBox').textContent = message;
    $('choiceCopyBtn').disabled = false;
  } catch (err) {
    $('choiceMessageBox').textContent = `Message load nahi hua: ${err.message}`;
  }
}

function handleChoiceCopy() {
  if (!state.choiceMessage) return;
  copyText(state.choiceMessage);
}

/* ---------------- Gallery ---------------- */

function renderGallery() {
  const grid = $('templateGrid');
  const subtitle = $('gallerySubtitle');
  subtitle.textContent = `${state.templates.length} template${state.templates.length === 1 ? '' : 's'} mile — kisi bhi card par click karke form kholo.`;

  if (!state.templates.length) {
    grid.innerHTML = '<div class="loading-state">Koi template nahi mila. <code>templates/</code> folder check karo.</div>';
    return;
  }

  grid.innerHTML = state.templates
    .map((tpl) => {
      const descLines = String(tpl.description || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const descHtml = descLines.length
        ? `<div class="card-desc">${descLines.map((line) => `<div class="card-desc-line">${esc(line)}</div>`).join('')}</div>`
        : '';
      const operatorHtml = state.operatorUnlocked
        ? `<div class="card-operator-actions">
            <button type="button" class="btn btn-sm" data-card-action="edit" data-template-id="${esc(tpl.id)}">✏️ Edit</button>
            <button type="button" class="btn btn-sm btn-danger-soft" data-card-action="delete" data-template-id="${esc(tpl.id)}">🗑️ Delete</button>
          </div>`
        : '';
      return `
        <div class="template-card" role="button" tabindex="0" data-template-id="${esc(tpl.id)}" aria-label="${esc(tpl.displayName)} template kholo">
          <h3 class="card-title">${esc(tpl.displayName)}</h3>
          ${descHtml}
          ${operatorHtml}
        </div>`;
    })
    .join('');

  grid.querySelectorAll('.template-card').forEach((card) => {
    card.addEventListener('click', (event) => {
      if (event.target.closest('[data-card-action]')) return;
      openTemplateChoiceModal(card.dataset.templateId);
    });
    card.addEventListener('keydown', (event) => {
      if (event.target !== card) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openTemplateChoiceModal(card.dataset.templateId);
      }
    });
  });

  grid.querySelectorAll('[data-card-action]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      const id = btn.dataset.templateId;
      const tpl = state.templates.find((t) => t.id === id);
      if (btn.dataset.cardAction === 'edit') {
        openEditTemplateModal(id);
      } else if (btn.dataset.cardAction === 'delete') {
        openDeleteModal(id, tpl ? tpl.displayName : id);
      }
    });
  });
}

/* ---------------- Operator mode (passcode protected add/edit/delete) ---------------- */

function updateOperatorUi() {
  const unlocked = state.operatorUnlocked;
  const manageBtn = $('manageTemplatesBtn');
  const addBtn = $('addTemplateBtn');
  const lockBtn = $('lockTemplatesBtn');
  if (manageBtn) manageBtn.classList.toggle('hidden', unlocked);
  if (addBtn) addBtn.classList.toggle('hidden', !unlocked);
  if (lockBtn) lockBtn.classList.toggle('hidden', !unlocked);
}

function updateBodyModalClass() {
  const anyOpen = Array.from(document.querySelectorAll('.modal-backdrop')).some(
    (el) => !el.classList.contains('hidden')
  );
  document.body.classList.toggle('modal-open', anyOpen);
}

function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.remove('hidden');
  updateBodyModalClass();
}

function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add('hidden');
  updateBodyModalClass();
}

function clearPasscodeError() {
  const el = $('passcodeError');
  el.textContent = '';
  el.classList.add('hidden');
}

function openPasscodeModal() {
  clearPasscodeError();
  $('passcodeInput').value = '';
  openModal('passcodeModal');
  setTimeout(() => $('passcodeInput').focus(), 30);
}

function closePasscodeModal() {
  closeModal('passcodeModal');
  $('passcodeInput').value = '';
  clearPasscodeError();
}

async function handlePasscodeSubmit(event) {
  event.preventDefault();
  clearPasscodeError();
  const input = $('passcodeInput');
  const passcode = input.value;
  if (!passcode) {
    $('passcodeError').textContent = 'Passcode daalo';
    $('passcodeError').classList.remove('hidden');
    input.focus();
    return;
  }
  const btn = $('passcodeSubmitBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Check ho raha hai…';
  try {
    await apiJson('/api/templates/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    input.value = '';
    closePasscodeModal();
    state.operatorUnlocked = true;
    updateOperatorUi();
    renderGallery();
    showToast('Operator mode unlock ho gaya ✅');
  } catch (err) {
    let message = err.message || 'Galat passcode';
    if (err.status === 403 && err.data && err.data.locked) {
      message = 'Galat passcode. 15 minute ke liye locked.';
    }
    $('passcodeError').textContent = message;
    $('passcodeError').classList.remove('hidden');
    input.select();
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

async function loadSessionState() {
  try {
    const data = await apiJson('/api/templates/session');
    state.operatorUnlocked = Boolean(data && data.unlocked);
  } catch {
    state.operatorUnlocked = false;
  }
  updateOperatorUi();
}

async function lockOperator() {
  try {
    await apiJson('/api/templates/logout', { method: 'POST' });
  } catch {
    /* ignore */
  }
  state.operatorUnlocked = false;
  updateOperatorUi();
  closeEditorModal();
  closeDeleteModal();
  renderGallery();
  showToast('Lock ho gaya 🔒');
}

async function handleSessionExpired() {
  state.operatorUnlocked = false;
  state.editingSlug = null;
  state.deleteSlug = null;
  updateOperatorUi();
  closeEditorModal();
  closeDeleteModal();
  closePasscodeModal();
  renderGallery();
  showGlobalError('Session expire ho gaya — phir passcode daal ke unlock karo.');
  openPasscodeModal();
}

function slugPreview(name) {
  const raw = String(name == null ? '' : name).trim();
  if (!raw || raw.includes('/') || raw.includes('\\') || raw.includes('..')) return '';
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
}

function byteLength(str) {
  try {
    return new TextEncoder().encode(String(str)).length;
  } catch {
    return String(str).length;
  }
}

function clearEditorError() {
  const el = $('editorError');
  el.textContent = '';
  el.classList.add('hidden');
}

function showEditorError(message) {
  const el = $('editorError');
  el.textContent = message;
  el.classList.remove('hidden');
}

function getEditorFileValue(name) {
  const ta = Array.from($('editorFiles').querySelectorAll('[data-editor-file-content]')).find(
    (el) => el.dataset.editorFileContent === name
  );
  return ta ? ta.value : '';
}

async function handleEditorFileInput(input) {
  const name = input.dataset.editorFileInput;
  const file = input.files && input.files[0];
  if (!file) return;
  clearEditorError();
  if (file.size > MAX_TEMPLATE_FILE_BYTES) {
    showEditorError(`${name} 500KB se badi hai`);
    input.value = '';
    return;
  }
  try {
    const text = await file.text();
    const ta = Array.from($('editorFiles').querySelectorAll('[data-editor-file-content]')).find(
      (el) => el.dataset.editorFileContent === name
    );
    if (ta) ta.value = text;
    if (!text.trim()) showEditorError(`${name} file khaali hai`);
    updateEditorValidation();
  } catch {
    showEditorError(`${name} file read nahi hui`);
  }
}

function renderEditorFileFields(files) {
  const container = $('editorFiles');
  container.innerHTML = REQUIRED_TEMPLATE_FILES.map(
    (name) => `
      <div class="editor-file-card" data-editor-file="${esc(name)}">
        <div class="file-head">
          <span class="file-name">${esc(name)} <span class="req-star">*</span></span>
          <span class="muted small">File choose karo (naam koi bhi) ya content paste karo</span>
        </div>
        <input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" data-editor-file-input="${esc(name)}" />
        <textarea data-editor-file-content="${esc(name)}" rows="8" placeholder="${esc(name)} ka content yahan paste karo…">${esc(
          (files && files[name]) || ''
        )}</textarea>
      </div>`
  ).join('');
  container.querySelectorAll('[data-editor-file-content]').forEach((ta) => {
    ta.addEventListener('input', () => {
      clearEditorError();
      updateEditorValidation();
    });
  });
  container.querySelectorAll('[data-editor-file-input]').forEach((input) => {
    input.addEventListener('change', () => handleEditorFileInput(input));
  });
}

function validateEditorState() {
  const problems = [];
  const isEdit = Boolean(state.editingSlug);
  if (!isEdit) {
    const rawName = $('editorName').value.trim();
    if (!rawName) {
      problems.push('Template name');
    } else if (rawName.includes('/') || rawName.includes('\\') || rawName.includes('..')) {
      problems.push('Template name me / ya .. nahi ho sakta');
    } else if (!slugPreview(rawName)) {
      problems.push('Valid template name');
    }
  }
  for (const name of REQUIRED_TEMPLATE_FILES) {
    const value = getEditorFileValue(name);
    if (!value.trim()) {
      problems.push(name);
    } else if (value.includes('\u0000')) {
      problems.push(`${name} (invalid text)`);
    } else if (byteLength(value) > MAX_TEMPLATE_FILE_BYTES) {
      problems.push(`${name} (500KB se badi)`);
    }
  }
  return problems;
}

function updateEditorValidation() {
  const problems = validateEditorState();
  const btn = $('editorSaveBtn');
  const msg = $('editorStatus');
  btn.disabled = problems.length > 0;
  if (problems.length) {
    msg.textContent = `⚠️ Ye zaroori cheezein bharo: ${problems.slice(0, 4).join(', ')}${
      problems.length > 4 ? ' …' : ''
    }`;
    msg.classList.remove('ok');
  } else {
    msg.textContent = '✅ Sab files ready hain — "Save karo" dabao.';
    msg.classList.add('ok');
  }
}

function updateEditorSlugPreview() {
  const slug = slugPreview($('editorName').value);
  $('editorSlugPreview').textContent = `Folder: ${slug || '—'}`;
}

function openAddTemplateModal() {
  if (!state.operatorUnlocked) return;
  state.editingSlug = null;
  $('editorTitle').textContent = 'Naya Template';
  $('editorSubtitle').textContent = 'Template name, description aur 5 required files bharo.';
  $('editorNameWrap').classList.remove('hidden');
  const nameInput = $('editorName');
  nameInput.disabled = false;
  nameInput.value = '';
  $('editorDescription').value = '';
  $('editorDescFile').value = '';
  clearEditorError();
  renderEditorFileFields({});
  updateEditorSlugPreview();
  updateEditorValidation();
  openModal('editorModal');
  setTimeout(() => nameInput.focus(), 30);
}

async function openEditTemplateModal(slug) {
  if (!state.operatorUnlocked) return;
  showGlobalError('');
  try {
    const data = await apiJson(`/api/templates/${encodeURIComponent(slug)}/raw`);
    state.editingSlug = data.slug;
    $('editorTitle').textContent = `Edit: ${String(data.slug).replace(/_/g, ' ')}`;
    $('editorSubtitle').textContent = `Folder: templates/${data.slug}/ — description aur files update karo.`;
    $('editorNameWrap').classList.add('hidden');
    $('editorName').value = data.slug;
    $('editorDescription').value = data.description || '';
    $('editorDescFile').value = '';
    clearEditorError();
    renderEditorFileFields(data.files || {});
    updateEditorValidation();
    openModal('editorModal');
  } catch (err) {
    if (err.status === 401) {
      await handleSessionExpired();
      return;
    }
    showGlobalError(`Template edit ke liye load nahi hua: ${err.message}`);
  }
}

function closeEditorModal() {
  closeModal('editorModal');
  state.editingSlug = null;
  clearEditorError();
}

async function handleEditorDescFileChange() {
  const input = $('editorDescFile');
  const file = input.files && input.files[0];
  if (!file) return;
  clearEditorError();
  if (file.size > MAX_DESCRIPTION_BYTES) {
    showEditorError('description.txt 20KB se badi hai');
    input.value = '';
    return;
  }
  try {
    const text = await file.text();
    $('editorDescription').value = text.replace(/\r\n?/g, '\n').trim();
    showToast('Description file load ho gayi');
  } catch {
    showEditorError('Description file read nahi hui');
  }
}

async function handleEditorSubmit(event) {
  event.preventDefault();
  const problems = validateEditorState();
  if (problems.length) {
    updateEditorValidation();
    return;
  }
  const description = $('editorDescription').value;
  const files = {};
  for (const name of REQUIRED_TEMPLATE_FILES) {
    files[name] = getEditorFileValue(name);
  }
  const btn = $('editorSaveBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Save ho raha hai…';
  clearEditorError();
  try {
    if (state.editingSlug) {
      await apiJson(`/api/templates/${encodeURIComponent(state.editingSlug)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description, files }),
      });
      closeEditorModal();
      await loadBootstrap();
      showToast('Template update ho gaya ✅');
    } else {
      const name = $('editorName').value.trim();
      await apiJson('/api/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description, files }),
      });
      closeEditorModal();
      await loadBootstrap();
      showToast('Naya template add ho gaya ✅');
    }
  } catch (err) {
    if (err.status === 401) {
      closeEditorModal();
      await handleSessionExpired();
      return;
    }
    showEditorError(err.message || 'Save nahi ho paya');
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
    updateEditorValidation();
  }
}

function openDeleteModal(slug, displayName) {
  if (!state.operatorUnlocked) return;
  state.deleteKind = 'template';
  state.deleteSlug = slug;
  state.deleteSavedId = null;
  $('deleteTitle').textContent = 'Template delete karein?';
  $('deleteMessage').textContent = `"${displayName}" template folder (templates/${slug}/) permanently delete ho jayega.`;
  $('deleteError').textContent = '';
  $('deleteError').classList.add('hidden');
  openModal('deleteModal');
}

function openDeleteSavedModal(id, name) {
  state.deleteKind = 'saved';
  state.deleteSavedId = id;
  state.deleteSlug = null;
  $('deleteTitle').textContent = 'Saved script delete karein?';
  $('deleteMessage').textContent = `"${name}" saved script permanently delete ho jayegi.`;
  $('deleteError').textContent = '';
  $('deleteError').classList.add('hidden');
  openModal('deleteModal');
}

function closeDeleteModal() {
  closeModal('deleteModal');
  state.deleteSlug = null;
  state.deleteSavedId = null;
  state.deleteKind = 'template';
  $('deleteError').textContent = '';
  $('deleteError').classList.add('hidden');
}

async function handleDeleteConfirm() {
  const btn = $('deleteConfirmBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Delete ho raha hai…';
  const errEl = $('deleteError');
  errEl.textContent = '';
  errEl.classList.add('hidden');
  try {
    if (state.deleteKind === 'saved') {
      const id = state.deleteSavedId;
      if (!id) return;
      await apiJson(`/api/saved-scripts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      closeDeleteModal();
      const wasOpenDetail = Boolean(state.savedDetailRecord && state.savedDetailRecord.id === id);
      if (wasOpenDetail) {
        state.savedDetailRecord = null;
        showSavedListView();
      }
      await loadSavedScripts();
      if (wasOpenDetail) showSavedListView();
      showToast('Saved script delete ho gayi 🗑️');
    } else {
      const slug = state.deleteSlug;
      if (!slug) return;
      await apiJson(`/api/templates/${encodeURIComponent(slug)}`, { method: 'DELETE' });
      closeDeleteModal();
      await loadBootstrap();
      showToast('Template delete ho gaya 🗑️');
    }
  } catch (err) {
    if (err && err.status === 401) {
      closeDeleteModal();
      await handleSessionExpired();
      return;
    }
    errEl.textContent = (err && err.message) || 'Delete nahi ho paya';
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

/* ---------------- Single template form ---------------- */

function setView(view) {
  $('viewHome').classList.toggle('hidden', view !== 'home');
  $('viewTemplate').classList.toggle('hidden', view !== 'template');
}

function pickRequired(fields) {
  return fields.filter((f) => f.required);
}

function validateFields(fields) {
  return fields.filter((f) => f.required && !String(state.values[f.token] || '').trim());
}

function updateSingleValidation() {
  if (!state.selectedTemplate) return;
  const fields = state.selectedTemplate.fields;
  const missing = validateFields(fields);
  const btn = $('templateGenerateBtn');
  const msg = $('templateValidation');
  btn.disabled = missing.length > 0;
  if (missing.length) {
    const names = missing.slice(0, 4).map((f) => f.label).join(', ');
    msg.textContent = `⚠️ ${missing.length} required field baaki ${missing.length > 4 ? `(+${missing.length - 4} aur)` : ''}: ${names}`;
    msg.classList.remove('ok');
  } else {
    msg.textContent = '✅ Sab required fields bhar gaye — ab "Script Ready karo" dabao.';
    msg.classList.add('ok');
  }
}

async function openTemplateForm(templateId) {
  showGlobalError('');
  try {
    const data = await apiJson(`/api/templates/${encodeURIComponent(templateId)}`);
    const tpl = data.template;
    state.selectedTemplate = tpl;
    state.singleResult = null;
    state.singleValuesUsed = null;
    state.singleActiveFile = 0;

    const required = pickRequired(tpl.fields);
    const optional = tpl.fields.filter((f) => !f.required);

    const files = (tpl.files || []).map((f) => `<span class="file-chip">${esc(f)}</span>`).join('');
    $('templateHeader').innerHTML = `
      <div>
        <h2>${esc(tpl.displayName)}</h2>
        <p class="hero-desc">${esc(tpl.description || '')}</p>
        <div class="file-list">${files}</div>
      </div>
      <div class="card-meta">
        <span class="pill pill-blue">${required.length} required</span>
        ${optional.length ? `<span class="pill">${optional.length} optional</span>` : ''}
        <span class="pill pill-green">${(tpl.contentFiles || []).length} files generate hongi</span>
      </div>`;

    const varsBox = $('templateVariables');
    if (tpl.variables && tpl.variables.length) {
      varsBox.innerHTML = variablesBoxHtml(tpl.variables);
      varsBox.classList.remove('hidden');
    } else {
      varsBox.innerHTML = '';
      varsBox.classList.add('hidden');
    }
    const singleSaveNameInput = $('singleSaveName');
    if (singleSaveNameInput) singleSaveNameInput.value = '';

    $('templateRequiredFields').innerHTML = required.map((f) => fieldHtml(f, 's')).join('');
    const optionalWrap = $('templateOptionalWrap');
    if (optional.length) {
      optionalWrap.classList.remove('hidden');
      $('templateOptionalFields').innerHTML = optional.map((f) => fieldHtml(f, 's')).join('');
    } else {
      optionalWrap.classList.add('hidden');
      $('templateOptionalFields').innerHTML = '';
    }

    bindFieldInputs($('templateForm'), updateSingleValidation);
    $('templateResult').classList.add('hidden');
    $('templateResult').innerHTML = '';
    updateSingleValidation();

    setView('template');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    showGlobalError(`Template khol nahi paye: ${err.message}`);
  }
}

/* ---------------- All scripts form ---------------- */

function renderAllForm() {
  if (state.allFieldsRendered) return;
  const container = $('allFields');
  container.innerHTML = state.allFields.map((f) => fieldHtml(f, 'a')).join('');
  bindFieldInputs($('allForm'), updateAllValidation);
  state.allFieldsRendered = true;
  updateAllValidation();
}

function updateAllValidation() {
  const missing = validateFields(state.allFields);
  const btn = $('allGenerateBtn');
  const msg = $('allValidation');
  btn.disabled = missing.length > 0;
  if (missing.length) {
    const names = missing.slice(0, 4).map((f) => f.label).join(', ');
    msg.textContent = `⚠️ ${missing.length} required field baaki ${missing.length > 4 ? `(+${missing.length - 4} aur)` : ''}: ${names}`;
    msg.classList.remove('ok');
  } else {
    msg.textContent = `✅ Sab ${state.allFields.length} fields bhar gaye — ab "Sabhi Scripts banao" dabao.`;
    msg.classList.add('ok');
  }
}

function syncFormInputs(container) {
  container.querySelectorAll('[data-token]').forEach((el) => {
    const token = el.dataset.token;
    const value = state.values[token] || '';
    if (el.value !== value) el.value = value;
    el.classList.remove('invalid');
  });
}

function setHomeMode(mode) {
  state.homeMode = mode;
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $('galleryPanel').classList.toggle('hidden', mode !== 'gallery');
  $('allPanel').classList.toggle('hidden', mode !== 'all');
  $('savedPanel').classList.toggle('hidden', mode !== 'saved');
  if (mode === 'all') {
    renderAllForm();
    renderAllVariables();
    syncFormInputs($('allForm'));
    updateAllValidation();
  }
  if (mode === 'saved') {
    showSavedListView();
    loadSavedScripts();
  }
}

/* ---------------- Results rendering ---------------- */

function warningsHtml(warnings, emptyMessage) {
  if (!warnings || !warnings.length) {
    return `<div class="alert alert-success">✅ ${esc(emptyMessage || 'Koi unknown placeholder nahi bacha — sab clean.')}</div>`;
  }
  const items = warnings.map((w) => `<li>${esc(w)}</li>`).join('');
  return `<div class="alert alert-warning"><strong>⚠️ Dhyaan do — kuch placeholders bache hain:</strong><ul>${items}</ul></div>`;
}

function fileTabLabel(name) {
  if (name === 'analysis.md') return 'Analysis Prompt (analysis.md)';
  return name;
}

function fileTabsHtml(files, activeIndex) {
  return files
    .map((file, idx) => {
      const badge = file.isTest ? ' <span class="pill" style="padding:1px 6px;font-size:10px">test</span>' : '';
      return `<button type="button" class="tab-btn ${idx === activeIndex ? 'active' : ''}" data-file-index="${idx}">
        ${esc(fileTabLabel(file.name))}${badge}<span class="lines">${file.lines} lines</span>
      </button>`;
    })
    .join('');
}

function isIntroFile(file) {
  return /^intro(?:_test)?\.md$/.test(file.name);
}

function introBoxesHtml(file, cardIndex) {
  const messages = file.introMessages || {};
  const cardAttr = cardIndex === undefined ? '' : `data-card-index="${cardIndex}"`;
  const box = (title, key, message) => `
    <div class="intro-box">
      <div class="intro-box-head">
        <h4 class="intro-box-title">${esc(title)}</h4>
        <button type="button" class="btn btn-sm" data-copy-intro="${esc(key)}" ${cardAttr}>📋 Copy karo</button>
      </div>
      <div class="intro-message" data-intro-message="${esc(key)}">${esc(message || '—')}</div>
    </div>`;
  return `<div class="intro-view">
    ${box('Intro Message', 'initialGreeting', messages.initialGreeting)}
    ${box('First Turn Message', 'firstTurn', messages.firstTurn)}
  </div>`;
}

function activeFileForSingle() {
  const files = state.singleResult.files;
  if (state.singleActiveFile >= files.length) state.singleActiveFile = 0;
  return files[state.singleActiveFile];
}

function renderSingleResultArea() {
  const result = state.singleResult;
  const container = $('templateResult');
  if (!result) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }
  const file = activeFileForSingle();
  const intro = isIntroFile(file);
  const previewHtml = intro
    ? introBoxesHtml(file)
    : `<div class="preview-toolbar">
        <span class="preview-filename">${esc(fileTabLabel(file.name))} · ${file.lines} lines</span>
        <div class="preview-actions">
          <button type="button" class="btn btn-sm" id="singleCopyBtn">📋 Copy karo</button>
        </div>
      </div>
      <div class="preview-box" id="singlePreview"></div>`;

  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="result-panel">
      <div class="result-head">
        <div>
          <h2>✅ Script ready hai!</h2>
          <p class="result-meta">
            ${esc(result.displayName)} · ZIP folder: <code>${esc(result.folderName)}/</code> · ${result.files.length} files${
              result.saved ? ` · Saved: <strong>${esc(result.saved.name)}</strong>` : ''
            }
          </p>
        </div>
        <div class="result-actions">
          <button type="button" class="btn btn-sm btn-voice has-tooltip" id="singleVoiceAddBtn" title="${esc(
            VOICE_CALLING_TOOLTIP
          )}" data-tooltip="${esc(VOICE_CALLING_TOOLTIP)}">Add to Voice Calling</button>
          <button type="button" class="btn btn-sm" id="singleDownloadBtn">⬇️ Download ${esc(file.name)}</button>
          <button type="button" class="btn btn-primary" id="singleZipBtn">⬇️ Download ZIP</button>
        </div>
      </div>
      ${variablesBoxHtml(result.variables)}
      ${warningsHtml(result.warnings)}
      <div class="tabs-scroll" role="tablist">
        ${fileTabsHtml(result.files, state.singleActiveFile)}
      </div>
      ${previewHtml}
    </div>`;

  if (!intro) {
    setPreviewContent($('singlePreview'), file.content);
    $('singleCopyBtn').addEventListener('click', () => copyText(file.content));
  } else {
    container.querySelectorAll('[data-copy-intro]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.copyIntro;
        copyText((file.introMessages && file.introMessages[key]) || '');
      });
    });
  }

  container.querySelectorAll('[data-file-index]').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.singleActiveFile = Number(tab.dataset.fileIndex);
      renderSingleResultArea();
    });
  });
  const singleVoiceBtn = $('singleVoiceAddBtn');
  if (singleVoiceBtn) {
    singleVoiceBtn.addEventListener('click', () =>
      openVoiceKeyModal(buildVoiceCallingPayload(result), singleVoiceBtn)
    );
  }
  $('singleDownloadBtn').addEventListener('click', () => downloadTextFile(file.name, file.content));
  $('singleZipBtn').addEventListener('click', () => downloadZip('single'));
}

function getActiveAllFile(tpl) {
  const idx = state.allFileIndex[tpl.templateId] || 0;
  return tpl.files[idx] || tpl.files[0];
}

function renderAllResult() {
  const result = state.allResult;
  const container = $('allResult');
  if (!result) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  const cardsHtml = result.templates
    .map((tpl, idx) => {
      const expanded = state.allExpanded.has(tpl.templateId);
      const file = getActiveAllFile(tpl);
      const activeIdx = tpl.files.indexOf(file);
      const intro = isIntroFile(file);

      const tplKey = tpl.templateId || tpl.templateName || String(idx);
      const addedId = state.voiceAddedByTemplate[tplKey];

      const bodyHtml = expanded
        ? `<div class="tpl-card-body">
            ${tpl.warnings && tpl.warnings.length ? warningsHtml(tpl.warnings) : ''}
            <div class="tabs-scroll" role="tablist">
              ${fileTabsHtml(tpl.files, activeIdx)}
            </div>
            ${
              intro
                ? introBoxesHtml(file, idx)
                : `<div class="preview-toolbar">
                    <span class="preview-filename">${esc(tpl.templateName)}/${esc(fileTabLabel(file.name))} · ${file.lines} lines</span>
                    <div class="preview-actions">
                      <button type="button" class="btn btn-sm" data-copy-normal="${idx}">📋 Copy karo</button>
                    </div>
                  </div>
                  <div class="preview-box" data-preview="${idx}"></div>`
            }
          </div>`
        : '';

      return `
        <div class="tpl-result-card ${expanded ? 'open' : ''}" data-card="${idx}">
          <div class="tpl-card-head">
            <button type="button" class="tpl-card-toggle" data-toggle-card="${idx}" aria-expanded="${expanded ? 'true' : 'false'}">
              <span class="chevron" aria-hidden="true">${expanded ? '▾' : '▸'}</span>
              <span class="tpl-card-title">${esc(tpl.displayName)}</span>
              <span class="pill">${tpl.files.length} files</span>
            </button>
            <div class="tpl-card-actions">
              <button type="button" class="btn btn-sm btn-voice has-tooltip${addedId ? ' voice-added' : ''}" data-voice-add-card="${idx}" title="${esc(
                VOICE_CALLING_TOOLTIP
              )}" data-tooltip="${esc(VOICE_CALLING_TOOLTIP)}"${addedId ? ' disabled' : ''}>${
                addedId ? `✅ Added (ID ${esc(addedId)})` : 'Add to Voice Calling'
              }</button>
              <button type="button" class="btn btn-sm" data-download-active="${idx}" title="${esc(file.name)} download karo">⬇️ Download .md</button>
              <button type="button" class="btn btn-sm btn-primary" data-zip-card="${idx}">⬇️ Download ZIP</button>
            </div>
          </div>
          ${bodyHtml}
        </div>`;
    })
    .join('');

  const allAdded =
    result.templates.length > 0 &&
    result.templates.every((tpl, idx) => {
      const key = tpl.templateId || tpl.templateName || String(idx);
      return Boolean(state.voiceAddedByTemplate[key]);
    });

  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="result-panel">
      <div class="result-head">
        <div>
          <h2>✅ Sabhi scripts ready hain!</h2>
          <p class="result-meta">
            ${result.templates.length} templates · ZIP folder: <code>${esc(result.folderName)}/</code> · total
            ${result.templates.reduce((sum, t) => sum + t.files.length, 0)} files${
              result.saved ? ` · Saved: <strong>${esc(result.saved.name)}</strong>` : ''
            }
          </p>
        </div>
        <div class="result-actions">
          <button type="button" class="btn btn-sm btn-voice has-tooltip${allAdded ? ' voice-added' : ''}" id="allVoiceAddBtn" title="${esc(
            VOICE_CALLING_ALL_TOOLTIP
          )}" data-tooltip="${esc(VOICE_CALLING_ALL_TOOLTIP)}"${allAdded ? ' disabled' : ''}>Add All to Voice Calling</button>
          <button type="button" class="btn btn-primary" id="allZipBtn">⬇️ Download All ZIP</button>
        </div>
      </div>
      ${variablesBoxHtml(result.variables)}
      ${warningsHtml(result.warnings)}
      <div class="all-cards">${cardsHtml}</div>
    </div>`;

  // Populate normal previews
  container.querySelectorAll('[data-preview]').forEach((pre) => {
    const idx = Number(pre.dataset.preview);
    const tpl = result.templates[idx];
    if (tpl) setPreviewContent(pre, getActiveAllFile(tpl).content);
  });

  // Toggle card expand/collapse
  container.querySelectorAll('[data-toggle-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.toggleCard);
      const tpl = result.templates[idx];
      if (!tpl) return;
      if (state.allExpanded.has(tpl.templateId)) state.allExpanded.delete(tpl.templateId);
      else state.allExpanded.add(tpl.templateId);
      renderAllResult();
    });
  });

  // File tabs per card
  container.querySelectorAll('[data-card]').forEach((cardEl) => {
    const idx = Number(cardEl.dataset.card);
    const tpl = result.templates[idx];
    if (!tpl) return;
    cardEl.querySelectorAll('[data-file-index]').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.allFileIndex[tpl.templateId] = Number(tab.dataset.fileIndex);
        renderAllResult();
      });
    });
  });

  // Copy buttons (normal files)
  container.querySelectorAll('[data-copy-normal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = result.templates[Number(btn.dataset.copyNormal)];
      if (tpl) copyText(getActiveAllFile(tpl).content);
    });
  });

  // Copy buttons (intro boxes)
  container.querySelectorAll('[data-copy-intro]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = result.templates[Number(btn.dataset.cardIndex)];
      if (!tpl) return;
      const file = getActiveAllFile(tpl);
      const key = btn.dataset.copyIntro;
      copyText((file.introMessages && file.introMessages[key]) || '');
    });
  });

  // Download active file per card
  container.querySelectorAll('[data-download-active]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = result.templates[Number(btn.dataset.downloadActive)];
      if (!tpl) return;
      const file = getActiveAllFile(tpl);
      downloadTextFile(file.name, file.content);
    });
  });

  // Download ZIP per card
  container.querySelectorAll('[data-zip-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = result.templates[Number(btn.dataset.zipCard)];
      if (tpl) downloadTemplateZip(tpl, btn);
    });
  });

  // Add to Voice Calling per template card
  container.querySelectorAll('[data-voice-add-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const idx = Number(btn.dataset.voiceAddCard);
      const tpl = result.templates[idx];
      if (!tpl) return;
      const templateKey = tpl.templateId || tpl.templateName || String(idx);
      openVoiceKeyModal(buildVoiceCallingPayload(result, tpl), btn, { templateKey });
    });
  });

  const allVoiceBtn = $('allVoiceAddBtn');
  if (allVoiceBtn) {
    allVoiceBtn.addEventListener('click', () => {
      if (allVoiceBtn.disabled) return;
      openVoiceKeyModalAll(result, allVoiceBtn);
    });
  }

  $('allZipBtn').addEventListener('click', () => downloadZip('all'));
}

/* ---------------- Generate ---------------- */

function currentValues() {
  const values = {};
  for (const [key, val] of Object.entries(state.values)) {
    if (String(val || '').trim() !== '') values[key] = String(val).trim();
  }
  return values;
}

async function handleSingleGenerate(event) {
  event.preventDefault();
  if (!state.selectedTemplate) return;
  const missing = validateFields(state.selectedTemplate.fields);
  if (missing.length) {
    updateSingleValidation();
    showToast(`Pehle ${missing.length} required fields bharo`);
    return;
  }
  const btn = $('templateGenerateBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Ban raha hai…';
  showGlobalError('');
  try {
    const values = currentValues();
    const saveNameInput = $('singleSaveName');
    const saveName = saveNameInput ? saveNameInput.value.trim() : '';
    const result = await apiJson('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId: state.selectedTemplate.id, values, saveName }),
    });
    state.singleResult = result;
    state.singleValuesUsed = values;
    state.singleActiveFile = 0;
    if (saveNameInput) saveNameInput.value = '';
    if (result.saved) await loadSavedScripts();
    renderSingleResultArea();
    $('templateResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(result.saved ? `Script ready · Saved ✅ (${result.saved.name})` : 'Script ready ho gayi ✅');
  } catch (err) {
    if (err.data && err.data.missing) {
      showGlobalError(`Required fields baaki hain: ${err.data.missing.join(', ')}`);
    } else {
      showGlobalError(`Script generate nahi hui: ${err.message}`);
    }
  } finally {
    btn.textContent = originalText;
    updateSingleValidation();
  }
}

async function handleAllGenerate(event) {
  event.preventDefault();
  const missing = validateFields(state.allFields);
  if (missing.length) {
    updateAllValidation();
    showToast(`Pehle ${missing.length} required fields bharo`);
    return;
  }
  const btn = $('allGenerateBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ Sab ban rahe hain…';
  showGlobalError('');
  try {
    const values = currentValues();
    const saveNameInput = $('allSaveName');
    const saveName = saveNameInput ? saveNameInput.value.trim() : '';
    const result = await apiJson('/api/generate-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values, saveName }),
    });
    state.allResult = result;
    state.allValuesUsed = values;
    state.voiceAddedByTemplate = {};
    state.allFileIndex = {};
    result.templates.forEach((tpl) => {
      state.allFileIndex[tpl.templateId] = 0;
    });
    state.allExpanded = new Set(result.templates.length ? [result.templates[0].templateId] : []);
    if (saveNameInput) saveNameInput.value = '';
    if (result.saved) await loadSavedScripts();
    renderAllResult();
    $('allResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast(result.saved ? `Sabhi scripts ready · Saved ✅ (${result.saved.name})` : 'Sabhi scripts ready ho gayi ✅');
  } catch (err) {
    if (err.data && err.data.missing) {
      showGlobalError(`Required fields baaki hain: ${err.data.missing.join(', ')}`);
    } else {
      showGlobalError(`Scripts generate nahi hui: ${err.message}`);
    }
  } finally {
    btn.textContent = originalText;
    updateAllValidation();
  }
}

/* ---------------- Copy / Download ---------------- */

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    showToast('Copy ho gaya ✅');
  } catch {
    showToast('Copy nahi ho paya — manually select karke copy karo');
  }
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadTextFile(filename, content) {
  triggerDownload(new Blob([content], { type: 'text/markdown;charset=utf-8' }), filename);
}

function filenameFromDisposition(header, fallback) {
  if (!header) return fallback;
  const match = header.match(/filename="?([^";]+)"?/i);
  return match ? match[1] : fallback;
}

async function downloadZip(mode) {
  const result = mode === 'single' ? state.singleResult : state.allResult;
  const values = mode === 'single' ? state.singleValuesUsed : state.allValuesUsed;
  if (!result || !values) return;
  const btn = $(mode === 'single' ? 'singleZipBtn' : 'allZipBtn');
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ ZIP ban raha hai…';
  try {
    const payload = mode === 'single' ? { templateId: result.templateId, values } : { values };
    const res = await fetch('/api/zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let message = `ZIP fail (${res.status})`;
      try {
        const data = await res.json();
        if (data && data.error) message = data.error;
      } catch {
        /* ignore */
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    const fallback =
      mode === 'single'
        ? `${result.folderName}-${result.templateId}.zip`
        : `${result.folderName}-all-scripts.zip`;
    const filename = filenameFromDisposition(res.headers.get('Content-Disposition'), fallback);
    triggerDownload(blob, filename);
    showToast('ZIP download ho gaya ✅');
  } catch (err) {
    showGlobalError(`ZIP download nahi hua: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

async function downloadTemplateZip(tpl, btn) {
  const result = state.allResult;
  const values = state.allValuesUsed;
  if (!result || !values || !tpl) return;
  const originalText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '⏳ ZIP…';
  try {
    const res = await fetch('/api/zip', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId: tpl.templateId, values, nested: true }),
    });
    if (!res.ok) {
      let message = `ZIP fail (${res.status})`;
      try {
        const data = await res.json();
        if (data && data.error) message = data.error;
      } catch {
        /* ignore */
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    const fallback = `${result.folderName}-${tpl.templateId}.zip`;
    const filename = filenameFromDisposition(res.headers.get('Content-Disposition'), fallback);
    triggerDownload(blob, filename);
    showToast(`${tpl.displayName} ZIP download ho gaya ✅`);
  } catch (err) {
    showGlobalError(`ZIP download nahi hua: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
}

/* ---------------- Saved Scripts ---------------- */

function showSavedListView() {
  $('savedListView').classList.remove('hidden');
  $('savedDetailView').classList.add('hidden');
}

function showSavedDetailView() {
  $('savedListView').classList.add('hidden');
  $('savedDetailView').classList.remove('hidden');
}

async function loadSavedScripts() {
  try {
    const data = await apiJson('/api/saved-scripts');
    state.savedScripts = data.scripts || [];
    renderSavedList();
  } catch (err) {
    $('savedList').innerHTML = `<div class="saved-empty">Saved scripts load nahi hui: ${esc(err.message)}</div>`;
  }
}

function renderSavedList() {
  const list = $('savedList');
  const q = state.savedQuery.trim().toLowerCase();
  const items = state.savedScripts.filter((s) => !q || String(s.name || '').toLowerCase().includes(q));

  if (!state.savedScripts.length) {
    list.innerHTML =
      '<div class="saved-empty">Abhi koi script saved nahi hai. Koi template kholo aur "Script Ready karo" dabao — result yahan save ho jayega.</div>';
    return;
  }
  if (!items.length) {
    list.innerHTML = `<div class="saved-empty">"${esc(state.savedQuery.trim())}" naam se koi saved script nahi mili.</div>`;
    return;
  }

  list.innerHTML = items
    .map((s) => {
      const tplNames = (s.templates || []).map((t) => t.displayName).join(', ');
      const tplLabel = s.mode === 'all' ? `All Scripts · ${s.templateCount} templates (${tplNames})` : tplNames || 'Script';
      return `
        <div class="saved-item" data-saved-id="${esc(s.id)}">
          <div class="saved-item-main">
            <h3 class="saved-item-name">${esc(s.name)}</h3>
            <p class="saved-item-meta">
              ${esc(tplLabel)}${s.schoolName ? ` · School: ${esc(s.schoolName)}` : ''} · ${esc(formatSavedDate(s.createdAt))} · ${s.fileCount || 0} files
            </p>
          </div>
          <div class="saved-item-actions">
            <button type="button" class="btn btn-sm btn-primary" data-saved-action="open" data-saved-id="${esc(s.id)}">👁️ Open</button>
            <button type="button" class="btn btn-sm" data-saved-action="zip" data-saved-id="${esc(s.id)}">⬇️ Download ZIP</button>
            <button type="button" class="btn btn-sm btn-danger-soft" data-saved-action="delete" data-saved-id="${esc(s.id)}">🗑️ Delete</button>
          </div>
        </div>`;
    })
    .join('');

  list.querySelectorAll('[data-saved-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.savedId;
      const rec = state.savedScripts.find((s) => s.id === id);
      if (btn.dataset.savedAction === 'open') openSavedScript(id);
      else if (btn.dataset.savedAction === 'zip') downloadSavedZip(id, null, btn);
      else if (btn.dataset.savedAction === 'delete') openDeleteSavedModal(id, rec ? rec.name : id);
    });
  });
}

async function openSavedScript(id) {
  showGlobalError('');
  try {
    const data = await apiJson(`/api/saved-scripts/${encodeURIComponent(id)}`);
    const record = data.script;
    state.savedDetailRecord = record;
    state.savedDetailFileIndex = 0;
    state.savedAllFileIndex = {};
    const tpls = (record.result && record.result.templates) || [];
    state.savedAllExpanded = new Set(tpls.length ? [tpls[0].templateId] : []);
    renderSavedDetail();
    showSavedDetailView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    showGlobalError(`Saved script open nahi hui: ${err.message}`);
  }
}

function getSavedAllFile(tpl) {
  const idx = state.savedAllFileIndex[tpl.templateId] || 0;
  return (tpl.files || [])[idx] || (tpl.files || [])[0] || { name: '', content: '', lines: 0 };
}

function savedDetailHeadHtml(record) {
  const result = record.result || {};
  const tplNames = (record.templates || []).map((t) => t.displayName).join(', ');
  const metaLabel =
    record.mode === 'all'
      ? `All Scripts · ${(record.templates || []).length} templates`
      : tplNames || 'Script';
  return `
    <div class="result-head">
      <div>
        <h2>💾 ${esc(record.name)}</h2>
        <p class="result-meta">
          ${esc(metaLabel)} · Saved: ${esc(formatSavedDate(record.createdAt))}${
            record.schoolName ? ` · School: ${esc(record.schoolName)}` : ''
          }
        </p>
      </div>
      <div class="result-actions">
        <button type="button" class="btn btn-primary" id="savedZipBtn">⬇️ Download ZIP</button>
        <button type="button" class="btn btn-danger-soft" id="savedDeleteBtn">🗑️ Delete</button>
      </div>
    </div>
    ${variablesBoxHtml(result.variables)}`;
}

function renderSavedDetail() {
  const record = state.savedDetailRecord;
  const container = $('savedDetail');
  if (!record) {
    container.innerHTML = '';
    return;
  }
  const result = record.result || {};

  if (record.mode === 'single') {
    const files = result.files || [];
    if (!files.length) {
      container.innerHTML = '<div class="result-panel"><div class="saved-empty">Is saved script me koi file nahi hai.</div></div>';
      return;
    }
    if (state.savedDetailFileIndex >= files.length) state.savedDetailFileIndex = 0;
    const file = files[state.savedDetailFileIndex];
    const intro = isIntroFile(file);
    const previewHtml = intro
      ? introBoxesHtml(file)
      : `<div class="preview-toolbar">
          <span class="preview-filename">${esc(fileTabLabel(file.name))} · ${file.lines} lines</span>
          <div class="preview-actions">
            <button type="button" class="btn btn-sm" id="savedFileCopyBtn">📋 Copy karo</button>
          </div>
        </div>
        <div class="preview-box" id="savedPreview"></div>`;

    container.innerHTML = `
      <div class="result-panel">
        ${savedDetailHeadHtml(record)}
        ${result.warnings && result.warnings.length ? warningsHtml(result.warnings) : ''}
        <div class="tabs-scroll" role="tablist">
          ${fileTabsHtml(files, state.savedDetailFileIndex)}
        </div>
        ${previewHtml}
        <div class="saved-detail-actions">
          <button type="button" class="btn btn-sm" id="savedActiveFileDownloadBtn">⬇️ Download ${esc(file.name)}</button>
        </div>
      </div>`;

    if (!intro) {
      setPreviewContent($('savedPreview'), file.content);
      $('savedFileCopyBtn').addEventListener('click', () => copyText(file.content));
    } else {
      container.querySelectorAll('[data-copy-intro]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.copyIntro;
          copyText((file.introMessages && file.introMessages[key]) || '');
        });
      });
    }
    container.querySelectorAll('[data-file-index]').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.savedDetailFileIndex = Number(tab.dataset.fileIndex);
        renderSavedDetail();
      });
    });
    $('savedActiveFileDownloadBtn').addEventListener('click', () => downloadTextFile(file.name, file.content));
    $('savedZipBtn').addEventListener('click', () => downloadSavedZip(record.id, null));
    $('savedDeleteBtn').addEventListener('click', () => openDeleteSavedModal(record.id, record.name));
    return;
  }

  // All Scripts saved record
  const templates = result.templates || [];
  const cardsHtml = templates
    .map((tpl, idx) => {
      const expanded = state.savedAllExpanded.has(tpl.templateId);
      const file = getSavedAllFile(tpl);
      const activeIdx = Math.max(0, (tpl.files || []).indexOf(file));
      const intro = isIntroFile(file);
      const bodyHtml = expanded
        ? `<div class="tpl-card-body">
            <div class="tabs-scroll" role="tablist">
              ${fileTabsHtml(tpl.files || [], activeIdx)}
            </div>
            ${
              intro
                ? introBoxesHtml(file, idx)
                : `<div class="preview-toolbar">
                    <span class="preview-filename">${esc(tpl.templateName)}/${esc(fileTabLabel(file.name))} · ${file.lines} lines</span>
                    <div class="preview-actions">
                      <button type="button" class="btn btn-sm" data-saved-copy-normal="${idx}">📋 Copy karo</button>
                    </div>
                  </div>
                  <div class="preview-box" data-saved-preview="${idx}"></div>`
            }
          </div>`
        : '';
      return `
        <div class="tpl-result-card ${expanded ? 'open' : ''}" data-saved-card="${idx}">
          <div class="tpl-card-head">
            <button type="button" class="tpl-card-toggle" data-saved-toggle-card="${idx}" aria-expanded="${expanded ? 'true' : 'false'}">
              <span class="chevron" aria-hidden="true">${expanded ? '▾' : '▸'}</span>
              <span class="tpl-card-title">${esc(tpl.displayName)}</span>
              <span class="pill">${(tpl.files || []).length} files</span>
            </button>
            <div class="tpl-card-actions">
              <button type="button" class="btn btn-sm" data-saved-download-active="${idx}">⬇️ Download .md</button>
              <button type="button" class="btn btn-sm btn-primary" data-saved-zip-card="${idx}">⬇️ Download ZIP</button>
            </div>
          </div>
          ${bodyHtml}
        </div>`;
    })
    .join('');

  container.innerHTML = `
    <div class="result-panel">
      ${savedDetailHeadHtml(record)}
      ${result.warnings && result.warnings.length ? warningsHtml(result.warnings) : ''}
      <div class="all-cards">${cardsHtml}</div>
    </div>`;

  container.querySelectorAll('[data-saved-preview]').forEach((pre) => {
    const idx = Number(pre.dataset.savedPreview);
    const tpl = templates[idx];
    if (tpl) setPreviewContent(pre, getSavedAllFile(tpl).content);
  });

  container.querySelectorAll('[data-saved-toggle-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = templates[Number(btn.dataset.savedToggleCard)];
      if (!tpl) return;
      if (state.savedAllExpanded.has(tpl.templateId)) state.savedAllExpanded.delete(tpl.templateId);
      else state.savedAllExpanded.add(tpl.templateId);
      renderSavedDetail();
    });
  });

  container.querySelectorAll('[data-saved-card]').forEach((cardEl) => {
    const idx = Number(cardEl.dataset.savedCard);
    const tpl = templates[idx];
    if (!tpl) return;
    cardEl.querySelectorAll('[data-file-index]').forEach((tab) => {
      tab.addEventListener('click', () => {
        state.savedAllFileIndex[tpl.templateId] = Number(tab.dataset.fileIndex);
        renderSavedDetail();
      });
    });
  });

  container.querySelectorAll('[data-saved-copy-normal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = templates[Number(btn.dataset.savedCopyNormal)];
      if (tpl) copyText(getSavedAllFile(tpl).content);
    });
  });

  container.querySelectorAll('[data-copy-intro]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = templates[Number(btn.dataset.cardIndex)];
      if (!tpl) return;
      const file = getSavedAllFile(tpl);
      const key = btn.dataset.copyIntro;
      copyText((file.introMessages && file.introMessages[key]) || '');
    });
  });

  container.querySelectorAll('[data-saved-download-active]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = templates[Number(btn.dataset.savedDownloadActive)];
      if (!tpl) return;
      const file = getSavedAllFile(tpl);
      downloadTextFile(file.name, file.content);
    });
  });

  container.querySelectorAll('[data-saved-zip-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tpl = templates[Number(btn.dataset.savedZipCard)];
      if (tpl) downloadSavedZip(record.id, tpl.templateName, btn);
    });
  });

  $('savedZipBtn').addEventListener('click', () => downloadSavedZip(record.id, null));
  $('savedDeleteBtn').addEventListener('click', () => openDeleteSavedModal(record.id, record.name));
}

async function downloadSavedZip(id, templateName, btn) {
  const targetBtn = btn || $('savedZipBtn');
  const originalText = targetBtn ? targetBtn.textContent : '';
  if (targetBtn) {
    targetBtn.disabled = true;
    targetBtn.textContent = '⏳ ZIP…';
  }
  try {
    const url =
      `/api/saved-scripts/${encodeURIComponent(id)}/zip` +
      (templateName ? `?template=${encodeURIComponent(templateName)}` : '');
    const res = await fetch(url);
    if (!res.ok) {
      let message = `ZIP fail (${res.status})`;
      try {
        const data = await res.json();
        if (data && data.error) message = data.error;
      } catch {
        /* ignore */
      }
      throw new Error(message);
    }
    const blob = await res.blob();
    const fallback = templateName ? `${templateName}.zip` : 'saved-script.zip';
    const filename = filenameFromDisposition(res.headers.get('Content-Disposition'), fallback);
    triggerDownload(blob, filename);
    showToast('ZIP download ho gaya ✅');
  } catch (err) {
    showGlobalError(`ZIP download nahi hua: ${err.message}`);
  } finally {
    if (targetBtn) {
      targetBtn.disabled = false;
      targetBtn.textContent = originalText;
    }
  }
}

/* ---------------- Bootstrap ---------------- */

async function loadBootstrap() {
  showGlobalError('');
  try {
    const data = await apiJson('/api/templates');
    state.templates = data.templates || [];
    state.allFields = (data.all && data.all.fields) || [];
    state.allVariables = (data.all && data.all.variables) || [];
    state.allRequestFields = (data.all && data.all.requestFields) || [];
    state.allConfirmItems = (data.all && data.all.confirmItems) || [];
    state.allFieldsRendered = false;
    renderGallery();
    renderAllVariables();
    if (state.allFields.length) {
      // If all panel already visible, re-render fields
      if (!$('allPanel').classList.contains('hidden')) renderAllForm();
    }
    $('gallerySubtitle').textContent = `${state.templates.length} templates mile — kisi bhi card par click karke form kholo. Sabhi ek saath bharne ke liye "Sabhi Scripts ek saath" tab kholo.`;
  } catch (err) {
    showGlobalError(`Templates load nahi ho paye: ${err.message}`);
    $('gallerySubtitle').textContent = 'Templates load nahi ho paye.';
    $('templateGrid').innerHTML = '<div class="loading-state">Server se connect nahi ho paya. Page refresh karo.</div>';
  }
}

function init() {
  initTheme();
  $('templateForm').addEventListener('submit', handleSingleGenerate);
  $('allForm').addEventListener('submit', handleAllGenerate);
  $('backToGalleryBtn').addEventListener('click', () => {
    showGlobalError('');
    setView('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.querySelectorAll('.mode-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.mode === 'all') openAllScriptsChoiceModal();
      else setHomeMode(btn.dataset.mode);
    });
  });
  $('refreshGalleryBtn').addEventListener('click', async () => {
    await loadBootstrap();
    if (state.homeMode === 'all') renderAllForm();
    showToast('Templates refresh ho gaye');
  });

  // Saved Scripts
  $('refreshSavedBtn').addEventListener('click', async () => {
    await loadSavedScripts();
    showSavedListView();
    showToast('Saved scripts refresh ho gayi');
  });
  $('savedSearchInput').addEventListener('input', () => {
    state.savedQuery = $('savedSearchInput').value;
    renderSavedList();
  });
  $('savedBackBtn').addEventListener('click', async () => {
    state.savedDetailRecord = null;
    showSavedListView();
    await loadSavedScripts();
  });

  // Variable copy buttons (shared across forms/results/saved previews)
  document.addEventListener('click', (event) => {
    const copyOne = event.target.closest('[data-copy-variable]');
    if (copyOne) {
      event.preventDefault();
      copyText(copyOne.dataset.copyVariable);
      return;
    }
    const copyAll = event.target.closest('[data-copy-all-variables]');
    if (copyAll) {
      event.preventDefault();
      const box = copyAll.closest('.variables-box');
      if (!box) return;
      const names = Array.from(box.querySelectorAll('.variable-name'))
        .map((el) => el.textContent.trim())
        .filter(Boolean);
      copyText(names.join('\n'));
    }
  });

  // Operator controls
  $('manageTemplatesBtn').addEventListener('click', openPasscodeModal);
  $('addTemplateBtn').addEventListener('click', openAddTemplateModal);
  $('lockTemplatesBtn').addEventListener('click', lockOperator);
  $('passcodeForm').addEventListener('submit', handlePasscodeSubmit);
  $('passcodeCloseBtn').addEventListener('click', closePasscodeModal);
  $('passcodeCancelBtn').addEventListener('click', closePasscodeModal);
  $('editorForm').addEventListener('submit', handleEditorSubmit);
  $('editorCloseBtn').addEventListener('click', closeEditorModal);
  $('editorCancelBtn').addEventListener('click', closeEditorModal);
  $('editorName').addEventListener('input', () => {
    updateEditorSlugPreview();
    updateEditorValidation();
  });
  $('editorDescFile').addEventListener('change', handleEditorDescFileChange);
  $('deleteCancelBtn').addEventListener('click', closeDeleteModal);
  $('deleteCloseBtn').addEventListener('click', closeDeleteModal);
  $('deleteConfirmBtn').addEventListener('click', handleDeleteConfirm);
  $('voiceKeyForm').addEventListener('submit', handleVoiceKeySubmit);
  $('voiceKeyCancelBtn').addEventListener('click', closeVoiceKeyModal);
  $('voiceKeyCloseBtn').addEventListener('click', closeVoiceKeyModal);
  $('choiceCloseBtn').addEventListener('click', closeChoiceModal);
  $('choiceFormBtn').addEventListener('click', handleChoiceOpenForm);
  $('choiceRequestBtn').addEventListener('click', handleChoiceRequest);
  $('choiceBackBtn').addEventListener('click', handleChoiceBack);
  $('choiceCopyBtn').addEventListener('click', handleChoiceCopy);
  $('choiceOpenFormBtn').addEventListener('click', handleChoiceOpenForm);

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target !== backdrop) return;
      if (backdrop.id === 'passcodeModal') closePasscodeModal();
      else if (backdrop.id === 'editorModal') closeEditorModal();
      else if (backdrop.id === 'deleteModal') closeDeleteModal();
      else if (backdrop.id === 'voiceKeyModal') closeVoiceKeyModal();
      else if (backdrop.id === 'choiceModal') closeChoiceModal();
    });
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!$('deleteModal').classList.contains('hidden')) closeDeleteModal();
    else if (!$('choiceModal').classList.contains('hidden')) closeChoiceModal();
    else if (!$('voiceKeyModal').classList.contains('hidden')) closeVoiceKeyModal();
    else if (!$('passcodeModal').classList.contains('hidden')) closePasscodeModal();
    else if (!$('editorModal').classList.contains('hidden')) closeEditorModal();
  });

  loadSessionState().then(() => loadBootstrap());
}

document.addEventListener('DOMContentLoaded', init);
