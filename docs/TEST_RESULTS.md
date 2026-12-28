# Test results, 27 December 2026

| Test | Result |
|---|---|
| Engine (`node tests/engine.test.js`) | 121 of 121 |
| Workflow files in a simulator with a simulated Google Sheet (`node tests/sheets.test.js`) | 50 of 50 |

## Not tested

- A real n8n server with a real Google Sheet
- A real AI provider key, live voice, and reading the KIB website
- Several people using it at once

## Live check, 27 December 2026

Run on a real n8n 3.4.1 with a real Google Sheet, using made-up messages.

- Worked: setup, English and Arabic chat, saved history, calculator, urgent case, refusal of a wrong sign-in and of admin requests without a sign-in.
- Found and fixed: n8n switches off `Object.defineProperty` in Code nodes, which stopped every change to the sheet. The simulator now does the same.
- Found and fixed: requests that overlapped could overwrite each other's new row (1 of 8 chats started in groups of four was lost). Each n8n execution now has its own rows. After the fix, 29 of 29 chats started in groups of five or seven were saved, and four people chatting at once each got a correct, saved reply.
- Limit: Google's quota still allows only about 15 to 30 chat messages a minute in total. This remains a demo, not a system for real customers.
- Not yet checked live: signing in to the staff and admin pages.
