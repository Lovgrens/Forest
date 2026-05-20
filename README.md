Service Errand Handler — Local Test Guide

Email API Integration
Your email service credentials are:
- Client ID: 80aeeafd-2c9d-46b7-8e6a-b5435127f21b
- Object ID: fb917717-3365-40cc-a90c-87544cc96e70
- Katalog ID: 28401e71-60a9-4e56-bd8c-16f90bb58c5a

Add the secret to `.env` (EMAIL_API_SECRET=...) when ready, and the app will integrate email fetching from your provider.

Quick start (local Node dev)
1. Install Node.js 18+ and npm.

2. Copy `.env.example` to `.env` (optional; app has sensible defaults):

```bash
cp .env.example .env
```

3. Install dependencies:

```bash
npm install
```

4. Run the smoke test (starts server, tests, cleans up):

```bash
./test_local.sh
```

Done. The app runs on `http://localhost:8045` during the test.

Smoke test actions (what `test_local.sh` does)
- POST /api/errands to create a sample errand
- POST /webhook/email with a sample raw email to create an errand via the email parser
- GET /api/errands to list errands
- PUT /api/errands/:id to transition state

API examples

Create an errand:

```bash
curl -s -X POST http://localhost:8045/api/errands -H "Content-Type: application/json" -d '{"title":"Test Errand","description":"Created by smoke test","machineNumber":"ABC-123","partNumber":"PN-999"}' | jq
```

Simulate incoming email via webhook:

```bash
curl -s -X POST http://localhost:8045/webhook/email -H "Content-Type: text/plain" --data-binary @sample_email.eml | jq
```

List errands:

```bash
curl -s http://localhost:8045/api/errands | jq
```

Update state:

```bash
curl -s -X PUT http://localhost:8045/api/errands/1 -H "Content-Type: application/json" -d '{"state":"Waiting","waitUntil":"2026-05-21T12:00:00.000Z"}' | jq
```

Notes
- The Monitor ERP client accepts self-signed certificates (https.Agent with rejectUnauthorized=false) by design for this integration; use at your own risk in production.
- IMAP poller runs only when IMAP env vars are provided.
- WhatsApp via Twilio runs only when Twilio env vars are set; otherwise messages are logged to the errand.

Docker & Azure deployment
For local development, run Node directly. Docker Compose and the Dockerfile are for containerized deployment to Azure:

```bash
# Build image (for registry push)
docker build -t errand-handler:latest .

# Or use docker-compose for a full container stack locally (optional)
docker compose up --build
```

When deploying to Azure Container Instances or App Service for Containers, use the `Dockerfile` and push to your registry (ACR, GHCR, etc.)
