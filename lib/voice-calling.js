'use strict';

const fs = require('fs');
const { Client } = require('pg');
const templatesLib = require('./templates');

const DEFAULT_API_BASE = 'https://api.aicalling.shop/api/v1';
const FALLBACK_ENV_FILE =
  process.env.CALLING_FALLBACK_ENV_FILE ||
  '/home/Akash/Desktop/System/Voice Calling/livekit-calling-server/.env.local';

const SUCCESS_CRITERIA_BY_TEMPLATE = {
  Fee_Reminder: ['Payment Date Confirmed', 'Payment Intent - No Date', 'Already Paid - Verify'],
  Parent_Feedback: [
    'Feedback Captured - Positive',
    'Feedback Captured - Mixed',
    'Feedback Captured - Complaint',
    'Feedback Captured - Suggestion Only',
  ],
  Parent_Feedback_Overall: [
    'Feedback Captured - Positive',
    'Feedback Captured - Mixed',
    'Feedback Captured - Complaint',
    'Feedback Captured - Suggestion Only',
  ],
  Academics_Feedback: [
    'Feedback Captured - Positive',
    'Feedback Captured - Mixed',
    'Feedback Captured - Negative',
    'Feedback Captured - Suggestions',
  ],
  Admission_Calling: ['Admission Enquiry - Qualified', 'Admission Enquiry - Partial'],
  Uniform_Reminder: [
    'Uniform Reminder - Acknowledged',
    'Uniform Reminder - Excuse Recorded',
    'Uniform Reminder - No Confirmation',
    'Uniform Reminder - Disputed',
  ],
};

const NON_SUCCESS_CRITERIA_RE =
  /callback|call back|not[\s-]*interested|dnd|wrong[\s-]*number|dropped|other|voicemail|no[\s-]*answer|failed|busy|hung[\s-]*up/i;

// Default script settings copied from the user's configured Voice Calling script.
const VOICE_SCRIPT_DEFAULTS = {
  voiceId: 'f8d2abf3-4827-4338-83d6-1bd19b711302',
  interruptions: true,
  backgroundSound: 'OFFICE_AMBIENCE',
  inactivityPeriod: 5,
  selectedLLM: 'H-3',
  disableUnder35Retries: true,
  prePhrase: 'ji',
  prePhraseConfig: {
    skip: { turns: [] },
    items: [
      { text: 'ji', emotion: 'Curious', category: 'listen' },
      { text: 'hmm', emotion: 'Curious', category: 'listen' },
    ],
    enabled: true,
    language: 'hi',
    instructions: '',
  },
};

