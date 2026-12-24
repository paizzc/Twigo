# Twigo

[中文](README.md) · [Privacy information in Chinese](PRIVACY.md) · [MIT](LICENSE)

Twigo is an independent Microsoft Edge desktop extension for viewing ChatGPT conversations as a tree.

1. Download [Twigo-Edge-1.0.0-beta.2.zip](https://github.com/paizzc/Twigo/raw/main/downloads/Twigo-Edge-1.0.0-beta.2.zip) and extract it into a permanent folder.
2. Open `edge://extensions/`, enable Developer mode and choose Load unpacked. Select the Twigo folder containing manifest.json, or the extension directory in a source checkout.
3. Open a chat at chatgpt.com and click Twigo. Switch to English and try the offline example before connecting. Enable read-only mode in map settings to block sending through Twigo.

Click a node to read, locate or branch. Sending appends a visible marker and question in the same chat. Switching branches also quotes the parent question. Review the final message. Branches share model context. Twigo requires no separate API key. Changes to the ChatGPT interface may interrupt reading or sending. Check the chat before retrying.

Twigo processes chats in memory. Browser-local preferences and layout fingerprints persist. Export notes and cards before leaving. Back up the current layout before updating files in place. Exports may contain private text. Do not share private data in issues.

Use Node.js 24 to run npm test and npm run build. No dependencies are required. This GitHub beta is unaffiliated with OpenAI and Microsoft. Review applicable platform terms before connecting.
