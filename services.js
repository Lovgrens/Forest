const axios = require('axios');
const https = require('https');
const { simpleParser } = require('mailparser');
const imaps = require('imap-simple');
const cron = require('node-cron');

let db; // will be set by init

function initServices(_db, env) {
  db = _db;
  const monitorConfigured = !!(env.MONITOR_API_URL && env.MONITOR_API_KEY);
  const imapConfigured = !!env.IMAP_HOST;
  const twilioConfigured = !!(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN);
  
  console.log(`=== Service Errand Handler ===`);
  console.log(`Monitor ERP: ${monitorConfigured ? '✓ Connected' : '⚠ Demo Mode (no credentials)'}`);
  console.log(`Email ingestion: ${imapConfigured ? '✓ IMAP polling' : '⚠ Webhook only'}`);
  console.log(`WhatsApp: ${twilioConfigured ? '✓ Twilio enabled' : '⚠ Logging only'}`);
  console.log(`==============================`);
  
  startWaitingCron(env);
  startEmailPoller(env);
}

/* Monitor ERP client */
function createMonitorClient(env) {
  const httpsAgent = new https.Agent({ rejectUnauthorized: false });
  const instance = axios.create({
    baseURL: env.MONITOR_API_URL || '',
    timeout: parseInt(env.MONITOR_TIMEOUT_MS || '8000', 10),
    httpsAgent,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': env.MONITOR_API_KEY ? `Bearer ${env.MONITOR_API_KEY}` : undefined
    }
  });

  const isConfigured = !!(env.MONITOR_API_URL && env.MONITOR_API_KEY);

  return {
    async query(path, params) {
      if (!isConfigured) {
        console.warn('Monitor API not configured; returning demo data');
        return { ok: true, mode: 'demo', message: 'Demo mode (no Monitor API)' };
      }
      try {
        const res = await instance.get(path, { params });
        return res.data;
      } catch (err) {
        console.warn('Monitor query failed:', err.message);
        return { ok: false, error: err.message, mode: 'offline' };
      }
    },
    async command(path, payload) {
      if (!isConfigured) {
        console.warn('Monitor API not configured; skipping command (demo mode)');
        return { ok: true, mode: 'demo', message: 'Demo mode (no Monitor API)' };
      }
      try {
        const res = await instance.post(path, payload);
        return res.data;
      } catch (err) {
        console.warn('Monitor command failed:', err.message);
        return { ok: false, error: err.message, mode: 'offline' };
      }
    }
  };
}

/* Email parsing */
function parseEmailText(text) {
  const machineRegex = /(?:Machine|Mach|M|Mnr|M#)[:#\s-]*([A-Z0-9-]{3,30})/i;
  const partRegex = /(?:Part|PN|Part No|Part#)[:#\s-]*([A-Z0-9\-\/]{3,40})/i;
  const machine = (text.match(machineRegex) || [null, null])[1];
  const part = (text.match(partRegex) || [null, null])[1];
  return { machineNumber: machine || null, partNumber: part || null };
}

async function handleIncomingEmail(raw) {
  // raw is raw email string
  const parsed = await simpleParser(raw);
  const body = (parsed.text || parsed.html || '').toString();
  const { machineNumber, partNumber } = parseEmailText(body);
  const title = parsed.subject || 'Email Errand';
  const description = (parsed.text || parsed.html || '').slice(0, 2000);
  const e = db.createErrand({ title, description, machineNumber, partNumber });
  db.appendMessage(e.id, `Imported from email: ${parsed.subject || '<no subject>'}`);
  return e;
}

/* Simple webhook handler for incoming email (optionally used if no IMAP configured) */
async function webhookEmailHandler(req, res) {
  try {
    const raw = req.body.raw || req.body.message || JSON.stringify(req.body);
    const e = await handleIncomingEmail(raw);
    res.json({ ok: true, errand: e, mode: process.env.MONITOR_API_URL ? 'connected' : 'demo' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

/* IMAP poller (optional, runs only if IMAP env vars provided) */
function startEmailPoller(env) {
  const imapHost = env.IMAP_HOST;
  if (!imapHost) {
    console.log('IMAP not configured; webhook endpoint available for email ingestion.');
    return;
  }
  const config = {
    imap: {
      user: env.IMAP_USER,
      password: env.IMAP_PASS,
      host: env.IMAP_HOST,
      port: parseInt(env.IMAP_PORT || '993', 10),
      tls: (env.IMAP_TLS || 'true') === 'true',
      authTimeout: 10000
    }
  };
  const pollMinutes = parseInt(env.EMAIL_POLL_MINUTES || '2', 10);

  async function poll() {
    try {
      const connection = await imaps.connect(config);
      await connection.openBox('INBOX');
      const searchCriteria = ['UNSEEN'];
      const fetchOptions = { bodies: [''], markSeen: true };
      const messages = await connection.search(searchCriteria, fetchOptions);
      for (const msg of messages) {
        const raw = msg.parts[0].body;
        await handleIncomingEmail(raw);
      }
      await connection.end();
    } catch (err) {
      console.warn('IMAP poll error:', err.message);
    }
  }

  poll();
  setInterval(poll, Math.max(30000, pollMinutes * 60 * 1000));
  console.log(`IMAP poller started (every ${pollMinutes} minutes)`);
}

/* Waiting cron: runs hourly */
function startWaitingCron(env) {
  // run at minute 0 every hour
  cron.schedule('0 * * * *', async () => {
    try {
      const due = db.errandsWaitingDue();
      for (const e of due) {
        db.appendMessage(e.id, 'Auto-reopening errand: waitUntil expired');
        db.setState(e.id, 'Open');
      }
      if (due.length) console.log(`Auto-reopened ${due.length} errands`);
    } catch (err) {
      console.warn('Waiting cron error', err.message);
    }
  });
}

/* WhatsApp - minimal: append message and optionally send via Twilio */
async function sendWhatsApp(env, errandId, to, text) {
  // append locally
  db.appendMessage(errandId, `[WhatsApp -> ${to}]: ${text}`);
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_WHATSAPP_FROM) {
    const twilio = require('twilio')(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
    try {
      const msg = await twilio.messages.create({
        from: `whatsapp:${env.TWILIO_WHATSAPP_FROM}`,
        to: `whatsapp:${to}`,
        body: text
      });
      db.appendMessage(errandId, `WhatsApp sent SID=${msg.sid}`);
      return msg;
    } catch (err) {
      db.appendMessage(errandId, `WhatsApp send failed: ${err.message}`);
      throw err;
    }
  }
  return null;
}

module.exports = { initServices, createMonitorClient, webhookEmailHandler, sendWhatsApp, parseEmailText };
