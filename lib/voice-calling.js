'use strict';

const fs = require('fs');
const { Client } = require('pg');
const templatesLib = require('./templates');

const DEFAULT_API_BASE = 'https://api.aicalling.shop/api/v1';
const FALLBACK_ENV_FILE =
  process.env.CALLING_FALLBACK_ENV_FILE ||
  '/home/Akash/Desktop/System/Voice Calling/livekit-calling-server/.env.local';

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

function resolveCallingApiBase() {
  const configured = String(process.env.VOICE_CALLING_API_BASE || '').trim();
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

function buildCallScriptRecord(payload) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const files = data.files && typeof data.files === 'object' ? data.files : {};

  const script = cleanPayloadText(
    files['script.md'] !== undefined ? files['script.md'] : data.script
  );
  if (!script.trim()) throw validationError('Generated script.md content zaroori hai');

  const intro = cleanPayloadText(files['intro.md'] !== undefined ? files['intro.md'] : data.intro);
  const knowledgeBase = cleanPayloadText(
    files['knowledge_base.md'] !== undefined ? files['knowledge_base.md'] : data.knowledgeBase
  );
  const analysis = cleanPayloadText(
    files['analysis.md'] !== undefined ? files['analysis.md'] : data.analysis
  );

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

  const knowledgeBook = JSON.stringify({ name, content: knowledgeBase });
  const customAnalysisPrompt = analysis.trim() ? analysis : null;
  const frontendDisplayScript = script;

  return {
    name,
    description,
    content: script,
    initialGreeting,
    firstTurnMessage,
    customAnalysisPrompt,
    knowledgeBook,
    frontendDisplayScript,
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

async function thinkApiRequest(method, apiPath, apiKey, body) {
  const url = `${resolveCallingApiBase()}${apiPath}`;
  const options = {
    method,
    headers: {
      'X-API-Key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  };
  if (body !== undefined) options.body = JSON.stringify(body);

  const { res, data } = await fetchJsonWithTimeout(url, options);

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
  firstTurnMessage,
  customAnalysisPrompt,
  knowledgeBook,
  frontendDisplayScript,
}) {
  const connectionString = resolveCallingDatabaseUrl();
  if (!connectionString) throw new Error('CALLING_DATABASE_URL configured nahi hai');
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 8000,
  });
  try {
    await client.connect();
    const result = await client.query(
      `UPDATE call_scripts SET
        "firstTurnMessage" = $1,
        "customAnalysisPrompt" = $2,
        "useCustomAnalysis" = true,
        "knowledgeBook" = $3::jsonb,
        "frontendDisplayScript" = $4,
        "updatedAt" = NOW()
      WHERE id = $5 AND shop = $6
      RETURNING id`,
      [
        firstTurnMessage,
        customAnalysisPrompt,
        knowledgeBook,
        frontendDisplayScript,
        scriptId,
        shopDomain,
      ]
    );
    if (!result.rows.length) {
      throw new Error('Updated row not found for created script/shop');
    }
    return result.rows[0].id;
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore close failure */
    }
  }
}

async function addGeneratedScriptToVoiceCalling(payload) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const apiKey = typeof data.apiKey === 'string' ? data.apiKey.trim() : '';
  if (!apiKey) throw validationError('API key zaroori hai');

  const record = buildCallScriptRecord(data);

  // a) Verify key + get shop
  const balance = await thinkApiRequest('GET', '/balance', apiKey);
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
  const created = await thinkApiRequest('POST', '/scripts', apiKey, {
    name: record.name,
    description: record.description,
    content: record.content,
    frontendDisplayScript: record.frontendDisplayScript,
  });
  const scriptId =
    (created.script && created.script.id) ??
    (created.data && created.data.script && created.data.script.id) ??
    (created.data && created.data.id) ??
    created.id ??
    created.scriptId;
  if (scriptId === undefined || scriptId === null || scriptId === '') {
    throw voiceError('Voice Calling API se connect nahi hua', 'API_ERROR');
  }

  // c) Set initialGreeting via API (do NOT send content in PUT)
  await thinkApiRequest('PUT', `/scripts/${encodeURIComponent(String(scriptId))}`, apiKey, {
    initialGreeting: record.initialGreeting || '',
  });

  // d) Fill remaining fields in DB; failure here still keeps the API-created script.
  let warning = null;
  let dbError = null;
  try {
    await updateRemainingFieldsInDb({
      scriptId,
      shopDomain,
      firstTurnMessage: record.firstTurnMessage,
      customAnalysisPrompt: record.customAnalysisPrompt,
      knowledgeBook: record.knowledgeBook,
      frontendDisplayScript: record.frontendDisplayScript,
    });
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
    ...(warning ? { warning, dbError } : {}),
  };
}

module.exports = {
  addGeneratedScriptToVoiceCalling,
  sanitizeError,
  resolveCallingDatabaseUrl,
  resolveCallingApiBase,
  buildCallScriptRecord,
};
