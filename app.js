require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');
const { init } = require('./db');
const services = require('./services');

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 8045;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '.data', 'errands.db');

const dbApi = init(DB_PATH);
services.initServices(dbApi, process.env);

// Serve frontend
app.use('/', express.static(path.join(__dirname)));

// API
app.get('/api/errands', (req, res) => {
  try {
    const filter = {};
    if (req.query.state) filter.state = req.query.state;
    const rows = dbApi.getAllErrands(filter);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/errands/:id', (req, res) => {
  const e = dbApi.getErrandById(req.params.id);
  if (!e) return res.status(404).json({ error: 'Not found' });
  res.json(e);
});

app.post('/api/errands', (req, res) => {
  try {
    const e = dbApi.createErrand(req.body || {});
    res.status(201).json(e);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/errands/:id', (req, res) => {
  try {
    // enforce transitions lightly
    const e = dbApi.getErrandById(req.params.id);
    if (!e) return res.status(404).json({ error: 'Not found' });
    const body = req.body || {};
    // naive state enforcement
    if (body.state) {
      const allowed = ['Open','Waiting','Closed'];
      if (!allowed.includes(body.state)) return res.status(400).json({ error: 'Invalid state' });
    }
    const updated = dbApi.updateErrand(req.params.id, body);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/errands/:id/message', async (req, res) => {
  try {
    const id = req.params.id;
    const text = req.body.text;
    if (!text) return res.status(400).json({ error: 'Missing text' });
    const updated = dbApi.appendMessage(id, text);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/webhook/email', express.text({ type: '*/*' }), async (req, res) => {
  // Accept raw email in body or JSON with `raw`
  try {
    if (!req.body) return res.status(400).json({ error: 'No content' });
    const raw = req.body;
    const result = await services.webhookEmailHandler({ body: { raw } }, { json: (o) => o });
    res.json({ ok: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/monitor/status', async (req, res) => {
  try {
    const client = services.createMonitorClient(process.env);
    const info = await client.query('/health').catch((e) => ({ ok: false, error: e.message }));
    res.json(info);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Service Errand Handler listening on http://localhost:${PORT}`);
});
