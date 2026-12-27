# Security and limits

## Roles

Workflow 18 checks the role on every request.

| Page | Employee | Analyst | Knowledge editor | Administrator | Auditor |
|---|---|---|---|---|---|
| Employee chat | Yes | Yes | Yes | Yes | Yes |
| Dashboard | | Yes | Yes | Yes | Yes |
| Conversations and transcripts | | Yes | | Yes | Yes |
| Correct labels, quality review | | Yes | | Yes | |
| Cases | | Yes, edit | | Yes, edit | View |
| Knowledge | | View | Add | Add and approve | View |
| Learning needs | | Yes | | Yes | |
| Audit trail | | | | Yes | Yes |
| Users, settings, routing | | | | Yes | |

## What protects the data

- Passwords are stored as salted PBKDF2-SHA256 hashes. Five wrong attempts lock the account for 15 minutes. Sign-in lasts 8 hours.
- Card numbers, OTPs, PINs, passwords and civil IDs are removed in the browser and again before storage.
- Internal documents are filtered in workflow 18 before retrieval, and answers from them never go to an AI provider.
- A contact request needs consent and a phone number, or it is refused.

## Weaker than a real database

- Anyone with access to the sheet bypasses every role. Viewers see all chats, contact details and password hashes. Editors can change anything, including the audit trail.
- There are no locks. Two requests at the same instant can both pass a check that should allow only one.
- New rows are spread out, so the tabs contain blank rows. That is deliberate: requests that arrive together each get their own rows. Do not remove the blank rows.
- Google allows about 60 reads and 60 writes a minute for one account. One chat message uses 2 of each. Above that, replies slow down or fail.
- Every request reads whole tabs, so it slows down as history grows. Set a retention period in Admin > Settings.
- Use made-up data only. Real customers need a real database.

## Before real customers use it

1. KIB approval from Information Security and Compliance, including where data is hosted.
2. The official tariff, policies, financing method, brand files and urgent contact number.
3. Bank sign-in (OIDC). This version uses its own usernames and passwords.
4. A limit on requests per visitor at your reverse proxy. The app limits per conversation and in total, not per visitor.
5. Each webhook's Allowed Origins set to your site address.
6. A retention period in Admin > Settings.

## Not included

- OpenAI realtime voice (`gpt-live-1.2`). Voice uses the browser's speech service, which may send audio to the browser's vendor. Interrupt Rashid with the Stop speaking button.
- Vector search. Retrieval uses aliases and keywords.
- Automatic reading of the tariff PDF. Fees are entered with page and row, then approved. Tiered fees work in calculations but have no entry form yet.
- Automatic updates from the KIB site. It detects page changes and lists them for review.
- Built-in CRM, complaints or HR connections, and status callbacks from them.
- Hindi, Urdu and Filipino product details appear in English. Have native speakers review those three languages.
- Message labels use word lists. Review them before relying on the numbers.
