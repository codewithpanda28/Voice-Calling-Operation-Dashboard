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
};

const $ = (id) => document.getElementById(id);

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  const usedBadge = field.usedIn && field.usedIn.length
    ? `<span class="used-in">${field.usedIn.length} template${field.usedIn.length > 1 ? 's' : ''} me use hota hai</span>`
    : '';
  const reqAttr = field.required ? 'true' : 'false';
  const input = long
    ? `<textarea id="${id}" data-token="${esc(field.token)}" data-required="${reqAttr}" rows="2" placeholder="${esc(hint || 'Yahan likho…')}">${esc(value)}</textarea>`
    : `<input id="${id}" type="text" data-token="${esc(field.token)}" data-required="${reqAttr}" value="${esc(value)}" placeholder="${esc(hint || 'Yahan likho…')}" />`;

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
      return `
        <button type="button" class="template-card" data-template-id="${esc(tpl.id)}">
          <h3 class="card-title">${esc(tpl.displayName)}</h3>
          ${descHtml}
        </button>`;
    })
    .join('');

  grid.querySelectorAll('.template-card').forEach((card) => {
    card.addEventListener('click', () => openTemplateForm(card.dataset.templateId));
  });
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
  if (mode === 'all') {
    renderAllForm();
    syncFormInputs($('allForm'));
    updateAllValidation();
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

function fileTabsHtml(files, activeIndex) {
  return files
    .map((file, idx) => {
      const badge = file.isTest ? ' <span class="pill" style="padding:1px 6px;font-size:10px">test</span>' : '';
      return `<button type="button" class="tab-btn ${idx === activeIndex ? 'active' : ''}" data-file-index="${idx}">
        ${esc(file.name)}${badge}<span class="lines">${file.lines} lines</span>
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
        <span class="preview-filename">${esc(file.name)} · ${file.lines} lines</span>
        <div class="preview-actions">
          <button type="button" class="btn btn-sm" id="singleCopyBtn">📋 Copy karo</button>
        </div>
      </div>
      <pre class="preview-box" id="singlePreview"></pre>`;

  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="result-panel">
      <div class="result-head">
        <div>
          <h2>✅ Script ready hai!</h2>
          <p class="result-meta">
            ${esc(result.displayName)} · ZIP folder: <code>${esc(result.folderName)}/</code> · ${result.files.length} files
          </p>
        </div>
        <div class="result-actions">
          <button type="button" class="btn btn-sm" id="singleDownloadBtn">⬇️ Download ${esc(file.name)}</button>
          <button type="button" class="btn btn-primary" id="singleZipBtn">⬇️ Download ZIP</button>
        </div>
      </div>
      ${warningsHtml(result.warnings)}
      <div class="tabs-scroll" role="tablist">
        ${fileTabsHtml(result.files, state.singleActiveFile)}
      </div>
      ${previewHtml}
    </div>`;

  if (!intro) {
    $('singlePreview').textContent = file.content;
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
                    <span class="preview-filename">${esc(tpl.templateName)}/${esc(file.name)} · ${file.lines} lines</span>
                    <div class="preview-actions">
                      <button type="button" class="btn btn-sm" data-copy-normal="${idx}">📋 Copy karo</button>
                    </div>
                  </div>
                  <pre class="preview-box" data-preview="${idx}"></pre>`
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
              <button type="button" class="btn btn-sm" data-download-active="${idx}" title="${esc(file.name)} download karo">⬇️ Download .md</button>
              <button type="button" class="btn btn-sm btn-primary" data-zip-card="${idx}">⬇️ Download ZIP</button>
            </div>
          </div>
          ${bodyHtml}
        </div>`;
    })
    .join('');

  container.classList.remove('hidden');
  container.innerHTML = `
    <div class="result-panel">
      <div class="result-head">
        <div>
          <h2>✅ Sabhi scripts ready hain!</h2>
          <p class="result-meta">
            ${result.templates.length} templates · ZIP folder: <code>${esc(result.folderName)}/</code> · total
            ${result.templates.reduce((sum, t) => sum + t.files.length, 0)} files
          </p>
        </div>
        <div class="result-actions">
          <button type="button" class="btn btn-primary" id="allZipBtn">⬇️ Download All ZIP</button>
        </div>
      </div>
      ${warningsHtml(result.warnings)}
      <div class="all-cards">${cardsHtml}</div>
    </div>`;

  // Populate normal previews
  container.querySelectorAll('pre[data-preview]').forEach((pre) => {
    const idx = Number(pre.dataset.preview);
    const tpl = result.templates[idx];
    if (tpl) pre.textContent = getActiveAllFile(tpl).content;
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
    const result = await apiJson('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId: state.selectedTemplate.id, values }),
    });
    state.singleResult = result;
    state.singleValuesUsed = values;
    state.singleActiveFile = 0;
    renderSingleResultArea();
    $('templateResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast('Script ready ho gayi ✅');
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
    const result = await apiJson('/api/generate-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values }),
    });
    state.allResult = result;
    state.allValuesUsed = values;
    state.allFileIndex = {};
    result.templates.forEach((tpl) => {
      state.allFileIndex[tpl.templateId] = 0;
    });
    state.allExpanded = new Set(result.templates.length ? [result.templates[0].templateId] : []);
    renderAllResult();
    $('allResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
    showToast('Sabhi scripts ready ho gayi ✅');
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

/* ---------------- Bootstrap ---------------- */

async function loadBootstrap() {
  showGlobalError('');
  try {
    const data = await apiJson('/api/templates');
    state.templates = data.templates || [];
    state.allFields = (data.all && data.all.fields) || [];
    state.allFieldsRendered = false;
    renderGallery();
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
    btn.addEventListener('click', () => setHomeMode(btn.dataset.mode));
  });
  $('refreshGalleryBtn').addEventListener('click', async () => {
    await loadBootstrap();
    if (state.homeMode === 'all') renderAllForm();
    showToast('Templates refresh ho gaye');
  });

  loadBootstrap();
}

document.addEventListener('DOMContentLoaded', init);