function parseSuccessCriteriaFromAnalysis(analysisText) {
  const sectionMatch = String(analysisText || '').match(
    /CALL OUTCOME CATEGORIES([\s\S]*?)(?:\n#{1,6}\s|\n##|$)/i
  );
  const section = sectionMatch ? sectionMatch[1] : String(analysisText || '');
  const out = [];
  const seen = new Set();
  for (const line of section.split(/\r?\n/)) {
    const match =
      line.match(/^\s*[-*+]\s+`([^`]+)`\s*(?:→|->|:)/) ||
      line.match(/^\s*[-*+]\s+\*\*([^*]+)\*\*\s*(?:→|->|:)/) ||
      line.match(/^\s*[-*+]\s+(.+?)\s*(?:→|->)/);
    if (!match) continue;
    const category = match[1].trim();
    if (!category || NON_SUCCESS_CRITERIA_RE.test(category)) continue;
    const key = category.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(category);
  }
  return out;
}

function successCriteriaForTemplate(templateId, templateName) {
  const id = String(templateId || '').trim();
  if (id && SUCCESS_CRITERIA_BY_TEMPLATE[id]) return [...SUCCESS_CRITERIA_BY_TEMPLATE[id]];
  const name = String(templateName || '').trim();
  if (name && SUCCESS_CRITERIA_BY_TEMPLATE[name]) return [...SUCCESS_CRITERIA_BY_TEMPLATE[name]];

  // Fallback for unknown/future built-in templates: parse analysis template synchronously.
  const slug = id || name;
  if (!slug) return [];
  try {
    const tpl = templatesLib.loadTemplateSync(slug);
    const analysisFile = (tpl.contentFiles || []).find((f) => f.name === 'analysis.template.md');
    if (!analysisFile) return [];
    return parseSuccessCriteriaFromAnalysis(analysisFile.text);
  } catch {
    return [];
  }
}

async function successCriteriaForTemplateAsync(templateId, templateName, storeOverride) {
  const known = successCriteriaForTemplate(templateId, templateName);
  if (known.length) return known;
  const slug = String(templateId || templateName || '').trim();
  if (!slug) return [];
  try {
    const tpl = await templatesLib.loadTemplate(slug, storeOverride);
    const analysisFile = (tpl.contentFiles || []).find((f) => f.name === 'analysis.template.md');
    if (!analysisFile) return [];
    return parseSuccessCriteriaFromAnalysis(analysisFile.text);
  } catch {
    return [];
  }
}

function voiceError(message, code) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function validationError(message) {
  return voiceError(message, 'VALIDATION');
}

function readEnvFileValue(filePath, key) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      if (trimmed.slice(0, idx).trim() !== key) continue;
      let value = trimmed.slice(idx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      return value;
    }
  } catch {
    /* ignore unreadable fallback env */
  }
  return '';
}

function resolveCallingDatabaseUrl() {
  const direct = String(process.env.CALLING_DATABASE_URL || '').trim();
  if (direct) return direct;
  return readEnvFileValue(FALLBACK_ENV_FILE, 'DATABASE_URL').trim();
}

function resolveCallingApiBase(env) {
  const configured = String(
    (env && env.VOICE_CALLING_API_BASE) || process.env.VOICE_CALLING_API_BASE || ''
  ).trim();
  return (configured || DEFAULT_API_BASE).replace(/\/+$/, '');
}

function sanitizeError(err) {
  const raw = err && err.message ? err.message : String(err || 'Unknown error');
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[redacted-db-url]')
    .replace(/password\s*=\s*[^\s'"]+/gi, 'password=[redacted]')
    .replace(/sca_[A-Za-z0-9_-]+/g, '[redacted-api-key]');
}

function cleanPayloadText(value) {
  return typeof value === 'string' ? value : '';
}

function normalizeMarkdownText(value) {
  let text = String(value == null ? '' : value);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n');
  text = text.replace(/\n{3,}/g, '\n\n');
  return text.replace(/^\s+|\s+$/g, '');
}

function buildCallScriptRecord(payload) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const files = data.files && typeof data.files === 'object' ? data.files : {};

  const toPlainField = (value) => {
    const raw = cleanPayloadText(value);
    return templatesLib.hasMarkdownSyntax(raw) ? templatesLib.markdownToPlainText(raw) : normalizeMarkdownText(raw);
  };

  const script = toPlainField(files['script.md'] !== undefined ? files['script.md'] : data.script);
  if (!script) throw validationError('Generated script.md content zaroori hai');

  const intro = cleanPayloadText(files['intro.md'] !== undefined ? files['intro.md'] : data.intro);
  const knowledgeBase = toPlainField(
    files['knowledge_base.md'] !== undefined ? files['knowledge_base.md'] : data.knowledgeBase
  );
  const analysis = toPlainField(
    files['analysis.md'] !== undefined ? files['analysis.md'] : data.analysis
  );

  const templateId = String(data.templateId || data.templateName || '').trim();
  const templateName = String(data.templateName || data.templateId || '').trim();
  const displayName = String(data.displayName || templateName.replace(/_/g, ' ')).trim();
  const schoolName = String(data.schoolName || '').trim();
  const label = displayName || templateName || 'Script';
  const name = schoolName ? `${schoolName} — ${label}` : label;

  const descriptionParts = [];
  if (schoolName) descriptionParts.push(schoolName);
  const templateDescription = String(data.description || '').trim();
  if (templateDescription) descriptionParts.push(templateDescription);
  const description = descriptionParts.join(' — ') || name;

  const introMessages = templatesLib.parseIntroMessages(intro);
  const initialGreeting = String(introMessages.initialGreeting || '').trim() || null;
  const firstTurnMessage = String(introMessages.firstTurn || '').trim() || null;

  const customAnalysisPrompt = analysis ? analysis : null;
  const frontendDisplayScript = script;
  const successCriteria = successCriteriaForTemplate(templateId, templateName);

  return {
    templateId,
    templateName,
    name,
    description,
    content: script,
    initialGreeting,
    firstTurnMessage,
    knowledgeBase,
    customAnalysisPrompt,
    frontendDisplayScript,
    successCriteria,
  };
}

async function fetchJsonWithTimeout(url, options, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { res, data };
  } catch {
    throw voiceError('Voice Calling API se connect nahi hua', 'API_ERROR');
  } finally {
    clearTimeout(timer);
  }
}

async function thinkApiRequest(method, apiPath, apiKey, body, requestOptions) {
  const opts = requestOptions && typeof requestOptions === 'object' ? requestOptions : {};
  const url = `${resolveCallingApiBase(opts.env)}${apiPath}`;
  const fetchOptions = {
    method,
    headers: {
      'X-API-Key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  };
  if (body !== undefined) fetchOptions.body = JSON.stringify(body);

  const { res, data } = await fetchJsonWithTimeout(url, fetchOptions);

  if (res.status === 401 || res.status === 403) {
    throw voiceError('API key galat hai', 'INVALID_API_KEY');
  }
  if (!res.ok || data === null) {
    throw voiceError('Voice Calling API se connect nahi hua', 'API_ERROR');
  }
  return data;
}

async function updateRemainingFieldsInDb({
  scriptId,
  shopDomain,
  name,
  description,
  firstTurnMessage,
  customAnalysisPrompt,
  knowledgeBase,
  frontendDisplayScript,
  successCriteria,
  connectionString: connectionStringOverride,
}) {
  const connectionString = String(connectionStringOverride || resolveCallingDatabaseUrl()).trim();
  if (!connectionString) throw new Error('CALLING_DATABASE_URL configured nahi hai');
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 8000,
  });
  let knowledgeBookId = null;
  try {
    await client.connect();

    // a) Verify created script row & get userId
    const scriptRow = await client.query(
      'SELECT id, "userId" FROM call_scripts WHERE id = $1 AND shop = $2',
      [scriptId, shopDomain]
    );
    if (!scriptRow.rows.length) {
      throw new Error('Created script row DB me nahi mili');
    }
    const userId = scriptRow.rows[0].userId;

    // b) Insert knowledge book row
    const kbResult = await client.query(
      `INSERT INTO knowledge_books (name, description, content, "userId", shop, "updatedAt")
       VALUES ($1, $2, $3, $4, $5, NOW())
       RETURNING id`,
      [name, description, knowledgeBase, userId, shopDomain]
    );
    knowledgeBookId = kbResult.rows[0].id;

    // c) Update script row with knowledgeBook {id: kbId} + remaining fields
    const updateResult = await client.query(
      `UPDATE call_scripts SET
        "knowledgeBook" = $1::jsonb,
        "firstTurnMessage" = $2,
        "customAnalysisPrompt" = $3,
        "useCustomAnalysis" = true,
        "frontendDisplayScript" = $4,
        "successCriteria" = $7::text[],
        "voiceId" = $8,
        "interruptions" = $9::boolean,
        "backgroundSound" = $10,
        "inactivityPeriod" = $11::integer,
        "selectedLLM" = $12::varchar,
        "disableUnder35Retries" = $13::boolean,
        "prePhraseConfig" = $14::jsonb,
        "prePhrase" = $15,
        "interruptionDuration" = NULL,
        "interruptionThreshold" = NULL,
        "updatedAt" = NOW()
      WHERE id = $5 AND shop = $6
      RETURNING id`,
      [
        JSON.stringify({ id: knowledgeBookId }),
        firstTurnMessage,
        customAnalysisPrompt,
        frontendDisplayScript,
        scriptId,
        shopDomain,
        Array.isArray(successCriteria) ? successCriteria : [],
        VOICE_SCRIPT_DEFAULTS.voiceId,
        VOICE_SCRIPT_DEFAULTS.interruptions,
        VOICE_SCRIPT_DEFAULTS.backgroundSound,
        VOICE_SCRIPT_DEFAULTS.inactivityPeriod,
        VOICE_SCRIPT_DEFAULTS.selectedLLM,
        VOICE_SCRIPT_DEFAULTS.disableUnder35Retries,
        JSON.stringify(VOICE_SCRIPT_DEFAULTS.prePhraseConfig),
        VOICE_SCRIPT_DEFAULTS.prePhrase,
      ]
    );
    if (!updateResult.rows.length) {
      throw new Error('Updated row not found for created script/shop');
    }
    return { knowledgeBookId, scriptRowId: updateResult.rows[0].id };
  } catch (err) {
    if (knowledgeBookId !== null) {
      try {
        await client.query('DELETE FROM knowledge_books WHERE id = $1', [knowledgeBookId]);
      } catch {
        /* ignore cleanup failure */
      }
    }
    throw err;
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore close failure */
    }
  }
}

async function addGeneratedScriptToVoiceCalling(payload, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const data = payload && typeof payload === 'object' ? payload : {};
  const apiKey = typeof data.apiKey === 'string' ? data.apiKey.trim() : '';
  if (!apiKey) throw validationError('API key zaroori hai');

  const record = buildCallScriptRecord(data);
  if (!record.successCriteria || !record.successCriteria.length) {
    record.successCriteria = await successCriteriaForTemplateAsync(
      record.templateId,
      record.templateName,
      opts.store
    );
  }
  const apiOptions = { env: opts.env };
  const dbConnectionString =
    opts.connectionString ||
    (opts.env && opts.env.HYPERDRIVE && opts.env.HYPERDRIVE.connectionString) ||
    '';

  // a) Verify key + get shop
  const balance = await thinkApiRequest('GET', '/balance', apiKey, undefined, apiOptions);
  const shopDomain = String(
    balance.shopDomain ||
      (balance.data && balance.data.shopDomain) ||
      (balance.shop && balance.shop.domain) ||
      ''
  ).trim();
  if (!shopDomain) {
    throw voiceError('Voice Calling API se connect nahi hua', 'API_ERROR');
  }

  // b) Create script via API
  const created = await thinkApiRequest(
    'POST',
    '/scripts',
    apiKey,
    {
      name: record.name,
      description: record.description,
      content: record.content,
      frontendDisplayScript: record.frontendDisplayScript,
    },
    apiOptions
  );
  const scriptId =
    (created.script && created.script.id) ??
    (created.data && created.data.script && created.data.script.id) ??
    (created.data && created.data.id) ??
    created.id ??
    created.scriptId;
  if (scriptId === undefined || scriptId === null || scriptId === '') {
    throw voiceError('Voice Calling API se connect nahi hua', 'API_ERROR');
  }

  // c) Set initialGreeting + voiceId via API (do NOT send content in PUT)
  await thinkApiRequest(
    'PUT',
    `/scripts/${encodeURIComponent(String(scriptId))}`,
    apiKey,
    {
      initialGreeting: record.initialGreeting || '',
      voiceId: VOICE_SCRIPT_DEFAULTS.voiceId,
    },
    apiOptions
  );

  // d) Fill knowledge book + remaining fields in DB; failure here still keeps the API-created script.
  let warning = null;
  let dbError = null;
  let knowledgeBookId = null;
  try {
    const updated = await updateRemainingFieldsInDb({
      scriptId,
      shopDomain,
      name: record.name,
      description: record.description,
      firstTurnMessage: record.firstTurnMessage,
      customAnalysisPrompt: record.customAnalysisPrompt,
      knowledgeBase: record.knowledgeBase,
      frontendDisplayScript: record.frontendDisplayScript,
      successCriteria: record.successCriteria,
      connectionString: dbConnectionString || undefined,
    });
    knowledgeBookId = updated.knowledgeBookId;
  } catch (err) {
    dbError = sanitizeError(err);
    warning =
      'Script Voice Calling API se ban gaya (ID ' +
      scriptId +
      '), lekin first turn / analysis / knowledge base DB me set nahi ho paye.';
  }

  return {
    id: scriptId,
    name: record.name,
    shopDomain,
    successCriteria: record.successCriteria,
    ...(knowledgeBookId !== null ? { knowledgeBookId } : {}),
    ...(warning ? { warning, dbError } : {}),
  };
}

async function getVoiceCallingBalance(apiKey, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!key) throw validationError('API key zaroori hai');
  return thinkApiRequest('GET', '/balance', key, undefined, { env: opts.env });
}

module.exports = {
  addGeneratedScriptToVoiceCalling,
  getVoiceCallingBalance,
  sanitizeError,
  resolveCallingDatabaseUrl,
  resolveCallingApiBase,
  normalizeMarkdownText,
  SUCCESS_CRITERIA_BY_TEMPLATE,
  VOICE_SCRIPT_DEFAULTS,
  successCriteriaForTemplate,
  buildCallScriptRecord,
};
