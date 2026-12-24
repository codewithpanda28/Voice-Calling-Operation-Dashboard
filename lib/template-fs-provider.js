'use strict';

const fs = require('fs');
const path = require('path');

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

function listSlugs() {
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

function getTemplate(slug) {
  const clean = String(slug == null ? '' : slug);
  if (!clean || clean !== path.basename(clean) || clean.includes('..') || clean.includes('\\')) {
    return null;
  }
  const root = getTemplatesRoot();
  const dir = path.join(root, clean);
  if (!dir.startsWith(root + path.sep)) return null;
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return null;
  const files = {};
  const names = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.md') || name === 'description.txt' || name === 'meta.json')
    .sort((a, b) => a.localeCompare(b));
  for (const name of names) {
    try {
      const filePath = path.join(dir, name);
      if (fs.statSync(filePath).isFile()) files[name] = fs.readFileSync(filePath, 'utf8');
    } catch {
      /* ignore unreadable file */
    }
  }
  return { files };
}

module.exports = { getTemplatesRoot, listSlugs, getTemplate };
