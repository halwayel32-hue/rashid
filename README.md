# Rashid / راشد (Google Sheets version)

A products, fees, policies and procedures assistant: customer chat, employee chat, admin portal, calculators, case routing and voice. The web app is one HTML file. n8n runs the conversation and one Google Sheet stores everything.

> Demonstration project. It is not an official KIB service. Policies, the Murabaha rate, users and past conversations are fictional. Product facts, fees and deposit profit rates were read from KIB's public website on 27 December 2026; the profit rates are the ones declared for Q1 2026 and may have changed.

## See it now

The site has two pages:

- `index.html`: the RASHED customer chat in 10 languages. Replies come from the n8n workflow **KIB Wakala deposit rates - AI agent** (webhooks `kib-staff-rates` and `kib-calculator-rates`). Chats and complaints are saved for Admin by the workflow **RASHED save chat to Admin**. Edit this file directly.
- `console.html`: employees, admin and showcase, built from `src/`.

On GitHub Pages: upload this folder to a repository, then **Settings > Pages > Deploy from a branch > main > / (root)**.

## Connect it to n8n

You need n8n 2.x or 3.x over https, a Google account, and Node 18 or newer on the computer where you run the installer.

1. Create an empty Google Sheet. Keep it private.
2. Give n8n access to it. The easy way: create a **Google Sheets OAuth2 API** credential in n8n named exactly `Rashid Google Sheets` and click **Sign in with Google**. If your n8n does not offer that button, use a Google service account:
   - In Google Cloud, create a project, enable the **Google Sheets API**, create a **service account**, and create a JSON key for it.
   - In n8n, create a **Google Service Account API** credential named exactly `Rashid Google Sheets`. Paste the service account email and private key. Turn on **Set up for use in HTTP Request node** and enter the scope `https://www.googleapis.com/auth/spreadsheets`.
   - Share the sheet with the service account email as **Editor**. Then delete the downloaded key file.
3. In n8n, open **Settings > n8n API** and create an API key.
4. In this folder, run `node install.mjs`. It asks for your n8n address, the key and the sheet link, uploads and publishes the workflows, and writes your n8n address into `console.html`. It saves no key in this folder.
5. In n8n, open **Rashid 00_setup_database**. Type an admin password of 12 or more characters in **Settings**, click **Execute workflow**, then clear the password and save.
6. Publish the updated `console.html`, open the site, choose Admin, and sign in as `admin`.

The setup also creates `employee1`, `analyst1`, `editor1` and `auditor1` with the same password. Change or deactivate them on the Users page before anyone else gets access.

### Rules for the sheet

- Do not sort, move or delete rows, or rename tabs or headers. Rashid finds records by row.
- Make changes in the Admin pages, not in the sheet.
- Anyone who can open the sheet can read every chat. Anyone who can edit it can change roles and records.

## Put in the real tariff and policies

Admin > Knowledge and fees. Add a fee with its page and row, or fill in the policy template. An administrator approves each item before Rashid uses it. Tick the LIVE box only for content you checked against the official document.

## Optional AI wording

Without AI, Rashid uses its own rules in five languages. To add OpenAI or Claude:

1. In n8n, create a **Header Auth** credential named `Rashid AI key`. For OpenAI, use the name `Authorization` and the value `Bearer YOUR_KEY`. For Anthropic, use the name `x-api-key` and the value `YOUR_KEY`.
2. Select it in the **AI provider** node of workflow 16 and publish.
3. In Admin > Settings, choose the provider and type the model name.

If the AI changes a number, a reference or a promise, its text is rejected and Rashid's own answer is sent.

## If something fails

| What you see | Check |
|---|---|
| "Couldn't connect" in the chat | `API_BASE` in `console.html` and workflow 01 for employees; the workflow **KIB Wakala deposit rates - AI agent** for customers |
| Works in n8n but not from the site | The n8n address must be https. To limit which sites may call it, set **Allowed Origins** in each Webhook node to your site address |
| Installer says 401 | The API key is wrong or expired |
| A workflow is "NOT published" | Read its message, fix it, run the installer again. Running it again updates the same workflows |
| Setup says to set the password | It is empty or shorter than 11 characters |
| Website check fails | The KIB site refused or could not be read. Add content by hand |
| Voice does not start | Use Chrome or Edge over https and allow the microphone |

## Backup

Make a copy of the Google Sheet (File > Make a copy). Keep the copy private too.

## Files

| Path | What it is |
|---|---|
| `index.html` | RASHED customer chat |
| `console.html` | Employees, admin and showcase (built) |
| `n8n/workflows/` | 19 workflows (built). 18_sheets_store is the only one that touches the sheet |
| `n8n/workflow-manifest.json` | Order, links, addresses and credentials |
| `install.mjs` | Installer |
| `src/`, `build.js` | Sources. After a change, run `node build.js`, then `node install.mjs` |
| `tests/` | `node tests/engine.test.js` and `node tests/sheets.test.js` |
| `docs/` | API, security and limits, test results |
