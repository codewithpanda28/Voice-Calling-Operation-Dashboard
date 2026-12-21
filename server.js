'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const templatesLib = require('./lib/templates');
const { buildZip } = require('./lib/zip');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, message, extra = {}) {
  sendJson(res, status, { error: message, ...extra });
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

  if (req.method === 'GET' && pathname === '/api/templates') {
    const templates = templatesLib.listTemplatesSummary();
    const allMeta = templatesLib.getAllScriptsMeta(templatesLib.loadAllTemplates());
    return sendJson(res, 200, {
      templates,
      all: {
        fieldCount: allMeta.fields.length,
        fields: allMeta.fields,
        templateCount: templates.length,
      },
    });
  }

  if (req.method === 'GET' && pathname === '/api/all') {
    const allTemplates = templatesLib.loadAllTemplates();
    const meta = templatesLib.getAllScriptsMeta(allTemplates);
    return sendJson(res, 200, {
      fields: meta.fields,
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
      const tpl = templatesLib.loadTemplate(id);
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
        const result = templatesLib.generateAll(values);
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
        return sendJson(res, 200, result);
      }

      const templateId = body.templateId;
      if (!templateId || typeof templateId !== 'string') {
        return sendError(res, 400, 'templateId zaroori hai');
      }
      const result = templatesLib.generateSingle(templateId, values);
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
      return sendJson(res, 200, result);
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

const server = http.createServer(async (req, res) => {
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
});

server.listen(PORT, HOST, () => {
  console.log(`School Templates page chal raha hai: http://localhost:${PORT}`);
});
