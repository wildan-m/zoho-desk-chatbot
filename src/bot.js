/**
 * Conversational Registration Bot Engine
 *
 * State machine that guides users through a multi-step registration flow
 * via chat messages. Platform-agnostic: works with any messaging channel
 * that can send text and file payloads to the webhook.
 */

const STATES = {
  GREETING: 'GREETING',
  COLLECT_NAME: 'COLLECT_NAME',
  COLLECT_PHONE: 'COLLECT_PHONE',
  COLLECT_VESSEL: 'COLLECT_VESSEL',
  UPLOAD_DOCUMENT: 'UPLOAD_DOCUMENT',
  CONFIRM: 'CONFIRM',
  COMPLETE: 'COMPLETE',
};

// In-memory session store keyed by sender ID.
// Swap this for Redis / DB in production.
const sessions = new Map();

/**
 * Return or create a fresh session for the given user.
 */
function getSession(userId) {
  if (!sessions.has(userId)) {
    sessions.set(userId, {
      state: STATES.GREETING,
      data: {},
      createdAt: Date.now(),
    });
  }
  return sessions.get(userId);
}

/**
 * Remove a session once the flow is done (or timed-out).
 */
function clearSession(userId) {
  sessions.delete(userId);
}

/**
 * Core handler — accepts an incoming message and returns the bot reply.
 *
 * @param {string}  userId      Unique sender identifier
 * @param {string}  text        Message body (may be empty for file uploads)
 * @param {object}  [file]      Optional file attachment { buffer, mimetype, originalname }
 * @returns {{ reply: string, session: object }}
 */
function handleMessage(userId, text = '', file = null) {
  const session = getSession(userId);
  const input = text.trim();

  // Allow the user to restart at any point
  if (input.toLowerCase() === '/restart') {
    clearSession(userId);
    return handleMessage(userId, '');
  }

  switch (session.state) {
    // ── GREETING ────────────────────────────────────────────────
    case STATES.GREETING: {
      session.state = STATES.COLLECT_NAME;
      return reply(
        session,
        'Welcome! I will help you complete your registration.\n\nPlease enter your full name.',
      );
    }

    // ── COLLECT NAME ────────────────────────────────────────────
    case STATES.COLLECT_NAME: {
      if (!input) {
        return reply(session, 'I need your full name to continue. Please type it below.');
      }
      session.data.name = input;
      session.state = STATES.COLLECT_PHONE;
      return reply(session, `Thanks, ${input}! Now please provide your phone number.`);
    }

    // ── COLLECT PHONE ───────────────────────────────────────────
    case STATES.COLLECT_PHONE: {
      if (!isValidPhone(input)) {
        return reply(session, 'That doesn\'t look like a valid phone number. Please try again (e.g. +1234567890).');
      }
      session.data.phone = input;
      session.state = STATES.COLLECT_VESSEL;
      return reply(session, 'Got it. What is the name of your vessel?');
    }

    // ── COLLECT VESSEL ──────────────────────────────────────────
    case STATES.COLLECT_VESSEL: {
      if (!input) {
        return reply(session, 'Please enter the vessel name.');
      }
      session.data.vessel = input;
      session.state = STATES.UPLOAD_DOCUMENT;
      return reply(
        session,
        'Almost there! Please upload a photo or scan of your registration document.',
      );
    }

    // ── UPLOAD DOCUMENT ─────────────────────────────────────────
    case STATES.UPLOAD_DOCUMENT: {
      if (!file) {
        return reply(session, 'I\'m expecting a document image. Please upload a file.');
      }
      // Store file reference so the webhook can pass it to OCR
      session.data.document = {
        buffer: file.buffer,
        mimetype: file.mimetype,
        originalname: file.originalname,
      };
      session.state = STATES.CONFIRM;
      return reply(
        session,
        buildConfirmationMessage(session.data),
      );
    }

    // ── CONFIRM ─────────────────────────────────────────────────
    case STATES.CONFIRM: {
      if (input.toLowerCase() === 'yes') {
        session.state = STATES.COMPLETE;
        return reply(session, null); // signal to webhook: ready for CRM sync
      }
      if (input.toLowerCase() === 'no') {
        clearSession(userId);
        return handleMessage(userId, ''); // restart
      }
      return reply(session, 'Please reply "yes" to confirm or "no" to start over.');
    }

    // ── COMPLETE ────────────────────────────────────────────────
    case STATES.COMPLETE: {
      clearSession(userId);
      return reply(
        session,
        'Your registration is already submitted. Send any message to start a new one.',
      );
    }

    default: {
      clearSession(userId);
      return handleMessage(userId, '');
    }
  }
}

// ── Helpers ───────────────────────────────────────────────────────

function reply(session, text) {
  return { reply: text, session };
}

function isValidPhone(value) {
  return /^\+?\d{7,15}$/.test(value.replace(/[\s\-()]/g, ''));
}

function buildConfirmationMessage(data) {
  return [
    'Please confirm your details:\n',
    `  Name:   ${data.name}`,
    `  Phone:  ${data.phone}`,
    `  Vessel: ${data.vessel}`,
    `  Document: ${data.document.originalname}`,
    '\nReply "yes" to submit or "no" to start over.',
  ].join('\n');
}

module.exports = { handleMessage, getSession, clearSession, STATES };
