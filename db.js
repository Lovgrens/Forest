const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

let db;

function init(dbPath) {
  if (!dbPath) dbPath = path.join(__dirname, '.data', 'errands.db');
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  db = new Database(dbPath);

  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS Users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      phone TEXT,
      email TEXT,
      role TEXT,
      createdAt TEXT
    );

    CREATE TABLE IF NOT EXISTS Errands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT,
      description TEXT,
      machineNumber TEXT,
      partNumber TEXT,
      state TEXT DEFAULT 'Open',
      waitUntil TEXT,
      createdAt TEXT,
      updatedAt TEXT,
      monitorId TEXT,
      messages TEXT,
      assignedTo INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_errands_state ON Errands(state);
    CREATE INDEX IF NOT EXISTS idx_errands_machine ON Errands(machineNumber);
    CREATE INDEX IF NOT EXISTS idx_errands_monitor ON Errands(monitorId);
  `);

  return {
    getAllErrands,
    getErrandById,
    createErrand,
    updateErrand,
    appendMessage,
    errandsWaitingDue,
    setState
  };
}

function getAllErrands(filter = {}) {
  const { state } = filter;
  let rows;
  if (state) rows = db.prepare('SELECT * FROM Errands WHERE state = ? ORDER BY updatedAt DESC').all(state);
  else rows = db.prepare('SELECT * FROM Errands ORDER BY updatedAt DESC').all();
  return rows.map(normalizeRow);
}

function getErrandById(id) {
  const row = db.prepare('SELECT * FROM Errands WHERE id = ?').get(id);
  return row ? normalizeRow(row) : null;
}

function createErrand(data) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`INSERT INTO Errands (title,description,machineNumber,partNumber,state,waitUntil,createdAt,updatedAt,monitorId,messages,assignedTo)
    VALUES (@title,@description,@machineNumber,@partNumber,@state,@waitUntil,@createdAt,@updatedAt,@monitorId,@messages,@assignedTo)`);
  const info = stmt.run({
    title: data.title || 'Errand',
    description: data.description || '',
    machineNumber: data.machineNumber || null,
    partNumber: data.partNumber || null,
    state: data.state || 'Open',
    waitUntil: data.waitUntil || null,
    createdAt: now,
    updatedAt: now,
    monitorId: data.monitorId || null,
    messages: JSON.stringify(data.messages || []),
    assignedTo: data.assignedTo || null
  });
  return getErrandById(info.lastInsertRowid);
}

function updateErrand(id, fields) {
  const allowed = ['title','description','machineNumber','partNumber','state','waitUntil','monitorId','assignedTo','messages'];
  const updates = [];
  const params = { id };
  for (const k of Object.keys(fields)) {
    if (!allowed.includes(k)) continue;
    if (k === 'messages') params['messages'] = JSON.stringify(fields.messages);
    else params[k] = fields[k];
    updates.push(`${k} = @${k}`);
  }
  if (updates.length === 0) return getErrandById(id);
  params.updatedAt = new Date().toISOString();
  const sql = `UPDATE Errands SET ${updates.join(',')}, updatedAt = @updatedAt WHERE id = @id`;
  db.prepare(sql).run(params);
  return getErrandById(id);
}

function appendMessage(id, msg) {
  const e = getErrandById(id);
  if (!e) return null;
  const messages = e.messages || [];
  messages.push({ when: new Date().toISOString(), text: msg });
  db.prepare('UPDATE Errands SET messages = ?, updatedAt = ? WHERE id = ?').run(JSON.stringify(messages), new Date().toISOString(), id);
  return getErrandById(id);
}

function errandsWaitingDue() {
  const now = new Date().toISOString();
  const rows = db.prepare("SELECT * FROM Errands WHERE state='Waiting' AND waitUntil IS NOT NULL AND waitUntil <= ?").all(now);
  return rows.map(normalizeRow);
}

function setState(id, state, extra = {}) {
  const e = getErrandById(id);
  if (!e) return null;
  const allowedStates = ['Open','Waiting','Closed'];
  if (!allowedStates.includes(state)) throw new Error('Invalid state');
  const fields = { state };
  if (extra.waitUntil) fields.waitUntil = extra.waitUntil;
  if (extra.messages) fields.messages = extra.messages;
  return updateErrand(id, fields);
}

function normalizeRow(row) {
  return {
    ...row,
    messages: row.messages ? JSON.parse(row.messages) : []
  };
}

module.exports = { init };
