# Voice-Calling-Operation-Dashboard

> Live (Cloudflare Workers, free, PC off also works): **https://vc-dashboard.codewithpanda28.workers.dev**


Self-serve operations dashboard for AI voice-calling scripts.

Client apne script ko khud manage kare — issue batao (text/voice note), call transcript ya
recording do, AI (DeepSeek) surgical fix suggest kare, **Apply** dabao aur change **live**
calling DB (`CallScript`) me chala jaye. Naye script ke liye template choose karo, data
bharo, AI se idea lo, generate karo aur test call/simulate karo. Har client ka apna
Telegram/WhatsApp bot — group me @tag karo, kaam ho jaye.

## Docs (pehle ye padho)

| File | Kya hai |
|---|---|
| [`docs/OPERATIONS_DASHBOARD_SPEC.md`](docs/OPERATIONS_DASHBOARD_SPEC.md) | **Phase 1** — full spec: current system, files, DB schema (`CallScript`, `ScriptVersion`, `OrderCall`, `KnowledgeBook`), AI rules + prompts (surgical edit, data fidelity, 595-line limit, prephraser, analysis scoring), dashboard screens, APIs, data model, acceptance checklist |
| [`docs/OPERATIONS_DASHBOARD_PHASE2_ADDENDUM.md`](docs/OPERATIONS_DASHBOARD_PHASE2_ADDENDUM.md) | **Phase 2** — templates gallery + form fill + passcode-protected template upload + AI idea help; live fetch/update/testing (Test Call, Simulate, Open Voice Calling Dashboard button); responsive PWA web app (no Settings UI); per-client Telegram/WhatsApp bots; full "harness"; acceptance checklist |
| [`PROMPT_FOR_BUILDER_AI.md`](PROMPT_FOR_BUILDER_AI.md) | Ready-to-paste prompt for the builder AI (includes GitHub push workflow) |
| [`templates/`](templates/) | 6 ready school templates — `Fee_Reminder`, `Parent_Feedback`, `Parent_Feedback_Overall`, `Academics_Feedback`, `Admission_Calling`, `Uniform_Reminder` (each: `script.template.md`, `intro.template.md`, `knowledge_base.template.md`, `analysis.template.md`, `client_data.template.md`) — clean, no client data |

## How to work on this repo

```bash
git clone https://github.com/codewithpanda28/Voice-Calling-Operation-Dashboard.git
cd Voice-Calling-Operation-Dashboard
cp .env.example .env      # fill keys locally — NEVER commit .env
```

- **Commit + push to `main` regularly** — har working feature / milestone ke baad.
  "Abhi jitna bhi code ban chuka hai" pehle push karo, phir agla kaam shuru karo.
- Secrets (API keys, DB URLs, passcode, bot tokens) sirf `.env` me — repo me nahi.
- **Client data, scripts, audio, transcripts commit mat karo** (`.gitignore` dekho).
- Phase 1 pehle, phir Phase 2 — Phase 1 ke features break nahi hone chahiye.
- Har change pe checks chalao (line count ≤ 595, variables, banned words, prephraser
  verbatim, JSON valid) aur snapshot banao.

## Env

`.env.example` dekho — `DEEPSEEK_API_KEY`, `LLM_MODEL`, `TEMPLATE_PASSCODE`,
`CALLING_DATABASE_URL`, `CALLING_APP_URL`, `CALLING_API_URL`, `DASH_DATABASE_URL`,
`STT_MODEL`, bot/webhook keys.

## Status

- [x] Phase 1 spec (`docs/OPERATIONS_DASHBOARD_SPEC.md`)
- [x] Phase 2 addendum (`docs/OPERATIONS_DASHBOARD_PHASE2_ADDENDUM.md`)
- [x] Templates (6 school templates — fee, parent feedback, parent feedback overall, academics, admission, uniform)
- [x] School Templates script page (templates gallery + single template form + "Sabhi Scripts ek saath" + preview/copy/download + ZIP)
- [ ] Phase 1 code (dashboard + live DB sync + improve engine)
- [ ] Phase 2 code (templates + AI help + test call + bots + PWA)

## School Templates script page (run instructions)

`templates/` folder hi single source of truth hai — page har request par wahi se templates,
fields aur placeholders padhta hai (koi hardcoded template/placeholder list nahi). Naya template
folder `templates/` me add karo (5 files ke saath), page refresh karo — card apne aap aa jayega.

Zero dependencies (pure Node.js) — koi external DB/API key nahi chahiye. Sab kuch local server par.

```bash
cd Voice-Calling-Operation-Dashboard
npm install
npm run dev          # local dev — http://localhost:4000
# ya production/live jaisa: npm start
```

