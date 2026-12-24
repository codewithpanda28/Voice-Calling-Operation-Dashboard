'use strict';

const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const { URL } = require('url');

const templatesLib = require('./lib/templates');
const savedLib = require('./lib/saved');
const voiceCallingLib = require('./lib/voice-calling');
const { buildZip } = require('./lib/zip');

function loadLocalEnv() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      let value = trimmed.slice(idx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) process.env[key] = value;
    }
  } catch {
    /* ignore unreadable .env */
  }
}

loadLocalEnv();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const TEMPLATE_PASSCODE = process.env.TEMPLATE_PASSCODE || '180117';
const SESSION_COOKIE = 'tpl_ops_session';
const SESSION_TTL_MS = 45 * 60 * 1000;
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const operatorSessions = new Map();
const loginAttempts = new Map();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...(extraHeaders || {}),
  });
  res.end(body);
}

function sendError(res, status, message, extra = {}, extraHeaders) {
  sendJson(res, status, { error: message, ...extra }, extraHeaders);
}

/* ---------------- Operator auth (passcode + session cookie) ---------------- */

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    let value = part.slice(idx + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      /* keep raw value */
    }
    if (key) out[key] = value;
  }
  return out;
}

function pruneSessions() {
  const now = Date.now();
  for (const [token, expiresAt] of operatorSessions.entries()) {
    if (expiresAt <= now) operatorSessions.delete(token);
  }
}

function createOperatorSession() {
  pruneSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  operatorSessions.set(token, expiresAt);
  return { token, expiresAt };
}

function getUnlockedSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const expiresAt = operatorSessions.get(token);
  if (!expiresAt) return null;
  if (expiresAt <= Date.now()) {
    operatorSessions.delete(token);
    return null;
  }
  return { token, expiresAt };
}

function requireOperator(req, res) {
  const session = getUnlockedSession(req);
  if (!session) {
    sendError(res, 401, 'Pehle passcode se unlock karo');
    return null;
  }
  return session;
}

function sessionCookieHeader(token) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

