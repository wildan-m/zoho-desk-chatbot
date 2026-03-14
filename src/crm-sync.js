/**
 * CRM / Database Sync Module
 *
 * Pushes registration data collected by the bot into an external system
 * (CRM, low-code database, etc.). Designed to be adapter-friendly:
 * swap the API base URL and field mapping for any target platform.
 */

const axios = require('axios');

// Configuration
const CRM_API_URL = process.env.CRM_API_URL || 'https://crm.example/api/v2';
const CRM_API_TOKEN = process.env.CRM_API_TOKEN || '';
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 1500;

/**
 * Map bot-collected data + OCR fields into the shape expected by the CRM.
 *
 * @param {object} botData   Data from the bot session (name, phone, vessel, etc.)
 * @param {object} ocrFields Structured fields from OCR parsing
 * @returns {object}         CRM-ready record
 */
function mapToCrmRecord(botData, ocrFields = {}) {
  return {
    Full_Name: botData.name,
    Phone_Number: botData.phone,
    Vessel_Name: botData.vessel,
    Registration_Number: ocrFields.registrationNumber || '',
    Document_Expiry: ocrFields.documentDate || '',
    Document_Owner: ocrFields.documentName || '',
    Source: 'ChatBot',
    Status: 'Pending Review',
    Created_At: new Date().toISOString(),
  };
}

/**
 * Create a new registration record in the CRM.
 * Retries on transient failures (network errors, 5xx).
 *
 * @param {object} record  CRM-formatted record from mapToCrmRecord()
 * @returns {Promise<object>}  Created record (includes server-assigned ID)
 */
async function createRecord(record) {
  let lastError;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await axios.post(
        `${CRM_API_URL}/records`,
        { data: record },
        {
          headers: {
            Authorization: `Bearer ${CRM_API_TOKEN}`,
            'Content-Type': 'application/json',
          },
          timeout: 15_000,
        },
      );
      return response.data;
    } catch (err) {
      lastError = err;
      const status = err.response?.status;

      // Only retry on network errors or server-side failures
      if (status && status < 500) {
        break;
      }

      if (attempt < MAX_RETRIES) {
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }
  }

  throw new Error(
    `CRM sync failed after ${MAX_RETRIES} attempts: ${lastError.message}`,
  );
}

/**
 * Update an existing record by ID (e.g. after manual review).
 *
 * @param {string} recordId
 * @param {object} updates   Partial field map
 * @returns {Promise<object>}
 */
async function updateRecord(recordId, updates) {
  let lastError;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await axios.patch(
        `${CRM_API_URL}/records/${recordId}`,
        { data: updates },
        {
          headers: {
            Authorization: `Bearer ${CRM_API_TOKEN}`,
            'Content-Type': 'application/json',
          },
          timeout: 15_000,
        },
      );
      return response.data;
    } catch (err) {
      lastError = err;
      const status = err.response?.status;

      if (status && status < 500) {
        break;
      }

      if (attempt < MAX_RETRIES) {
        await sleep(RETRY_DELAY_MS * attempt);
      }
    }
  }

  throw new Error(
    `CRM update failed after ${MAX_RETRIES} attempts: ${lastError.message}`,
  );
}

/**
 * Look up a record by phone number to avoid duplicates.
 *
 * @param {string} phone
 * @returns {Promise<object|null>}
 */
async function findByPhone(phone) {
  try {
    const response = await axios.get(`${CRM_API_URL}/records`, {
      params: { Phone_Number: phone },
      headers: {
        Authorization: `Bearer ${CRM_API_TOKEN}`,
      },
      timeout: 10_000,
    });

    const records = response.data?.data || response.data?.records || [];
    return records.length > 0 ? records[0] : null;
  } catch {
    return null;
  }
}

/**
 * Upsert: create if new, update if the phone number already exists.
 *
 * @param {object} botData
 * @param {object} ocrFields
 * @returns {Promise<{ action: string, record: object }>}
 */
async function syncRegistration(botData, ocrFields = {}) {
  const record = mapToCrmRecord(botData, ocrFields);

  const existing = await findByPhone(botData.phone);
  if (existing) {
    const updated = await updateRecord(existing.id, record);
    return { action: 'updated', record: updated };
  }

  const created = await createRecord(record);
  return { action: 'created', record: created };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { mapToCrmRecord, createRecord, updateRecord, findByPhone, syncRegistration };
