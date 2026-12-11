# How Zurp works

## The big picture
```
 You click the Zurp icon
        │
   popup.js ── which site is this? (sites.js → "Tuned" reader or "Smart mode")
        │  injects scripts into THIS tab only (activeTab)
        ▼
   content.js  (runs inside the chat page)
        1. Load   – wait for the chat to appear
        2. Rewind – scroll up until the very first message has loaded
        3. Copy   – scroll down, reading every message (works with "virtual" lists
                    that delete off-screen messages)
        4. Save   – put the messages in the extension's local storage
        ▼
   export.html / export.js  (an extension page, new tab)
        renders a clean document → Save as PDF (browser print), .md, .txt, .html
```
Nothing goes to a server. The "server" is your own browser.

## The three ways to read a chat
| Mode | How it finds messages | Where |
|---|---|---|
| **Tuned reader** | Knows the site's layout: which element is a message, who sent it, the time | `sites.js` (ChatGPT, Claude, WhatsApp Web, Telegram…) |
| **Smart mode** | Looks for the biggest set of similar repeating blocks inside a scrolling area. Your messages are the bubbles on the right side | `smart.js` (any other page) |
| **Pick mode** | You click one message, and Zurp selects all similar ones. ↑/↓ changes the size | `content.js` + `smart.js` |

If a tuned reader finds nothing (for example, the site changed its design), Zurp switches to Smart mode by itself.

## Fast export (ChatGPT, Claude)
These sites' own web apps load a conversation from their own API. Zurp asks that same address, from the same tab and with your existing login, so it gets the whole chat in one request without scrolling. If that fails, it falls back to scrolling.

## Export files
`importers.js` reads the official "Download your data" files (zip, tar, JSON, TXT, CSV, HTML) with the browser's FileReader. Supported: WhatsApp, Telegram, Instagram, Messenger, Google Chat, X, LinkedIn, Discord, Snapchat, Teams/Skype, Slack, ChatGPT, Claude and DeepSeek. Zip files are unpacked in memory, never uploaded.

## Huge chats
The PDF page renders 300 messages per part by default, so the print window doesn't freeze. Save each part with ‹ ›. The .md / .txt / .html downloads always contain the whole chat.

## Safety
- **Permissions:** `activeTab`, `scripting`, `storage`, `unlimitedStorage`. There are no host permissions, so Zurp can't touch a site until you click it there.
- **Sanitising:** all HTML goes through DOMPurify; chat text and names are escaped.
- **No remote code:** everything is in the package. Firefox declares `data_collection_permissions: none`.

## Files
| File | Job |
|---|---|
| `manifest.json` | Extension definition (the Chrome version; `scripts/build.py` makes the Firefox one) |
| `popup.*` | The toolbar popup |
| `background.js` | Opens the PDF page; restarts in Pick mode |
| `sites.js` | Tuned readers and the catalog of supported sites |
| `smart.js` | Smart mode: finds the message list on any page |
| `content.js` | Scrolling engine, Pick mode and the progress card |
| `importers.js` | Export-file parsers |
| `convert.js` | ChatGPT export conversion |
| `export.*`, `theme.css` | PDF / download page |
| `supported.*` | "Supported apps" page |
| `lib/` | marked (Markdown) and DOMPurify (sanitiser), both unmodified |
| `scripts/build.py` | Builds both store zips, release notes and AMO metadata |
| `.github/workflows/` | CI and automatic releases |
