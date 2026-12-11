# Ideas for future versions

Every idea follows the same rules: local only, click-to-run, no bots, no host permissions by default.

## 3.2: Respect other people (recommended next)
- **Honour "no export" settings.**
  - WhatsApp "Advanced chat privacy" and Telegram "Restrict saving content" (protected chats) mean the other side asked for the chat not to be exported.
  - Zurp should detect these and stop, with a clear message, instead of reading around them.
- **"Only my messages" option**, so you can export your side of a group chat.
- **Redact before saving:** hide phone numbers, emails and other people's names (for example "Person 1") with one toggle. Useful for sharing a chat as evidence or feedback.

## Export quality
- **Date range:** export only, say, March–April.
- **Select messages:** tick the messages to keep, skip the rest.
- **Search on the PDF page**, with highlights.
- **Better media:** embed images from export files (Instagram/WhatsApp zips include photos) and show voice notes as "🎤 0:42".
- **Reply threads:** show the quoted message above a reply.
- **Statistics page:** messages per person, busiest days, first and last message.

## More formats
- **.docx (Word)**: generated locally.
- **.json**: structured data for developers.
- **.epub**: read a long chat like a book.
- **Notion / Obsidian Markdown**: Obsidian-friendly .md with front-matter. Notion would need its official API and an OAuth login, so keep it optional.

## More places
- Firefox for Android: needs `gecko_android` and a mobile-friendly PDF flow.
- Edge Add-ons store: the same Chrome zip works; it's free to publish.
- Safari (needs a Mac and the US$99 Apple developer program).
- More export files: Viber backup text, LINE chat .txt export, Microsoft Copilot export, Gemini Takeout (My Activity), Perplexity threads.

## Comfort
- Remember settings: part size, theme, filename pattern.
- Keyboard shortcut (`Alt+Shift+Z`) to start an export.
- Translations: Tamil, Hindi, Spanish… (Chrome i18n `_locales/`).
- Batch export from an export file: all chats at once into a zip.
- An optional, signed "selector config" file, so readers can be fixed without a store update. This is data, not code, so it's allowed; the privacy policy would need to mention it.

## Not planned (against the rules)
- Exporting chats of accounts that aren't yours, or logging in for the user.
- Background or scheduled exports, crawling chat lists, or using Discord/Telegram tokens.
- Uploading chats to any Zurp server.
