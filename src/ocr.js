/**
 * OCR Integration Module
 *
 * Extracts text from uploaded document images via a configurable OCR API,
 * then parses the raw text into structured fields relevant to registration.
 */

const axios = require('axios');

// Configuration — override via environment variables
const OCR_API_URL = process.env.OCR_API_URL || 'https://api.ocr-service.example/v1/extract';
const OCR_API_KEY = process.env.OCR_API_KEY || '';

/**
 * Send an image buffer to the OCR service and return the raw extracted text.
 *
 * @param {Buffer} imageBuffer  Raw file bytes
 * @param {string} mimetype     e.g. "image/jpeg", "image/png", "application/pdf"
 * @returns {Promise<string>}   Extracted plain text
 */
async function extractText(imageBuffer, mimetype) {
  const base64 = imageBuffer.toString('base64');

  const response = await axios.post(
    OCR_API_URL,
    {
      image: base64,
      mimeType: mimetype,
      language: 'eng',
    },
    {
      headers: {
        Authorization: `Bearer ${OCR_API_KEY}`,
        'Content-Type': 'application/json',
      },
      timeout: 30_000,
    },
  );

  const text = response.data?.text || response.data?.result?.text || '';
  if (!text) {
    throw new Error('OCR service returned empty text');
  }

  return text;
}

/**
 * Parse raw OCR text and attempt to pull out common registration fields.
 * Returns whatever it can find — callers decide which fields are mandatory.
 *
 * @param {string} rawText  Plain text from OCR
 * @returns {object}        Parsed fields
 */
function parseDocumentFields(rawText) {
  const fields = {};

  // Registration / license number (alphanumeric, often prefixed)
  const regMatch = rawText.match(/(?:reg(?:istration)?|license|permit)\s*(?:#|no\.?|number)?\s*[:.]?\s*([A-Z0-9\-]{4,20})/i);
  if (regMatch) {
    fields.registrationNumber = regMatch[1].trim();
  }

  // Date patterns (DD/MM/YYYY or YYYY-MM-DD)
  const dateMatch = rawText.match(/(?:issue|expir(?:y|ation)|valid)\s*(?:date)?\s*[:.]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2})/i);
  if (dateMatch) {
    fields.documentDate = dateMatch[1].trim();
  }

  // Owner / holder name (line following a label)
  const nameMatch = rawText.match(/(?:name|owner|holder)\s*[:.]?\s*([A-Za-z\s]{2,50})/i);
  if (nameMatch) {
    fields.documentName = nameMatch[1].trim();
  }

  // Vessel / craft name
  const vesselMatch = rawText.match(/(?:vessel|craft|boat)\s*(?:name)?\s*[:.]?\s*([A-Za-z0-9\s]{2,40})/i);
  if (vesselMatch) {
    fields.vesselName = vesselMatch[1].trim();
  }

  return fields;
}

/**
 * High-level helper: run OCR on an image and return structured data.
 *
 * @param {Buffer} imageBuffer
 * @param {string} mimetype
 * @returns {Promise<{ rawText: string, fields: object }>}
 */
async function processDocument(imageBuffer, mimetype) {
  const rawText = await extractText(imageBuffer, mimetype);
  const fields = parseDocumentFields(rawText);
  return { rawText, fields };
}

module.exports = { extractText, parseDocumentFields, processDocument };
