# ContextOS Bridge Extension (Chrome / Edge)

Connects **ChatGPT**, **Gemini**, and **Claude Web** to your local `.cos` project brain via the loopback-only `cos bridge` gateway.

## Quick Setup (1 minute)

1. Start the local bridge inside your initialized repo:
   ```bash
   cos bridge
   ```
   Copy the printed **Bearer token**.

2. Load the extension in Chrome or Edge:
   - Open `chrome://extensions` (or `edge://extensions`).
   - Enable **Developer mode**.
   - Click **Load unpacked** and select this `extensions/cos-bridge` folder.

3. Configure once:
   - Click the **ContextOS Bridge** toolbar icon.
   - Paste the **Bearer token** and click **Save & Test**.

## Usage

- Open ChatGPT, Gemini, or Claude Web.
- Type your question/task.
- Click the floating **`.cos`** button (or press **`Alt+Shift+C`**).
- Only the relevant **Briefing + `[AVOID]` lessons + contract-first trimmed context** is inserted into your prompt — never your whole repo.

## Security

- Binds strictly to `127.0.0.1` (never `0.0.0.0`).
- Read-only endpoints with constant-time Bearer token auth.
- Strict CORS + Host-header checks block arbitrary websites and DNS rebinding.
- Zero AI calls; zero writes to your source files.
