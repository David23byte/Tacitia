# Tacitia Local Chrome Bridge (V1.2c)

A zero-cloud Manifest V3 browser extension that captures **Claude.ai**, **ChatGPT**, and **Replit** sessions with one click and sends them strictly to your local Tacitia Companion on `http://127.0.0.1:4319`.

## 30-Second Setup (Chrome, Arc, Brave, Edge)

1. **Start your local Tacitia Companion** in the repository root:
   ```bash
   npm run companion
   ```
   *(Or install background autostart with `npm run tacitia -- autostart --install`.)*
2. **Load the unpacked extension**:
   - Open `chrome://extensions`
   - Toggle **Developer mode** (top right)
   - Click **Load unpacked** and select this `apps/extension` folder
3. **Pair once**:
   - Open Tacitia → **Add & Settings** → **Local Chrome Bridge**, or run:
     ```bash
     npm run tacitia -- bridge-token
     ```
   - Click the Tacitia extension icon, expand **Pairing Token**, paste the token, and click **Save Pairing Token**.
4. **Capture in 1 click**:
   - On any `claude.ai`, `chatgpt.com`, or `replit.com` conversation tab, click the Tacitia icon → **Send This Session to Tacitia**.

## Security & Privacy Architecture

- **Zero background surveillance:** Uses `activeTab` + `scripting` strictly on explicit button click. No `<all_urls>` permission, no passive content scripts.
- **In-browser secret redaction:** `extractor.js` strips API keys, JWTs, cookies, private keys, and DB passwords *inside Chrome* before the transcript ever leaves the tab.
- **Least-privilege pairing token (`X-Tacitia-Bridge-Token`):** Scoped strictly to `GET /api/companion/status` and `POST /api/ingest/upload`. Even if compromised, the bridge token is rejected with `403 Forbidden` on `/api/state` and `/api/settings/*`, and `/api/ingest/upload` omits your full personal history from bridge responses.
- **Zero cloud relay:** Only `http://127.0.0.1:4319/*` is listed in `host_permissions`.
