/**
 * Webhook Server
 *
 * Express app that receives incoming chat messages (text + file uploads),
 * routes them through the bot engine, triggers OCR and CRM sync when the
 * registration flow completes, and returns the bot reply.
 */

const express = require('express');
const multer = require('multer');
const { handleMessage, STATES } = require('./bot');
const { processDocument } = require('./ocr');
const { syncRegistration } = require('./crm-sync');

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

app.use(express.json());

/**
 * Health check
 */
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

/**
 * Main message endpoint.
 *
 * Accepts either JSON body or multipart form:
 *   - userId (string, required)
 *   - text   (string, optional)
 *   - file   (binary, optional — multipart field name "file")
 */
app.post('/message', upload.single('file'), async (req, res) => {
  try {
    const userId = req.body.userId;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const text = req.body.text || '';
    const file = req.file || null;

    // Run the bot state machine
    const result = handleMessage(userId, text, file);

    // If reply is null the bot signals "ready to finalize"
    if (result.reply === null && result.session.state === STATES.COMPLETE) {
      return await finalizeRegistration(userId, result.session, res);
    }

    return res.json({ reply: result.reply });
  } catch (err) {
    console.error('[webhook] Error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * Run OCR on the uploaded document, sync to CRM, and respond.
 */
async function finalizeRegistration(userId, session, res) {
  const { data } = session;
  let ocrFields = {};

  // Run OCR if a document was uploaded
  if (data.document) {
    try {
      const ocrResult = await processDocument(data.document.buffer, data.document.mimetype);
      ocrFields = ocrResult.fields;
      console.log(`[ocr] Extracted fields for ${userId}:`, ocrFields);
    } catch (err) {
      console.warn(`[ocr] Failed for ${userId}:`, err.message);
      // Continue without OCR data — CRM record will have empty doc fields
    }
  }

  // Push to CRM
  try {
    const syncResult = await syncRegistration(data, ocrFields);
    console.log(`[crm] ${syncResult.action} record for ${userId}`);

    return res.json({
      reply: 'Registration complete! Your details have been saved. We will be in touch shortly.',
      crmAction: syncResult.action,
    });
  } catch (err) {
    console.error(`[crm] Sync failed for ${userId}:`, err.message);
    return res.json({
      reply: 'Your registration was received but we had trouble saving it. Our team will follow up manually.',
      error: 'crm_sync_failed',
    });
  }
}

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Bot webhook listening on port ${PORT}`);
});

module.exports = app;