function expiredSessionCookieHeader() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function safePasscodeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a == null ? '' : a)).digest();
  const hb = crypto.createHash('sha256').update(String(b == null ? '' : b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function clientIp(req) {
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function loginLockRemaining(ip) {
  const entry = loginAttempts.get(ip);
  if (!entry) return 0;
  if (entry.lockedUntil && entry.lockedUntil > Date.now()) return entry.lockedUntil - Date.now();
  if (entry.lockedUntil && entry.lockedUntil <= Date.now()) loginAttempts.delete(ip);
  return 0;
}

function decodeUrlSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function sendTemplateMutationError(res, err) {
  if (!err) return sendError(res, 400, 'Request fail');
  if (err.code === 'EXISTS') return sendError(res, 409, err.message);
  if (err.code === 'NOT_FOUND') return sendError(res, 404, err.message);
  if (err.code === 'VALIDATION' || err.code === 'INVALID_SLUG') {
    return sendError(res, 400, err.message, err.details ? { details: err.details } : {});
  }
  return sendError(res, 400, err.message || 'Request fail');
}

function readJsonBody(req, limitBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function sanitizeValues(raw) {
  const values = {};
  if (!raw || typeof raw !== 'object') return values;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key !== 'string') continue;
    if (value === undefined || value === null) continue;
    if (typeof value === 'object') continue;
    const str = String(value);
    if (str.trim() === '') continue;
    values[key] = str.trim();
  }
  return values;
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try {
    rel = decodeURIComponent(rel);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME_TYPES[ext] || 'application/octet-stream';
  const data = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': data.length,
    'Cache-Control': 'no-cache',
  });
  res.end(data);
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;

  /* ---- Operator auth / passcode routes ---- */
  if (req.method === 'POST' && pathname === '/api/templates/unlock') {
    let body;
    try {
      body = await readJsonBody(req, 4096);
    } catch (err) {
      return sendError(res, err.statusCode || 400, err.message || 'Invalid request');
    }
    const ip = clientIp(req);
    const lockRemaining = loginLockRemaining(ip);
    if (lockRemaining > 0) {
      const seconds = Math.ceil(lockRemaining / 1000);
      return sendError(
        res,
        429,
        'Bahut zyada galat koshish. Thodi der baad try karo.',
        { locked: true, retryAfterSeconds: seconds },
        { 'Retry-After': String(seconds) }
      );
    }
    const passcode = typeof body.passcode === 'string' ? body.passcode : '';
    if (!safePasscodeEqual(passcode, TEMPLATE_PASSCODE)) {
      const entry = loginAttempts.get(ip) || { count: 0, lockedUntil: 0 };
      entry.count += 1;
      if (entry.count >= MAX_LOGIN_FAILURES && !entry.lockedUntil) {
        entry.lockedUntil = Date.now() + LOGIN_LOCK_MS;
      }
      loginAttempts.set(ip, entry);
      const locked = entry.lockedUntil > Date.now();
      const remaining = Math.max(0, MAX_LOGIN_FAILURES - entry.count);
      if (locked) {
        return sendError(
          res,
          403,
          'Galat passcode. 15 minute ke liye locked.',
          { locked: true, attemptsRemaining: 0 },
          { 'Retry-After': String(Math.ceil(LOGIN_LOCK_MS / 1000)) }
        );
      }
      return sendError(res, 403, 'Galat passcode', { locked: false, attemptsRemaining: remaining });
    }
    loginAttempts.delete(ip);
    const session = createOperatorSession();
    return sendJson(
      res,
      200,
      {
        ok: true,
        unlocked: true,
        expiresInSeconds: Math.floor(SESSION_TTL_MS / 1000),
      },
      { 'Set-Cookie': sessionCookieHeader(session.token) }
    );
  }

  const lockRouteMatch = pathname.match(/^\/api\/templates\/([^/]+)\/lock$/);
  if (req.method === 'POST' && (pathname === '/api/templates/logout' || lockRouteMatch)) {
    const token = parseCookies(req)[SESSION_COOKIE];
    if (token) operatorSessions.delete(token);
    return sendJson(
      res,
      200,
      { ok: true, unlocked: false },
      { 'Set-Cookie': expiredSessionCookieHeader() }
    );
  }

  if (req.method === 'GET' && pathname === '/api/templates/session') {
    const session = getUnlockedSession(req);
    return sendJson(res, 200, { unlocked: Boolean(session) });
  }

  const rawRouteMatch = pathname.match(/^\/api\/templates\/([^/]+)\/raw$/);
  if (req.method === 'GET' && rawRouteMatch) {
    if (!requireOperator(req, res)) return;
    const slug = decodeUrlSegment(rawRouteMatch[1]);
    if (slug === null) return sendError(res, 400, 'Invalid template name');
    try {
      const data = await templatesLib.getTemplateForEdit(slug);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendTemplateMutationError(res, err);
    }
  }

  if (req.method === 'POST' && pathname === '/api/templates') {
    if (!requireOperator(req, res)) return;
    let body;
    try {
      body = await readJsonBody(req, 8 * 1024 * 1024);
    } catch (err) {
      return sendError(res, err.statusCode || 400, err.message || 'Invalid request');
    }
    try {
      const result = await templatesLib.createTemplate({
        name: body.name,
        description: body.description,
        files: body.files,
      });
      return sendJson(res, 201, { ok: true, id: result.slug, slug: result.slug });
    } catch (err) {
      return sendTemplateMutationError(res, err);
    }
  }

  const templateItemMatch = pathname.match(/^\/api\/templates\/([^/]+)$/);
  if (req.method === 'PUT' && templateItemMatch) {
    if (!requireOperator(req, res)) return;
    const slug = decodeUrlSegment(templateItemMatch[1]);
    if (slug === null) return sendError(res, 400, 'Invalid template name');
    let body;
    try {
      body = await readJsonBody(req, 8 * 1024 * 1024);
    } catch (err) {
      return sendError(res, err.statusCode || 400, err.message || 'Invalid request');
    }
    try {
      const result = await templatesLib.updateTemplate(slug, {
        description: body.description,
        files: body.files,
        hasDescription: Object.prototype.hasOwnProperty.call(body, 'description'),
      });
      return sendJson(res, 200, { ok: true, id: result.slug, slug: result.slug });
    } catch (err) {
      return sendTemplateMutationError(res, err);
    }
  }

  if (req.method === 'DELETE' && templateItemMatch) {
    if (!requireOperator(req, res)) return;
    const slug = decodeUrlSegment(templateItemMatch[1]);
    if (slug === null) return sendError(res, 400, 'Invalid template name');
    try {
      const result = await templatesLib.deleteTemplate(slug);
      return sendJson(res, 200, { ok: true, deleted: result.slug });
    } catch (err) {
      return sendTemplateMutationError(res, err);
    }
  }

  /* ---- Voice Calling integration: API key -> ThinkAIQ V1 API -> DB remaining fields ---- */
  if (pathname === '/api/voice-calling/balance' && (req.method === 'POST' || req.method === 'GET')) {
    let apiKey = String(url.searchParams.get('apiKey') || req.headers['x-api-key'] || '').trim();
    if (req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 4096);
        if (typeof body.apiKey === 'string' && body.apiKey.trim()) apiKey = body.apiKey.trim();
      } catch (err) {
        return sendError(res, err.statusCode || 400, err.message || 'Invalid request');
      }
    }
    try {
      const balance = await voiceCallingLib.getVoiceCallingBalance(apiKey);
      return sendJson(res, 200, {
        ...(balance && typeof balance === 'object' ? balance : { balance }),
        ok: true,
      });
    } catch (err) {
      if (err && err.code === 'VALIDATION') {
        return sendError(res, 400, err.message || 'API key zaroori hai');
      }
      if (err && err.code === 'INVALID_API_KEY') {
        return sendError(res, 401, 'API key galat hai');
      }
      console.error('[voice-calling balance error]', voiceCallingLib.sanitizeError(err));
      return sendError(res, 502, 'Voice Calling API se connect nahi hua');
    }
  }

  if (req.method === 'POST' && pathname === '/api/voice-calling/add') {
    let body;
    try {
      body = await readJsonBody(req, 2 * 1024 * 1024);
    } catch (err) {
      return sendError(res, err.statusCode || 400, err.message || 'Invalid request');
    }
    try {
      const added = await voiceCallingLib.addGeneratedScriptToVoiceCalling(body);
      if (added.dbError) {
        console.error('[voice-calling db warning]', added.dbError);
      }
      return sendJson(res, 200, {
        ok: true,
        id: added.id,
        name: added.name,
        shopDomain: added.shopDomain,
        successCriteria: added.successCriteria || [],
        ...(added.knowledgeBookId !== undefined ? { knowledgeBookId: added.knowledgeBookId } : {}),
        ...(added.warning ? { warning: added.warning } : {}),
        appUrl: String(process.env.CALLING_APP_URL || '').trim(),
      });
    } catch (err) {
      if (err && err.code === 'VALIDATION') {
        return sendError(res, 400, err.message || 'Invalid script data');
      }
      if (err && err.code === 'INVALID_API_KEY') {
        return sendError(res, 401, 'API key galat hai');
      }
      console.error('[voice-calling add error]', voiceCallingLib.sanitizeError(err));
      return sendError(res, 502, 'Voice Calling API se connect nahi hua');
    }
  }

  /* ---- Saved scripts (auto-saved generations, persisted on disk) ---- */
  if (req.method === 'GET' && pathname === '/api/saved-scripts') {
    const q = url.searchParams.get('q') || '';
    try {
      return sendJson(res, 200, { scripts: await savedLib.listSavedScripts(q) });
    } catch (err) {
      return sendError(res, err.code === 'INVALID_ID' ? 400 : 500, err.message || 'Saved scripts load nahi hui');
    }
  }

  const savedZipMatch = pathname.match(/^\/api\/saved-scripts\/([^/]+)\/zip$/);
  if (req.method === 'GET' && savedZipMatch) {
    const id = decodeUrlSegment(savedZipMatch[1]);
    if (id === null) return sendError(res, 400, 'Invalid saved script id');
    try {
      const record = await savedLib.getSavedScript(id);
      const templateFilter = url.searchParams.get('template') || '';
      const built = savedLib.buildSavedZipEntries(record, templateFilter);
      if (!built) return sendError(res, 404, 'Template record me nahi mila');
      const zip = buildZip(built.entries);
      const folder = (record.result && record.result.folderName) || 'school';
      let filename;
      if (record.mode === 'single') {
        filename = `${folder}-${(record.result && record.result.templateName) || 'script'}.zip`;
      } else if (templateFilter) {
        filename = `${folder}-${built.templateName || templateFilter}.zip`;
      } else {
        filename = `${folder}-all-scripts.zip`;
      }
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
        'Content-Length': zip.length,
        'Cache-Control': 'no-store',
      });
      return res.end(zip);
    } catch (err) {
      if (err.code === 'INVALID_ID') return sendError(res, 400, err.message);
      if (err.code === 'NOT_FOUND') return sendError(res, 404, err.message);
      return sendError(res, 400, err.message || 'ZIP download nahi hua');
    }
  }

  const savedItemMatch = pathname.match(/^\/api\/saved-scripts\/([^/]+)$/);
  if (req.method === 'GET' && savedItemMatch) {
    const id = decodeUrlSegment(savedItemMatch[1]);
    if (id === null) return sendError(res, 400, 'Invalid saved script id');
    try {
      const record = await savedLib.getSavedScript(id);
      return sendJson(res, 200, { script: record });
    } catch (err) {
      if (err.code === 'INVALID_ID') return sendError(res, 400, err.message);
      if (err.code === 'NOT_FOUND') return sendError(res, 404, err.message);
      return sendError(res, 400, err.message || 'Saved script load nahi hui');
    }
  }

  if (req.method === 'DELETE' && savedItemMatch) {
    const id = decodeUrlSegment(savedItemMatch[1]);
    if (id === null) return sendError(res, 400, 'Invalid saved script id');
    try {
      const result = await savedLib.deleteSavedScript(id);
      return sendJson(res, 200, { ok: true, deleted: result.id });
    } catch (err) {
      if (err.code === 'INVALID_ID') return sendError(res, 400, err.message);
      if (err.code === 'NOT_FOUND') return sendError(res, 404, err.message);
      return sendError(res, 400, err.message || 'Saved script delete nahi hui');
    }
  }

  /* ---- Public template / generation APIs ---- */
  if (req.method === 'GET' && (pathname === '/api/templates' || pathname === '/api/bootstrap')) {
    const allTemplates = await templatesLib.loadAllTemplates();
    const templates = await templatesLib.listTemplatesSummary(allTemplates);
    const allMeta = templatesLib.getAllScriptsMeta(allTemplates);
    return sendJson(res, 200, {
      templates,
      all: {
        fieldCount: allMeta.fields.length,
        fields: allMeta.fields,
        variables: allMeta.variables,
        requestFields: allMeta.requestFields,
        confirmItems: allMeta.confirmItems,
        templateCount: templates.length,
      },
    });
  }

  if (req.method === 'GET' && pathname === '/api/all') {
    const allTemplates = await templatesLib.loadAllTemplates();
    const meta = templatesLib.getAllScriptsMeta(allTemplates);
    return sendJson(res, 200, {
      fields: meta.fields,
      variables: meta.variables,
      requestFields: meta.requestFields,
      confirmItems: meta.confirmItems,
      templates: allTemplates.map((tpl) => ({
        id: tpl.id,
        name: tpl.name,
        displayName: tpl.displayName,
        description: tpl.description,
        files: tpl.contentFiles.map((f) => f.name.replace(/\.template\.md$/, '.md')),
        usedTokens: tpl.usedTokens,
      })),
    });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/templates/')) {
    const id = decodeURIComponent(pathname.slice('/api/templates/'.length));
    if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) {
      return sendError(res, 400, 'Invalid template id');
    }
    try {
      const tpl = await templatesLib.loadTemplate(id);
      return sendJson(res, 200, {
        template: {
          id: tpl.id,
          name: tpl.name,
          displayName: tpl.displayName,
          description: tpl.description,
          files: tpl.files,
          contentFiles: tpl.contentFiles.map((f) => ({
            template: f.name,
            output: f.name.replace(/\.template\.md$/, '.md'),
          })),
          usedTokens: tpl.usedTokens,
          variables: tpl.variables,
          confirmItems: tpl.confirmItems,
          fields: tpl.fields.map((f) => ({
            token: f.token,
            label: f.label,
            hint: f.hint,
            required: f.required,
            source: f.source,
          })),
        },
      });
    } catch (err) {
      return sendError(res, 404, err.message || 'Template not found');
    }
  }

  if (req.method === 'POST' && (pathname === '/api/generate' || pathname === '/api/generate-all' || pathname === '/api/zip')) {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      return sendError(res, err.statusCode || 400, err.message || 'Invalid request');
    }
    const values = sanitizeValues(body.values);
    const isAll = pathname === '/api/generate-all' || (pathname === '/api/zip' && !body.templateId);

    try {
      if (isAll) {
        const result = await templatesLib.generateAll(values);
        if (pathname === '/api/zip') {
          const entries = templatesLib.collectZipEntries(result, 'all');
          const zip = buildZip(entries);
          const filename = `${result.folderName}-all-scripts.zip`;
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Content-Length': zip.length,
            'Cache-Control': 'no-store',
          });
          return res.end(zip);
        }
        let saved = null;
        let saveError = null;
        try {
          saved = await savedLib.saveGeneratedScript({
            name: body.saveName !== undefined ? body.saveName : body.scriptName,
            values,
            result,
            mode: 'all',
          });
        } catch (saveErr) {
          saveError = saveErr.message || 'Save nahi hua';
          console.error('[saved-script error]', saveError);
        }
        return sendJson(res, 200, {
          ...result,
          ...(saved ? { saved } : {}),
          ...(saveError ? { saveError } : {}),
        });
      }

      const templateId = body.templateId;
      if (!templateId || typeof templateId !== 'string') {
        return sendError(res, 400, 'templateId zaroori hai');
      }
      const result = await templatesLib.generateSingle(templateId, values);
      if (pathname === '/api/zip') {
        const entries = body.nested
          ? result.files.map((file) => ({
              name: `${result.folderName}/${result.templateName}/${file.name}`,
              content: file.content,
            }))
          : templatesLib.collectZipEntries(result, 'single');
        const zip = buildZip(entries);
        const filename = `${result.folderName}-${result.templateName}.zip`;
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': zip.length,
          'Cache-Control': 'no-store',
        });
        return res.end(zip);
      }
      let saved = null;
      let saveError = null;
      try {
        saved = await savedLib.saveGeneratedScript({
          name: body.saveName !== undefined ? body.saveName : body.scriptName,
          values,
          result,
          mode: 'single',
        });
      } catch (saveErr) {
        saveError = saveErr.message || 'Save nahi hua';
        console.error('[saved-script error]', saveError);
      }
      return sendJson(res, 200, {
        ...result,
        ...(saved ? { saved } : {}),
        ...(saveError ? { saveError } : {}),
      });
    } catch (err) {
      if (err.code === 'MISSING_FIELDS') {
        return sendError(res, 400, 'Kuch required fields khaali hain', {
          missing: err.missing,
          templateId: err.templateId || null,
        });
      }
      return sendError(res, 400, err.message || 'Generate nahi ho paya');
    }
  }

  return sendError(res, 404, 'API route not found');
}

