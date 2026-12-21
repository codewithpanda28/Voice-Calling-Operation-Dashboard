'use strict';

const fs = require('fs');
const { Client } = require('pg');
const templatesLib = require('./templates');

const FALLBACK_ENV_FILE =
  process.env.CALLING_FALLBACK_ENV_FILE ||
  '/home/Akash/Desktop/System/Voice Calling/livekit-calling-server/.env.local';

function validationError(message) {
  const err = new Error(message);
  err.code = 'VALIDATION';
  return err;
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

function sanitizeError(err) {
  const raw = err && err.message ? err.message : String(err || 'Unknown error');
  return raw
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[redacted-db-url]')
    .replace(/password\s*=\s*[^\s'"]+/gi, 'password=[redacted]');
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

async function resolveUserAndShop(client) {
  let userId = null;
  const envUserId = String(process.env.CALLING_USER_ID || '').trim();
  if (envUserId) {
    if (!/^\d+$/.test(envUserId) || Number(envUserId) <= 0) {
      throw new Error('CALLING_USER_ID valid integer hona chahiye');
    }
    userId = Number(envUserId);
  }

  const envShop = String(process.env.CALLING_SHOP || '').trim();
  let shop = envShop || null;

  if (userId === null || !shop) {
    const latest = await client.query(
      'SELECT "userId", shop FROM call_scripts ORDER BY id DESC LIMIT 1'
    );
    if (latest.rows.length) {
      if (userId === null) userId = latest.rows[0].userId;
      if (!shop) shop = latest.rows[0].shop || null;
    }
  }

  if (userId === null) {
    throw new Error('Default userId nahi mila — CALLING_USER_ID set karo');
  }
  return { userId, shop };
}

async function addGeneratedScriptToVoiceCalling(payload) {
  const record = buildCallScriptRecord(payload);
  const connectionString = resolveCallingDatabaseUrl();
  if (!connectionString) {
    const err = new Error('CALLING_DATABASE_URL configured nahi hai');
    err.code = 'DB_CONFIG';
    throw err;
  }

  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 8000,
  });

  try {
    await client.connect();
    const { userId, shop } = await resolveUserAndShop(client);
    const result = await client.query(
      `INSERT INTO call_scripts (
        "name", "description", "content", "userId", "shop",
        "initialGreeting", "firstTurnMessage", "customAnalysisPrompt",
        "useCustomAnalysis", "knowledgeBook", "frontendDisplayScript", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8,
        $9, $10::jsonb, $11, NOW()
      ) RETURNING id`,
      [
        record.name,
        record.description,
        record.content,
        userId,
        shop,
        record.initialGreeting,
        record.firstTurnMessage,
        record.customAnalysisPrompt,
        true,
        record.knowledgeBook,
        record.frontendDisplayScript,
      ]
    );
    return { id: result.rows[0].id, name: record.name };
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore close failure */
    }
  }
}

module.exports = {
  addGeneratedScriptToVoiceCalling,
  sanitizeError,
  resolveCallingDatabaseUrl,
  buildCallScriptRecord,
};