- **Live service:** `vc-dashboard.service` port **3000** par chalti hai. Local dev ke liye
  `npm run dev` use karo → [http://localhost:4000](http://localhost:4000) (live service se clash nahi).
  Port badalna ho to `PORT=4100 npm run dev`. Agar 3000 hi use karna ho to pehle service band karo:
  `systemctl --user stop vc-dashboard.service`.
- **Port auto-fallback:** agar `PORT` busy hai to `server.js` automatically next free port
  (`port+1` … up to +10) try karta hai aur log me actual URL print karta hai.
- **Templates tab:** koi bhi card click karo → form fields `client_data.template.md` + content ke
  extra placeholders se auto-banate hain → required fields bharo → **"Script Ready karo"**.
- **Sabhi Scripts ek saath tab:** sabhi templates ke unique placeholders ka ek hi form (ek baar
  bharo) → **"Sabhi Scripts banao"** → sabhi templates ki `script.md`, `intro.md`,
  `knowledge_base.md`, `analysis.md` ready.
- Har file ka preview, line count, copy, `.md` download aur **ZIP download** (folder = school name
  ka slug). `[CONFIRM]` / `[CONFIRM 1]` / `[CONFIRM 11]` markers form me nahi aate aur output me
  waise hi rehte hain. Single-curly variables (`{customerName}` etc.) generated files me untouched rehte hain.

Files: `server.js` (HTTP server + API), `lib/templates.js` (scan/parse/generate),
`lib/zip.js` (dependency-free ZIP writer), `public/` (`index.html`, `styles.css`, `app.js`).

### Operator: template add / edit / delete

Gallery me **🔒 Manage Templates** button operator ke liye hai. Passcode server-side
`TEMPLATE_PASSCODE` env var se aata hai (local `.env` me set karo — `.env` gitignored hai,
commit mat karo). Sahi passcode par 45 minute ka HttpOnly session cookie milta hai; uske baad
gallery cards par **Edit** / **Delete** aur **+ Naya Template** controls dikhte hain.
5 galat koshishon par 15 minute ka lock lag jaata hai.

- API: `POST /api/templates/unlock`, `POST /api/templates/logout`, `GET /api/templates/session`,
  `GET /api/templates/:slug/raw`, `POST /api/templates`, `PUT /api/templates/:slug`,
  `DELETE /api/templates/:slug` — mutations ke liye unlocked session zaroori hai.
- Naye template ke liye 5 required `.template.md` files (`script`, `intro`, `knowledge_base`,
  `analysis`, `client_data`) aur optional description (3 short lines) do.
- Public gallery/forms/generate APIs waise hi kaam karte hain; visitors ko edit/delete controls nahi dikhte.

### Saved Scripts + Variables

- Har generation (single template ya All Scripts) server par auto-save hoti hai —
  `data/saved_scripts/` me JSON file (gitignored). **💾 Saved Scripts** tab se list dekho,
  search karo, preview/copy/download ZIP karo ya delete karo. "Script ka naam" optional hai
  (blank chhodo to school name use hota hai).
- Form/result par **Variables** box engine variables (`{customerName}`, `{studentName}`,
  `{DueAmount}` etc.) dikhata hai — ye calling system lead data se auto-fill karta hai,
  user inhe bharata nahi. Har variable copy ho sakta hai.
- APIs: `GET /api/saved-scripts`, `GET /api/saved-scripts/:id`,
  `GET /api/saved-scripts/:id/zip`, `DELETE /api/saved-scripts/:id`.

### Add to Voice Calling (API key flow)

Generated script result (single template aur All Scripts ke har template card) par **Add to Voice Calling**
button hai — hover par tooltip explanation dikhta hai. Click karne par **API Key** modal khulta hai
(`sca_...`); key ThinkAIQ dashboard → API & Docs se banti hai.

- Backend key verify karta hai (`GET /balance`), ThinkAIQ V1 API se script banata hai
  (`POST /scripts`), intro `PUT /scripts/:id` se set karta hai, aur `CALLING_DATABASE_URL`
  wali DB me `knowledge_books` row insert karke `call_scripts.knowledgeBook = {id}` +
  `firstTurnMessage`, `customAnalysisPrompt`, `useCustomAnalysis=true`, `frontendDisplayScript`
  update karta hai. Text content normalize hota hai (CRLF/whitespace cleanup).
- Env: `VOICE_CALLING_API_BASE` (default `https://api.aicalling.shop/api/v1`),
  `CALLING_DATABASE_URL`, optional `CALLING_APP_URL`, `CALLING_USER_ID`, `CALLING_SHOP` —
  `.env.example` dekho; credentials `.env` me local rakho, commit mat karo.
- API key galat ho to modal me "API key galat hai"; API unreachable ho to
  "Voice Calling API se connect nahi hua"; DB update fail ho to script API se ban jaata hai
  aur response me warning aati hai.
