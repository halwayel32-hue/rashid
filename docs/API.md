# API

All addresses are `POST {n8n}/webhook/rashid/...` with JSON. Every reply has `ok`. Errors use `error`: `invalid`, `session_expired`, `signed_out`, `busy`, `rate_limited`, `forbidden`, `login_failed`.

| Address | Send | Get |
|---|---|---|
| `session` | `locale`, `staffToken?` | `sessionToken`, `conversationId`, `audience`, `mode`, `welcome` |
| `chat` | `sessionToken`, `staffToken?`, `messageId`, `message` | The reply below |
| `voice` | Same as `chat` | Same, plus `say` |
| `calculator` | `sessionToken`, `ruleId`, `input {amount, months, salary?, obligations?}`, `seq`, `selected?` | `result`, `rule`, `seq` |
| `extra` | `sessionToken`, `action`: `history`, `feedback`, `task_status`, `event` | Per action |
| `login` | `username`, `password` | `token`, `user` |
| `admin` | `token`, `action`, `args` | Per action |
| `documents` | `token`, `text`, `official` | `version`, or `missing` |

Reply: `messageId, conversationId, reply, detectedLanguage, direction, intent, components[], productCards[], sources[], suggestedReplies[], handoff, wording, mode`.

- Sending the same `messageId` again returns the saved reply and creates nothing new.
- Roles, rates, fees and results sent by the browser are ignored.
- `wording` is `rules`, `ai`, `ai_rejected` or `ai_unavailable`.

## Sending cases to another system

In Admin > Cases, set an https address for a queue. Workflow 14 posts each case with an `Idempotency-Key` header. A case becomes "Delivered" only if your system answers with `{"receiptId": "..."}`. It retries up to 5 times, then moves to review. Add authentication in the **Send to department system** node before you use it.

## Interest rate

Customer conversations where a product was recommended and interest in that same product was stated later, divided by customer conversations with any recommendation. Each conversation counts once. Clicks and thanks do not count.
