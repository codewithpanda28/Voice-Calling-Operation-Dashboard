'use strict';

const crypto = require('crypto');
const templatesLib = require('../lib/templates');
const savedLib = require('../lib/saved');
const voiceCallingLib = require('../lib/voice-calling');
const storeLib = require('../lib/store');
const { buildZip } = require('../lib/zip');
const builtinData = require('./builtin-templates');

templatesLib.setBuiltinProvider({
  listSlugs: () =>
    Object.keys(builtinData.templates || {}).sort((a, b) => a.localeCompare(b)),
  getTemplate: (slug) => {
    const entry = builtinData.templates && builtinData.templates[slug];
    if (!entry) return null;
    return { files: entry.files || {} };
  },
});

const SESSION_COOKIE = 'tpl_ops_session';
const SESSION_TTL_MS = 45 * 60 * 1000;
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const loginAttempts = new Map();

function jsonResponse(status, payload, extraHeaders) {
  const body = JSON.stringify(payload);
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(body, 'utf8')),
      'Cache-Control': 'no-store',
      ...(extraHeaders || {}),
    },
  });
}

function sendJson(status, payload, extraHeaders) {
  return jsonResponse(status, payload, extraHeaders);
}

function sendError(status, message, extra = {}, extraHeaders = {}) {
  return jsonResponse(status, { error: message, ...extra }, extraHeaders);
}

