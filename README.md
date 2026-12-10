# Zurp Chat Extractor v3.0

Save any chat, from the very first message, to PDF, Markdown, text or HTML. Free, unlimited and private.

## Install (developer mode)
**Chrome:**
1. Open `chrome://extensions` and turn on **Developer mode**
2. Click **Load unpacked** and select this folder
3. Pin Zurp to the toolbar

**Firefox:** run `python3 scripts/build.py`, open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on**, and pick `release/firefox-unpacked/manifest.json`.

## Build store packages
`python3 scripts/build.py` writes `release/zurp-chrome-<version>.zip` and `release/zurp-firefox-<version>.zip`. The code is the same for both; only the manifest's background entry and the Firefox ID/data declaration differ.

## Three ways to export
| | What it does | Use it for |
|---|---|---|
| **Export this chat** | Scrolls back to the first message and reads every message on the open tab | Any supported site, or any chat page (Smart mode) |
| **Pick messages** | You click one message, and Zurp selects every message like it. Use ↑ / ↓ to change size, Esc to cancel | Pages where Smart mode picks the wrong part |
| **Open an export file** | Reads the app's official data download locally (zip, folder, JSON, TXT, CSV, HTML) | Huge chats, phone apps, closed chats |

On the PDF page:
- choose **Per PDF** to split huge chats, then save each part with ‹ ›;
- the .md, .txt and .html downloads always contain the whole chat;
- in group chats, use "You are" to mark your own messages;
- if Smart mode guessed the sides wrong, use ⇄ to swap them.

## Supported
Open **Supported apps** in the popup for the full list, with export-file steps.
- **Tuned AI:** ChatGPT and Claude (both with fast export), Gemini, Grok, DeepSeek, Perplexity, Copilot, AI Studio, Poe, Kimi
- **Smart AI:** Le Chat, Meta AI, Qwen, HuggingChat, NotebookLM, Duck.ai, Character.AI, Pi, Z.ai
- **Apps (web):** WhatsApp, Telegram, Discord, Slack, Google Messages, LinkedIn, X DMs (tuned); Instagram, Messenger, Teams, Google Chat, Snapchat, Reddit Chat (smart)
- **Export files:** ChatGPT, Claude, DeepSeek, Telegram, WhatsApp (Android .txt, iPhone .zip), Instagram, Messenger (including secure storage), Google Chat (Takeout), X, LinkedIn, Discord (your own messages only), Snapchat (saved chats only), Teams/Skype, Slack
- **Not possible:** Signal, iMessage, Viber, LINE, WeChat, encrypted phone backups, disappearing/view-once messages

## Policy-safe by design
- Permissions: `activeTab`, `scripting`, `storage`, `unlimitedStorage`. There are **no host permissions**, so Zurp reads a tab only after you click Zurp on it.
- No bots, crawling, token use or background requests. The one exception is ChatGPT/Claude fast export, which asks the same site with your existing login.
- Everything is processed locally. No servers, no analytics.

## If a site doesn't work
1. Scroll the chat a little, then try again. Zurp switches to Smart mode by itself if the tuned reader finds nothing.
2. Use **Pick messages** and click one message.
3. For very long chats, use the app's export file.

## Files
| File | Role |
|---|---|
| `manifest.json` | MV3 manifest |
| `popup.*`, `background.js` | Popup and page routing |
| `sites.js` | Tuned readers, the catalog and site detection |
| `smart.js` | Smart mode: finds the message list on any page |
| `content.js` | Scroll engine, Pick mode and progress overlay |
| `importers.js` | Export-file parsers (zip, tar, CSV, JSON, TXT) |
| `convert.js` | ChatGPT export conversion |
| `export.*`, `theme.css` | PDF / download page |
| `supported.*` | Supported-apps page |