async function handleRequest(req, res) {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, url.pathname);
    } else {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method not allowed');
    }
  } catch (err) {
    console.error('[server error]', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Server error' }));
    } else {
      res.end();
    }
  }
}

function createRequestHandler() {
  return handleRequest;
}

module.exports = {
  createRequestHandler,
  handleRequest,
};

if (require.main === module) {
  const server = http.createServer(handleRequest);
  const MAX_PORT_RETRIES = 10;
  let currentPort = PORT;
  let portRetries = 0;
  let firstBusyPort = null;

  const startServer = (port) => {
    currentPort = port;
    let settled = false;
    const onError = (err) => {
      if (settled) return;
      settled = true;
      server.removeListener('listening', onListening);
      if (err && err.code === 'EADDRINUSE' && portRetries < MAX_PORT_RETRIES && port < 65535) {
        if (firstBusyPort === null) firstBusyPort = port;
        portRetries += 1;
        const nextPort = port + 1;
        setImmediate(() => startServer(nextPort));
        return;
      }
      if (err && err.code === 'EADDRINUSE') {
        console.error(`Port ${PORT} se ${port} tak sab busy hain — server start nahi ho paya`);
      } else {
        console.error(`[server start error] ${err && err.message ? err.message : err}`);
      }
      process.exit(1);
    };
    const onListening = () => {
      if (settled) return;
      settled = true;
      server.removeListener('error', onError);
      if (firstBusyPort !== null) {
        console.warn(`Port ${firstBusyPort} busy tha — http://localhost:${currentPort} par chal raha hai`);
      }
      console.log(`School Templates page chal raha hai: http://localhost:${currentPort}`);
      server.on('error', (err) => console.error('[server error]', err));
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, HOST);
  };

  startServer(PORT);
}