function parseCookies(request) {
  const out = {};
  const raw = request.headers.get('cookie');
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

function signSessionPayload(env, payload) {
  const key = String((env && env.TEMPLATE_PASSCODE) || '');
  return crypto.createHmac('sha256', key).update(payload).digest('hex');
}

function createOperatorSession(env) {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const payload = String(expiresAt);
  const sig = signSessionPayload(env, `tpl-ops:${payload}`);
  return { token: `${payload}.${sig}`, expiresAt };
}

function getUnlockedSession(request, env) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token) return null;
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return null;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expiresAt = Number(payload);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return null;
  const expected = signSessionPayload(env, `tpl-ops:${payload}`);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  try {
    if (!crypto.timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return { token, expiresAt };
}

function requireOperator(request, env) {
  const session = getUnlockedSession(request, env);
  if (!session) return null;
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

function clientIp(request) {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return cf;
  const xff = request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return 'unknown';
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

function sendTemplateMutationError(err) {
  if (!err) return sendError(400, 'Request fail');
  if (err.code === 'EXISTS') return sendError(409, err.message);
  if (err.code === 'NOT_FOUND') return sendError(404, err.message);
  if (err.code === 'VALIDATION' || err.code === 'INVALID_SLUG') {
    return sendError(400, err.message, err.details ? { details: err.details } : {});
  }
  return sendError(400, err.message || 'Request fail');
}

async function readJsonBody(request, limitBytes = 2 * 1024 * 1024) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared && declared > limitBytes) {
    throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
  }
  let text = '';
  try {
    text = await request.text();
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { statusCode: 400 });
  }
  if (!text) return {};
  if (Buffer.byteLength(text, 'utf8') > limitBytes) {
    throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON body'), { statusCode: 400 });
  }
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

function zipResponse(entries, filename) {
  const zip = buildZip(entries);
  return new Response(new Uint8Array(zip), {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${filename.replace(/"/g, '')}"`,
      'Content-Length': String(zip.length),
      'Cache-Control': 'no-store',
    },
  });
}

async function handleApi(request, env, url) {
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const passcode = env.TEMPLATE_PASSCODE || '180117';

  let storeInstance = null;
  const getStore = () => {
    if (!storeInstance) {
      const connectionString =
        (env.HYPERDRIVE && env.HYPERDRIVE.connectionString) ||
        (env.CALLING_DATABASE_URL && String(env.CALLING_DATABASE_URL)) ||
        '';
      storeInstance = storeLib.createStore(connectionString);
    }
    return storeInstance;
  };

  try {
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(200, { ok: true });
    }

    /* ---- Operator auth / passcode routes ---- */
    if (method === 'POST' && pathname === '/api/templates/unlock') {
      let body;
      try {
        body = await readJsonBody(request, 4096);
      } catch (err) {
        return sendError(err.statusCode || 400, err.message || 'Invalid request');
      }
      const ip = clientIp(request);
      const lockRemaining = loginLockRemaining(ip);
      if (lockRemaining > 0) {
        const seconds = Math.ceil(lockRemaining / 1000);
        return sendError(
          429,
          'Bahut zyada galat koshish. Thodi der baad try karo.',
          { locked: true, retryAfterSeconds: seconds },
          { 'Retry-After': String(seconds) }
        );
      }
      const provided = typeof body.passcode === 'string' ? body.passcode : '';
      if (!safePasscodeEqual(provided, passcode)) {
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
            403,
            'Galat passcode. 15 minute ke liye locked.',
            { locked: true, attemptsRemaining: 0 },
            { 'Retry-After': String(Math.ceil(LOGIN_LOCK_MS / 1000)) }
          );
        }
        return sendError(403, 'Galat passcode', { locked: false, attemptsRemaining: remaining });
      }
      loginAttempts.delete(ip);
      const session = createOperatorSession(env);
      return sendJson(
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
    if (method === 'POST' && (pathname === '/api/templates/logout' || lockRouteMatch)) {
      const token = parseCookies(request)[SESSION_COOKIE];
      if (token) 
      return sendJson(
        200,
        { ok: true, unlocked: false },
        { 'Set-Cookie': expiredSessionCookieHeader() }
      );
    }

    if (method === 'GET' && pathname === '/api/templates/session') {
      return sendJson(200, { unlocked: Boolean(getUnlockedSession(request, env)) });
    }

    const rawRouteMatch = pathname.match(/^\/api\/templates\/([^/]+)\/raw$/);
    if (method === 'GET' && rawRouteMatch) {
      if (!requireOperator(request, env)) return sendError(401, 'Pehle passcode se unlock karo');
      const slug = decodeUrlSegment(rawRouteMatch[1]);
      if (slug === null) return sendError(400, 'Invalid template name');
      try {
        const data = await templatesLib.getTemplateForEdit(slug, getStore());
        return sendJson(200, data);
      } catch (err) {
        return sendTemplateMutationError(err);
      }
    }

    if (method === 'POST' && pathname === '/api/templates') {
      if (!requireOperator(request, env)) return sendError(401, 'Pehle passcode se unlock karo');
      let body;
      try {
        body = await readJsonBody(request, 8 * 1024 * 1024);
      } catch (err) {
        return sendError(err.statusCode || 400, err.message || 'Invalid request');
      }
      try {
        const result = await templatesLib.createTemplate(
          { name: body.name, description: body.description, files: body.files },
          getStore()
        );
        return sendJson(201, { ok: true, id: result.slug, slug: result.slug });
      } catch (err) {
        return sendTemplateMutationError(err);
      }
    }

    const templateItemMatch = pathname.match(/^\/api\/templates\/([^/]+)$/);
    if (method === 'PUT' && templateItemMatch) {
      if (!requireOperator(request, env)) return sendError(401, 'Pehle passcode se unlock karo');
      const slug = decodeUrlSegment(templateItemMatch[1]);
      if (slug === null) return sendError(400, 'Invalid template name');
      let body;
      try {
        body = await readJsonBody(request, 8 * 1024 * 1024);
      } catch (err) {
        return sendError(err.statusCode || 400, err.message || 'Invalid request');
      }
      try {
        const result = await templatesLib.updateTemplate(
          slug,
          {
            description: body.description,
            files: body.files,
            hasDescription: Object.prototype.hasOwnProperty.call(body, 'description'),
          },
          getStore()
        );
        return sendJson(200, { ok: true, id: result.slug, slug: result.slug });
      } catch (err) {
        return sendTemplateMutationError(err);
      }
    }

    if (method === 'DELETE' && templateItemMatch) {
      if (!requireOperator(request, env)) return sendError(401, 'Pehle passcode se unlock karo');
      const slug = decodeUrlSegment(templateItemMatch[1]);
      if (slug === null) return sendError(400, 'Invalid template name');
      try {
        const result = await templatesLib.deleteTemplate(slug, getStore());
        return sendJson(200, { ok: true, deleted: result.slug });
      } catch (err) {
        return sendTemplateMutationError(err);
      }
    }

    /* ---- Voice Calling integration ---- */
    if (method === 'POST' && pathname === '/api/voice-calling/balance') {
      let body = {};
      try {
        body = await readJsonBody(request, 4096);
      } catch (err) {
        return sendError(err.statusCode || 400, err.message || 'Invalid request');
      }
      const apiKey =
        (typeof body.apiKey === 'string' && body.apiKey.trim()) ||
        String(request.headers.get('x-api-key') || '').trim() ||
        String(url.searchParams.get('apiKey') || '').trim();
      try {
        const balance = await voiceCallingLib.getVoiceCallingBalance(apiKey, { env });
        const payload =
          balance && typeof balance === 'object' ? { ...balance, ok: true } : { ok: true, balance };
        return sendJson(200, payload);
      } catch (err) {
        if (err && err.code === 'VALIDATION') {
          return sendError(400, err.message || 'API key zaroori hai');
        }
        if (err && err.code === 'INVALID_API_KEY') return sendError(401, 'API key galat hai');
        console.error('[voice-calling balance error]', voiceCallingLib.sanitizeError(err));
        return sendError(502, 'Voice Calling API se connect nahi hua');
      }
    }

    if (method === 'GET' && pathname === '/api/voice-calling/balance') {
      const apiKey =
        String(request.headers.get('x-api-key') || '').trim() ||
        String(url.searchParams.get('apiKey') || '').trim();
      try {
        const balance = await voiceCallingLib.getVoiceCallingBalance(apiKey, { env });
        const payload =
          balance && typeof balance === 'object' ? { ...balance, ok: true } : { ok: true, balance };
        return sendJson(200, payload);
      } catch (err) {
        if (err && err.code === 'VALIDATION') {
          return sendError(400, err.message || 'API key zaroori hai');
        }
        if (err && err.code === 'INVALID_API_KEY') return sendError(401, 'API key galat hai');
        console.error('[voice-calling balance error]', voiceCallingLib.sanitizeError(err));
        return sendError(502, 'Voice Calling API se connect nahi hua');
      }
    }

    if (method === 'POST' && pathname === '/api/voice-calling/add') {
      let body;
      try {
        body = await readJsonBody(request, 2 * 1024 * 1024);
      } catch (err) {
        return sendError(err.statusCode || 400, err.message || 'Invalid request');
      }
      try {
        const connectionString =
          (env.HYPERDRIVE && env.HYPERDRIVE.connectionString) || '';
        const added = await voiceCallingLib.addGeneratedScriptToVoiceCalling(body, {
          env,
          store: getStore(),
          connectionString,
        });
        if (added.dbError) {
          console.error('[voice-calling db warning]', added.dbError);
        }
        return sendJson(200, {
          ok: true,
          id: added.id,
          name: added.name,
          shopDomain: added.shopDomain,
          successCriteria: added.successCriteria || [],
          ...(added.knowledgeBookId !== undefined
            ? { knowledgeBookId: added.knowledgeBookId }
            : {}),
          ...(added.warning ? { warning: added.warning } : {}),
          appUrl: String(env.CALLING_APP_URL || '').trim(),
        });
      } catch (err) {
        if (err && err.code === 'VALIDATION') {
          return sendError(400, err.message || 'Invalid script data');
        }
        if (err && err.code === 'INVALID_API_KEY') {
          return sendError(401, 'API key galat hai');
        }
        console.error('[voice-calling add error]', voiceCallingLib.sanitizeError(err));
        return sendError(502, 'Voice Calling API se connect nahi hua');
      }
    }

    /* ---- Saved scripts ---- */
    if (method === 'GET' && pathname === '/api/saved-scripts') {
      const q = url.searchParams.get('q') || '';
      try {
        return sendJson(200, { scripts: await savedLib.listSavedScripts(q, getStore()) });
      } catch (err) {
        return sendError(
          err.code === 'INVALID_ID' ? 400 : 500,
          err.message || 'Saved scripts load nahi hui'
        );
      }
    }

    const savedZipMatch = pathname.match(/^\/api\/saved-scripts\/([^/]+)\/zip$/);
    if (method === 'GET' && savedZipMatch) {
      const id = decodeUrlSegment(savedZipMatch[1]);
      if (id === null) return sendError(400, 'Invalid saved script id');
      try {
        const record = await savedLib.getSavedScript(id, getStore());
        const templateFilter = url.searchParams.get('template') || '';
        const built = savedLib.buildSavedZipEntries(record, templateFilter);
        if (!built) return sendError(404, 'Template record me nahi mila');
        const folder = (record.result && record.result.folderName) || 'school';
        let filename;
        if (record.mode === 'single') {
          filename = `${folder}-${(record.result && record.result.templateName) || 'script'}.zip`;
        } else if (templateFilter) {
          filename = `${folder}-${built.templateName || templateFilter}.zip`;
        } else {
          filename = `${folder}-all-scripts.zip`;
        }
        return zipResponse(built.entries, filename);
      } catch (err) {
        if (err.code === 'INVALID_ID') return sendError(400, err.message);
        if (err.code === 'NOT_FOUND') return sendError(404, err.message);
        return sendError(400, err.message || 'ZIP download nahi hua');
      }
    }

    const savedItemMatch = pathname.match(/^\/api\/saved-scripts\/([^/]+)$/);
    if (method === 'GET' && savedItemMatch) {
      const id = decodeUrlSegment(savedItemMatch[1]);
      if (id === null) return sendError(400, 'Invalid saved script id');
      try {
        const record = await savedLib.getSavedScript(id, getStore());
        return sendJson(200, { script: record });
      } catch (err) {
        if (err.code === 'INVALID_ID') return sendError(400, err.message);
        if (err.code === 'NOT_FOUND') return sendError(404, err.message);
        return sendError(400, err.message || 'Saved script load nahi hui');
      }
    }

    if (method === 'DELETE' && savedItemMatch) {
      const id = decodeUrlSegment(savedItemMatch[1]);
      if (id === null) return sendError(400, 'Invalid saved script id');
      try {
        const result = await savedLib.deleteSavedScript(id, getStore());
        return sendJson(200, { ok: true, deleted: result.id });
      } catch (err) {
        if (err.code === 'INVALID_ID') return sendError(400, err.message);
        if (err.code === 'NOT_FOUND') return sendError(404, err.message);
        return sendError(400, err.message || 'Saved script delete nahi hui');
      }
    }

    /* ---- Public template / generation APIs ---- */
    if (method === 'GET' && (pathname === '/api/templates' || pathname === '/api/bootstrap')) {
      const allTemplates = await templatesLib.loadAllTemplates(getStore());
      const templates = await templatesLib.listTemplatesSummary(allTemplates);
      const allMeta = templatesLib.getAllScriptsMeta(allTemplates);
      return sendJson(200, {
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

    if (method === 'GET' && pathname === '/api/all') {
      const allTemplates = await templatesLib.loadAllTemplates(getStore());
      const meta = templatesLib.getAllScriptsMeta(allTemplates);
      return sendJson(200, {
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

    if (method === 'GET' && pathname.startsWith('/api/templates/')) {
      let id;
      try {
        id = decodeURIComponent(pathname.slice('/api/templates/'.length));
      } catch {
        return sendError(400, 'Invalid template id');
      }
      if (!id || id.includes('/') || id.includes('\\') || id.includes('..')) {
        return sendError(400, 'Invalid template id');
      }
      try {
        const tpl = await templatesLib.loadTemplate(id, getStore());
        return sendJson(200, {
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
        return sendError(404, err.message || 'Template not found');
      }
    }

    if (
      method === 'POST' &&
      (pathname === '/api/generate' ||
        pathname === '/api/generate-all' ||
        pathname === '/api/zip')
    ) {
      let body;
      try {
        body = await readJsonBody(request);
      } catch (err) {
        return sendError(err.statusCode || 400, err.message || 'Invalid request');
      }
      const values = sanitizeValues(body.values);
      const isAll = pathname === '/api/generate-all' || (pathname === '/api/zip' && !body.templateId);

      try {
        if (isAll) {
          const result = await templatesLib.generateAll(values, getStore());
          if (pathname === '/api/zip') {
            const entries = templatesLib.collectZipEntries(result, 'all');
            return zipResponse(entries, `${result.folderName}-all-scripts.zip`);
          }
          let saved = null;
          let saveError = null;
          try {
            saved = await savedLib.saveGeneratedScript(
              {
                name: body.saveName !== undefined ? body.saveName : body.scriptName,
                values,
                result,
                mode: 'all',
              },
              getStore()
            );
          } catch (saveErr) {
            saveError = saveErr.message || 'Save nahi hua';
            console.error('[saved-script error]', saveError);
          }
          return sendJson(200, {
            ...result,
            ...(saved ? { saved } : {}),
            ...(saveError ? { saveError } : {}),
          });
        }

        const templateId = body.templateId;
        if (!templateId || typeof templateId !== 'string') {
          return sendError(400, 'templateId zaroori hai');
        }
        const result = await templatesLib.generateSingle(templateId, values, getStore());
        if (pathname === '/api/zip') {
          const entries = body.nested
            ? result.files.map((file) => ({
                name: `${result.folderName}/${result.templateName}/${file.name}`,
                content: file.content,
              }))
            : templatesLib.collectZipEntries(result, 'single');
          return zipResponse(entries, `${result.folderName}-${result.templateName}.zip`);
        }
        let saved = null;
        let saveError = null;
        try {
          saved = await savedLib.saveGeneratedScript(
            {
              name: body.saveName !== undefined ? body.saveName : body.scriptName,
              values,
              result,
              mode: 'single',
            },
            getStore()
          );
        } catch (saveErr) {
          saveError = saveErr.message || 'Save nahi hua';
          console.error('[saved-script error]', saveError);
        }
        return sendJson(200, {
          ...result,
          ...(saved ? { saved } : {}),
          ...(saveError ? { saveError } : {}),
        });
      } catch (err) {
        if (err.code === 'MISSING_FIELDS') {
          return sendError(400, 'Kuch required fields khaali hain', {
            missing: err.missing,
            templateId: err.templateId || null,
          });
        }
        return sendError(400, err.message || 'Generate nahi ho paya');
      }
    }

    return sendError(404, 'API route not found');
  } finally {
    if (storeInstance) {
      try {
        await storeInstance.close();
      } catch {
        /* ignore close failure */
      }
    }
  }
}

async function fetch(request, env, ctx) {
  const url = new URL(request.url);
  try {
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return await handleApi(request, env, url);
    }
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  } catch (err) {
    console.error('[worker error]', err && err.message ? err.message : err);
    return jsonResponse(500, { error: 'Server error' });
  }
}

module.exports = { fetch };
