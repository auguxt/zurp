# Changelog

Write the notes for each version here before tagging. The release workflow copies the matching section into the GitHub Release and the Firefox "release notes".

## 3.1.0
- WhatsApp Web: exports now show day dividers ("Monday, 1 January 2024"), worked out from WhatsApp's own message stamps (day/month order is detected for the whole chat).
- Day dividers no longer repeat after photos or stickers that have no timestamp.
- Popup: new "Report a problem" link (opens the GitHub issues page).
- Safer rendering: all HTML now goes through DOMPurify 3.5.1; sender names are always escaped.
- Firefox build (Firefox 140+), plus automatic releases to Firefox Add-ons and the Chrome Web Store from GitHub tags.

## 3.0.0
- Works on almost any chat page: Smart mode finds the message list by itself; Pick mode lets you click one message.
- 19 AI sites and 13 chat apps (WhatsApp Web, Telegram, Discord, Slack, Instagram, Messenger and more).
- Opens official export files from 14 services (WhatsApp, Instagram, Messenger, Google Chat, X, LinkedIn, Discord, Snapchat, Teams, Slack, ChatGPT, Claude, DeepSeek, Telegram).
- New minimal design, light and dark.
- No host permissions: Zurp only reads a tab after you click it there.
