const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');

const root = path.join(__dirname, '..');

test('all EJS pages compile', () => {
  const templates = fs.readdirSync(path.join(root, 'templates')).filter((name) => name.endsWith('.ejs'));
  assert.ok(templates.length >= 8, 'expected app and module templates');
  for (const name of templates) {
    const source = fs.readFileSync(path.join(root, 'templates', name), 'utf8');
    assert.doesNotThrow(() => ejs.compile(source), `${name} should compile`);
    assert.doesNotMatch(source, /\{\{|\{%/, `${name} must not contain Flask/Jinja template syntax`);
  }
});

test('package scripts and JavaScript dependencies are present', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const script of ['start', 'db:setup', 'create-admin', 'seed:demo', 'test']) assert.ok(manifest.scripts[script], `${script} script is configured`);
  for (const dependency of ['express', 'ejs', 'mysql2', 'express-session', 'express-mysql-session', 'bcryptjs', 'helmet']) assert.ok(manifest.dependencies[dependency], `${dependency} dependency is configured`);
});

test('the checked-in seed data is clearly fictional', () => {
  const seed = fs.readFileSync(path.join(root, 'scripts', 'seed-demo.js'), 'utf8');
  assert.match(seed, /DEMO-0001/);
  assert.match(seed, /Fictional demonstration data/);
});

test('the database schema contains the main feature tables', () => {
  const schema = fs.readFileSync(path.join(root, 'database', 'schema.sql'), 'utf8');
  for (const table of ['users', 'patients', 'appointments', 'maternal_child_records', 'disease_cases', 'medicines', 'stock_movements', 'audit_log']) {
    assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\s*\\(`));
  }
});
