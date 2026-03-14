# Conversational Registration Bot

Node.js chatbot backend that guides users through a multi-step registration flow via chat, processes uploaded documents with OCR, and syncs collected data to a CRM or low-code database.

## Architecture

```
Incoming Message ──► Webhook (Express)
                        │
                        ▼
                    Bot Engine (State Machine)
                        │
           ┌────────────┼────────────┐
           ▼            ▼            ▼
      Collect Info   Upload Doc   Confirm
                        │
                        ▼
                    OCR Module ──► Extract text ──► Parse fields
                        │
                        ▼
                    CRM Sync ──► Create/update record
```

## How It Works

1. **State machine** (`bot.js`) — walks the user through: name, phone, vessel name, document upload, and confirmation. Each message advances the state.
2. **OCR** (`ocr.js`) — sends uploaded document images to a configurable OCR API, then regex-parses the extracted text for registration numbers, dates, and names.
3. **CRM sync** (`crm-sync.js`) — maps collected data to CRM fields, upserts by phone number, retries on transient failures.
4. **Webhook** (`webhook.js`) — Express endpoint that ties it all together. Accepts JSON or multipart form posts.

## Setup

```bash
npm install
# Configure environment
export OCR_API_URL=https://your-ocr-service/v1/extract
export OCR_API_KEY=your-key
export CRM_API_URL=https://your-crm/api/v2
export CRM_API_TOKEN=your-token
npm start
```

Send messages to `POST /message` with `userId`, `text`, and optional `file` (multipart).
