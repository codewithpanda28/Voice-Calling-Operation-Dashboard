# OPERATIONS DASHBOARD — PHASE 2 ADDENDUM
## (Templates + Live Testing + Per-Client Bots + Full Harness)

> **Ye alag document hai — `OPERATIONS_DASHBOARD_SPEC.md` (Phase 1) ko isme edit mat karo.**
> Ye Phase 2 ka kaam hai. Jo AI Phase 1 bana chuka hai (dashboard + backend + calling-DB
> connection), usi ke upar ye sab add karna hai. Pehle apna existing code padho, phir ye
> features add karo. Phase 1 ka koi feature break nahi hona chahiye.
>
> Goal (client ke shabdon me): "Mera pura operation ka kaam khatam ho jaye — client khud se
> sab kar sake, bahut zyada easy ho, cost low ya bilkul na ho. LLM DeepSeek. Ek harness banao
> jo dashboard + calling system + Telegram/WhatsApp bot sab ko jod de."

---

# 1. TEMPLATES SYSTEM (existing 3 + future upload)

## 1.1 Abhi kya maujood hai (exact)

Path: `/home/Akash/Desktop/Voice Locally/Client_Script/School_Templates/`

```
School_Templates/
├── README.md
├── Fee_Reminder/         (fee reminder call)
├── Parent_Feedback/      (parents se feedback call)
└── Uniform_Reminder/     (uniform reminder call)
```
Har template folder me **5 files** (exact names):
```
script.template.md          ← main script (placeholders ke saath)
intro.template.md           ← engine intro fields
knowledge_base.template.md  ← facts + [CONFIRM] + NEVER SAY
analysis.template.md        ← post-call analysis prompt
client_data.template.md     ← "Field | Value" table (client sirf ye bharega)
```

`client_data.template.md` example (Fee_Reminder):
```
School ka poora naam | [SCHOOL NAME]
City | [CITY]
Agent ka naam (female) | [AGENT NAME]
Language | Hinglish / Hindi / English
School timings | [SCHOOL TIMINGS]
School address | [SCHOOL ADDRESS]
School phone | [SCHOOL PHONE]
...
## [CONFIRM] (client se poochhna hai)
- Fee due date / last date
- Late fee rule
...
```

**Placeholders (sab templates me common):**
`[SCHOOL NAME]`, `[CITY]`, `[CITY, STATE]`, `[AGENT NAME]`, `[PRINCIPAL NAME]`,
`[SCHOOL TIMINGS]`, `[SCHOOL ADDRESS]`, `[SCHOOL PHONE]`,
`[SCHOOL TIMINGS — spoken]` (Uniform me, shabdon me). `[CONFIRM]` ko **replace nahi** karna —
wo safe marker hai.
(Note: opening line & call length already script me hardcoded hain — client form me
`[OPENING LINE]` / `[CALL LENGTH]` **kabhi mat poochho**.)

## 1.2 Template use karne ka flow (dashboard, client ke liye)

1. **Template Gallery** — cards: Fee Reminder / Parent Feedback / Uniform Reminder.
   (Naye template add honge to gallery me automatically dikhenge.)
2. Template card click → **Form** — `client_data.template.md` ke fields se auto-generated
   form (simple Hinglish labels; Language dropdown; `[CONFIRM]` items alag list me
   "Client se poochhna hai — baad me bharo").
3. Client **sirf values bhare** (school name, city, agent name, timings, address, phone...)
   → **"Banao" button**.
4. Backend **deterministic placeholder replace** kare (LLM par depend na karo replace ke liye):
   `[SCHOOL NAME]` → value etc., across all 5 files. Missing field → `[CONFIRM]` ya
   warning, **invent mat karo**.
5. Output: naya client folder `Client_Script/<New_Folder>/` with
   `script.md`, `intro.md`, `knowledge_base.md`, `analysis.md`, `script_test.md`,
   `intro_test.md`, `.support/call_flow.md`, `.support/client_requirements.md`,
   `.support/client_data.md`.
6. **Preview** (script, intro, KB, analysis, call-flow) → "Run Checks" → **Save**.
7. Optional: turant **Test Call / Simulate** (section 2) aur **Live DB (CallScript) me
   create** karo taaki calling ho sake.
8. Folder naming: ClientName snake_case (client se poochho/auto-suggest).

## 1.3 New Template Upload (passcode protected)

- Template Gallery par ek **"+ Naya Template"** button (sirf tab dikhe/active ho jab
  passcode daala jaye; UI me passcode hint mat likho).
- **Passcode: `[TEMPLATE_PASSCODE]` (value operator ke paas — env `TEMPLATE_PASSCODE` me)** (exact). Server-side verify karo (`POST
  /api/templates/unlock` → short-lived token/cookie). Galat passcode → 403, 5 galat
  try par 15 min lock + audit log. Passcode env me `TEMPLATE_PASSCODE=<secret — operator se lo>`
  (code me hardcode + client-side JS me kabhi nahi).
- Passcode ke baad: **upload form** —
  - Template name (folder slug)
  - 5 files upload (ya ek zip jo 5 files contain kare): `script.template.md`,
    `intro.template.md`, `knowledge_base.template.md`, `analysis.template.md`,
    `client_data.template.md`
  - Optional description / icon
- **Validation:** sab 5 files present; .md only; size limit (e.g. 300KB each); read
  `client_data.template.md` ka Field|Value table → placeholders auto-detect karo; script
  line count ≤ 595; koi hardcoded client data (school name etc.) to nahi — warning.
  `school/education` type detect (simple regex) → template category.
- Save: `Client_Script/School_Templates/<NewTemplate>/` me files → gallery me turant
  dikhe. **Template edit / delete bhi passcode ke baad hi.**
- Audit: `templates_audit(action, template, user, time)`.
- Naye template ka format exactly existing jaisa hoga (5 files) — koi code change nahi
  chahiye jab naya template add ho.

## 1.4 AI Help on Template Page (script idea generator)

Client ko nahi pata hota kaise call flow hona chahiye / kya bolna chahiye / kya sawal
ho sakte hain. Isliye template page par **"AI se madad lo"** box:

- Input: text box **ya 🎤 voice note** (STT faster-whisper) — client apna business / service /
  "kaise call hona chahiye" batata hai. Example: "school me admission ke liye parents ko
  call karni hai, CBSE school hai, nursery se class 9 tak..."
- DeepSeek (same `DEEPSEEK_API_KEY`) ko bhejo → output JSON:
  - `purpose` — call ka maksad (1-2 line)
  - `flow_steps` — step-by-step call flow (greeting, questions, answer-first, closing)
  - `likely_questions` — parent/customer kya poochh sakta hai (10–15) + safe answers
  - `objections` — "abhi nahi", "busy hoon", "fees zyada", "DND" etc. + response
  - `suggested_script_lines` — opening, tone, closing (Hinglish, house rules follow)
  - `suggested_questions_to_ask` — call me client kis customer se kya poochhe
  - `missing_data` — kya data client ke paas ready hona chahiye (fees, dates, address...)
- UI: "AI ka idea dekho" → client padhe → "**Template me lagao**" (fields bharne ka
  suggestion / script draft) ya khud edit kare. **Doc me save karne se pehle client ka
  confirm** lena hai.
- AI rules: house rules follow (Hinglish, no Sir/Ma'am, single curly variables,
  595 line limit, prephraser block verbatim, kuch invented facts nahi — missing data →
  `[CONFIRM]` / safe line). Generic business ke liye example data `[CONFIRM]` ke saath.
- Optional button: **"Pura script draft banao"** → AI selected template ke skeleton ke
  hisaab se draft files generate kare → preview → client edit/approve.
- Cost: DeepSeek cheap; ek call me 2–5k tokens.

---

# 2. LIVE SCRIPT + LIVE UPDATE + LIVE TESTING

## 2.1 Live fetch (stale copy nahi)
- Dashboard scripts **seedha calling DB (`CallScript`) se live fetch** kare
  (Phase 1 ka mapping `script_map` folder ↔ scriptId use karo).
- Header par live status: `● Live · script #1234 · v7 · updated 2 min ago`.
- `GET /api/clients/:id/live-script` → fresh `CallScript` row; page load par poll/refresh.
- File ↔ DB sync status dikhao: "DB newer than file → [Sync from DB]" / "File newer →
  [Apply to DB]". Dono dirty ho to diff dikha ke poochho.

## 2.2 Live update (Apply)
- Apply → snapshot → file write → **`CallScript.update` + `ScriptVersion.create`** →
  engine next call me naya script padhega. (Phase 1 section 13 wahi hai.)
- Optimistic lock: `updatedAt` match; conflict par diff.

## 2.3 Live Testing (buttons on dashboard)

Har client/script ke workspace me **2 buttons**:

### (a) "🎙️ Test Call (Voice)" — asli phone par test call
Existing system me pehle se test-call infra hai (use karo, naya mat banao):
- Calling app (`ThinkAIQ-calling-app/app.js`) me:
  `POST /api/test-call` (requireUserLogin, optionalShopAuth) body `{ order_id }` →
  proxies to Python calling API (`research_worker/test_api.py`):
  `POST /test-call` with `TestCallRequest { order_id: int, telephony?: "aaacloud"|"plivo" }`.
  Ye pura call pipeline chalata hai (call, transcript, analysis, DB write, billing).
  (Calling app me `CALLING_API_URL` env / `https://nonobligatorily-overdepressive-ada.ngrok-free.dev`
  use hota hai — verify current value.)
- Dashboard Test button flow:
  1. Modal: **phone number** (test call kis number par jaye — default client/operator ka),
     test caller name, optional save-as-test-order.
  2. Backend: us phone ke liye ek **test order record** ensure/create kare (OrderRecord,
     client ka mapped shop/user, `scriptId` = live script, dummy item/order — existing
     test-order pattern follow karo; DB se check karo kaise test orders bante hain), phir
     calling test-call API invoke kare (calling app route ya seedha Python `/test-call`).
  3. UI live status: `Ringing → Call chal raha hai… → Transcript aa raha hai… → Done`.
     Poll `OrderCall` (nayi row `callId`/`scriptId` se) 3–5 sec me; transcript + audio
     player + outcome + duration dikhao.
  4. Done → **"Is call ko review karo"** → Prompt B (Call Reviewer) → issues + suggested
     changes → diff → Apply.
  - Cost/credits: real test call me telephony credits lagte hain — modal me chhota note.
  - Error handling: number invalid, no credits, timeout (2–5 min), call failed → clear
    message.

### (b) "💬 Simulate Call (bina phone ke)" — sasta/fast test
- Existing phone-less simulation: `livekit-calling-server/call_simulation/run_sim.py --order-id <id> --turns N`
  (same pipeline: billing/transcript/analysis/DB writes, simulation orchestrator) — ya
  calling app ka built-in **Script Agent / turn-lab** (`/api/script-agent/chat`,
  `script-agent-core.js`; `POST /api/script-agent/chat`) jo conversation simulate karta hai.
- Dashboard se: "Simulate" button → client type kare ya AI customer ban ke sawal poochhe
  (LLM simulated customer, Hinglish) → turn-by-turn transcript + review + fixes.
- Ye almost free hai — default test option yahi rakho; real test call optional.

### (c) "🧭 Voice Calling Dashboard kholo" button
- Dashboard header me ek button → **existing voice calling app direct khul jaye**
  (new tab). URL env `CALLING_APP_URL` (ya jo deployed calling app URL ho; port/route
  calling app team se confirm).
- Client ko do jagah nahi bhatakna — ek click me calling dashboard.

### (d) Auto regression test
- Apply ke baad optional "auto simulate" (1–2 turns) chalao → checks pass + no new issue
  → done. Fail ho to warning dikhao (rollback suggestion).

---

# 3. WEB APP (proper app experience)

- Dashboard ko **responsive web app** banao — phone/tablet/desktop par chale (client
  zyadatar phone hi use karega). Mobile-first layout, big buttons, Hinglish labels.
- **PWA** (installable: manifest + service worker) — client phone ke home screen par
  icon lag jaye; "Add to Home Screen" prompt.
- Public entry: landing/login page → client login → seedha apna dashboard. (Magic link
  ya simple email+password; role-based: client sirf apna, operator sab.)
- **Settings UI HATA DO** — sidebar/menu me "Settings" item **nahi dikhna** (na client na
  operator UI me). LLM key/model, DB URL, passcode, calling URL sab **env/config file**
  se aaye; config change ka zaroorat ho to file edit / hidden admin route only.
- Notification bell (nayi call, issue reply, bot reply), profile/logout.
- Files/audio downloads (script.md copy, zip) — simple buttons.

---

# 4. PER-CLIENT BOTS (Telegram / WhatsApp) — "group me tag karo, kaam ho jaye"

**Requirement:** har client ka **alag bot**. Client ke WhatsApp/Telegram group me koi
issue likhe aur bot ko **@tag** kare → bot us client ke dashboard/script par wahi kaam
kare → result wapas group me de de. (Telegram ya WhatsApp — dono support karo, jahan
easy ho; **Telegram sabse simple + free + zero-cost**: BotFather se per-client bot.)

## 4.1 Model
- Har client ke liye ek bot entry:
```
client_bots(id, client_id, platform['telegram'|'whatsapp'], bot_name, bot_username,
            bot_token_encrypted / wa_number, group_id/chat_id, allowed_user_ids,
            allowed_group_ids, auto_apply (default false → diff bhej ke approve maango),
            active, created_at)
```
- Bot ka access **sirf usi `client_id`** ke scripts/templates/calls tak — koi cross-client
  nahi (DB query me `client_id` hard filter).
- Bot ka **group + user whitelist**: sirf configured group/chat + allowed users ka
  trigger accept karo; DM ya random number → ignore.

## 4.2 Telegram bot (primary / default — free, easy)
- Operator dashboard me "Bot setup": BotFather se bane token paste kare (ya env) +
  group chat id. Ek bot = ek client.
- Webhook: `POST /api/bots/telegram/:clientId/:secret` (Telegram setWebhook) → verify
  secret/token → process.
- Group me message me **`@botusername`** mention ho (ya reply to bot) tabhi kaam karo.
  Simple text commands bhi: `@bot script dikhao`, `@bot status`, `@bot rollback last`.
- Reply same group me (Telegram `sendMessage`), Hinglish me short.

## 4.3 WhatsApp bot (agar client WhatsApp group hi chahe)
- Existing infra use karo: `/home/Akash/Desktop/whatsapp-ai-agent` (FastAPI :8000,
  WAPI backend service `wapi-backend.service`, webhook + `send`/`send-media` endpoints,
  media download) ya WhatsApp Cloud API. Per-client phone/bot number map karo.
- Group message me `@mention`/bot number mention detect karo → us client_id par process →
  reply same group (text ya chhota summary + dashboard link).
- Group events webhook + media download (audio voice note → STT) support karo;
  agar current provider group mentions reliably nahi deta to group watcher approach
  (message text me trigger token e.g. "@SchoolBot ...") — implement jo available ho.

## 4.4 Bot kya-kya kar sakta hai (handlers)
1. **Issue fix:** `@bot <issue text>` → Prompt A (Script Improver) → edits + diff.
   - Agar `auto_apply = false`: group me short reply: "2 lines change mila — [Apply]
     [Cancel]" (dashboard link ya direct reply token). Client "apply" bole → apply
     (snapshot + DB live + ScriptVersion) → "Ho gaya ✅".
   - `auto_apply = true`: seedha apply karke result bhejo (operator ne aise set kiya ho
     to hi).
2. **Voice note:** WhatsApp/Telegram voice/audio → download → faster-whisper STT →
   wahi issue flow.
3. **Transcript paste:** lamba transcript text (just tagged message) → Call Reviewer
   (Prompt B) → problems + suggested fix → reply/report.
4. **Recording/document upload:** audio file → download → STT → review → fix.
5. **Naya data update:** "school ka phone 98765... kar do" → client data update →
   relevant files edit → apply/approve (missing data na ho to `[CONFIRM]`).
6. **Status / script:** `@bot script dikhao` → current live script ka link/summary;
   `@bot status` → last change, last test, last call outcome.
7. **Test:** `@bot test 98XXXXXXXX` → test call trigger (agar operator ne enable kiya ho;
   credits/confirmation warning).
8. **Rollback:** `@bot rollback` → last snapshot/version restore (confirm ke baad).
9. **Template help:** `@bot <business description>` → AI idea/flow/questions (section 4).
10. Har kaam ka **audit log** + bot reply me short outcome + dashboard link.

## 4.5 Bot rules / safety (house rules)
- **Sirf trigger par bolo** — koi mention/handoff na ho to bot chup rahe (group me spam
  nahi).
- **Test karte waqt kisi real client group me koi message mat bhejo** — test group /
  dry-run mode only (house rule: no WhatsApp/message without user's explicit "bhej do").
  Dry-run mode me bot reply sirf log/preview me dikhe.
- No broadcast/bulk messages. Rate-limit per client (e.g. 20 actions/day).
- Sensitive actions (real test call, rollback, template change, data overwrite) →
  confirm step (button/reply "haan").
- Bot token/keys env/encrypted DB me; logs me leak na ho.
- Bot failure → group me "Abhi issue aa raha hai, dashboard pe try karo" + alert to
  operator.

## 4.6 Cost
- Telegram Bot API = **free**; DeepSeek = bahut sasta (few thousand tokens per issue);
  faster-whisper = local free; WhatsApp = existing infra (ya Cloud API free tier).
  Isliye "low ya bilkul na" cost possible hai.

---

# 5. HARNESS (sab kuch jodne wala ek backend)

Ek hi backend service ("Ops Harness") jo ye sab orchestrate kare:

```
                    ┌──────────────────────────────┐
                    │  Dashboard Web App (PWA)     │  client + operator
                    └──────────────┬───────────────┘
       ┌───────────────────────────┼────────────────────────────┐
       │                           │                            │
┌──────▼──────┐            ┌───────▼────────┐          ┌────────▼─────────┐
│ Templates   │            │  Improve /     │          │  Bots            │
│ Gallery +   │            │  Review Engine │          │ Telegram / WA    │
│ Upload(🔒)  │            │ (DeepSeek LLM) │          │ (per client)     │
│ + AI idea   │            └───┬────────┬───┘          └────────┬─────────┘
└──────┬──────┘                │        │                      │
       │               ┌───────▼──┐  ┌──▼──────────┐           │
       │               │ Files    │  │ Calling DB  │◄──────────┘
       │               │ (snapshot│  │ CallScript  │
       │               │  + md)   │  │ OrderCall   │
       │               └──────────┘  │ ScriptVersion│
       │                             │ KnowledgeBook│
       │                             └──────┬───────┘
       │                                    │
       │                          ┌─────────▼──────────┐
       │                          │ Calling APIs        │
       │                          │ /test-call (voice)  │
       │                          │ simulation          │
       │                          │ CALLING_APP_URL     │
       │                          └────────────────────┘
       │
┌──────▼───────────────────────────────────────────────────────────┐
│ Writing/Checks: validates (595, variables, banned words,        │
│ prephraser, JSON) · snapshot · changelog · audit · permissions  │
└──────────────────────────────────────────────────────────────────┘
```

**Unified flow examples:**
- Dashboard issue → engine → diff → apply → CallScript live + ScriptVersion + files +
  audit → bot/dashboard reply.
- Real call (OrderCall new row) → SSE/poll → review → fix suggestion → apply → next
  call better.
- Template + data + AI idea → generate files + live CallScript → test/simulate → live.
- Group me @tag → same engine → reply in group.

**Backend service structure (suggestion):** Node/Express ya FastAPI (ek hi backend —
jo Phase 1 me hai usi me add karo), modules:
`templates/`, `improve/` (LLM+checks+apply), `calling/` (DB + test-call + sim + audio),
`bots/telegram/`, `bots/whatsapp/`, `stt/`, `auth/`, `audit/`.
Config env: `DEEPSEEK_API_KEY`, `LLM_MODEL`, `TEMPLATE_PASSCODE=<secret — operator se lo>`,
`CALLING_APP_URL`, `CALLING_API_URL`, `DATABASE_URL` (calling DB), `DASH_DB_URL`,
`TELEGRAM_WEBHOOK_BASE`, `WHATSAPP_*`.

---

# 6. API (Phase 2 additions)

```
POST /api/templates/unlock              {passcode} → 200 + short token (else 403)
POST /api/templates                     (multipart 5 files/zip, token) → create template
PUT  /api/templates/:name               (token) → edit
DELETE /api/templates/:name             (token) → delete (confirm)
POST /api/templates/:name/ai-idea       {description | audio} → purpose/flow/questions/
                                          objections/suggested lines/missing data
POST /api/templates/:name/generate      {form values, client name} → 5 files + test copies
POST /api/templates/:name/generate-draft {description} → AI full draft files (preview)

GET  /api/clients/:id/live-script       → fresh CallScript row
POST /api/clients/:id/test-call         {phone} → create test order + trigger test call
                                          → {status, order_id, call tracking}
POST /api/clients/:id/simulate          → phone-less simulation → transcript + review
GET  /api/clients/:id/test-status/:ref  → live status + OrderCall/transcript/audio
GET  /api/clients/:id/audio/:callId     → stream audio

GET/POST/PUT /api/bots                  → client_bots CRUD (operator)
POST /api/bots/telegram/:clientId/:secret    → webhook
POST /api/bots/whatsapp/:clientId/:secret    → webhook
POST /api/bots/:clientId/trigger        → internal handler (issue/review/status/test/
                                          rollback/template-idea)
```

---

# 7. DB TABLES (Phase 2 — dashboard DB)

```
templates(name, title, description, folder, files_json, placeholders_json, category,
          created_by, created_at, updated_at)
client_bots(id, client_id, platform, bot_name, bot_username, bot_token_enc,
            wa_number, allowed_groups_json, allowed_users_json, auto_apply, active,
            created_at)
bot_messages(id, client_id, platform, group_id, user_id, text, audio_path, intent,
             result_json, status, created_at)
test_runs(id, client_id, script_id, mode['voice'|'simulate'], phone, order_id,
          ref, status, transcript, audio_url, result_json, created_at)
template_ai_ideas(id, template, input_text, output_json, created_at)
ops_audit(id, actor, action, client_id, detail_json, created_at)
```

---

# 8. TEMPLATE FIELDS → FORM (client sirf data bhare)

Backend `client_data.template.md` ko parse kare (markdown table `Field | Value` rows,
jisme `[PLACEHOLDER]` value ho):
- `[SCHOOL NAME]` → "School ka poora naam" (text input)
- `[CITY]` → "City" (text)
- `[AGENT NAME]` → "Agent ka naam (female)" (text)
- `Language` → dropdown (Hinglish / Hindi / English)
- `[SCHOOL TIMINGS]` → "School ka time (jaise 8:30–2:35)" (text)
- `[SCHOOL ADDRESS]` → "School ka address" (textarea)
- `[SCHOOL PHONE]` → "School ka phone" (phone input)
- `## [CONFIRM]` list → "Ye data client se poochna hai — baad me bharo" (checkbox list;
  apply par `[CONFIRM]`/safe line wahi rahe).
- Koi bhi naya placeholder `[...]` mila jo map me nahi → generic text input
  ("`[XYZ]` ki value") — isliye future templates bina code change ke form bana lenge.
- Form ke saath **"AI se poochho — pura idea / sawal list"** (section 1.4).

---

# 9. ACCEPTANCE CHECKLIST (Phase 2)

- [ ] Template gallery me 3 existing templates dikhte hain; card click → form →
  field bhare → "Banao" → 5 files + test copies + preview (+ live CallScript optional).
- [ ] Template form me opening line / call length nahi poochha jata.
- [ ] Naya template bina passcode upload nahi ho sakta; passcode `[TEMPLATE_PASSCODE]` se upload
  ho ke gallery me aa jata hai; galat passcode 403 + rate limit.
- [ ] Template page par AI help: business/service description (text ya voice) → flow,
  questions, objections, script idea, missing data milta hai.
- [ ] Dashboard script live `CallScript` se fetch hota hai (DB update dikhta hai),
  Apply karte hi DB update + ScriptVersion + file snapshot.
- [ ] "Test Call (Voice)" button: number daalo → call trigger → live status → transcript
  + audio + outcome.
- [ ] "Simulate (bina phone ke)" button kaam kare, transcript + review deta hai.
- [ ] "Voice Calling Dashboard kholo" button existing calling app kholta hai.
- [ ] Settings menu/UI me kahin nahi hai.
- [ ] Web app mobile par theek chalta hai; PWA install hota hai.
- [ ] 2 clients ke 2 alag Telegram bots: client A ke group me @tag → sirf client A ka
  script badle, reply usi group me; client B ko koi access nahi.
- [ ] Bot voice note / transcript / issue text / "rollback" / "status" handle kare;
  bina @tag chup rahe.
- [ ] Bot se apply se pehle snapshot + checks; auto_apply=false par confirm.
- [ ] Dry-run mode hai; test me koi real client group me message nahi jata.
- [ ] Sab actions `ops_audit` me log.
- [ ] Costs: DeepSeek + local STT + Telegram free — bill kam.

---

# 10. RULES (Phase 1 wale sab + ye)

- Phase 1 doc (`OPERATIONS_DASHBOARD_SPEC.md`) ke saare hard rules follow karo —
  surgical edits, snapshot first, no invented data (`[CONFIRM]` + safe line),
  single curly camelCase vars (no `_`), no Sir/Ma'am, Mode A/B/C, prephraser verbatim,
  595-line limit, analysis JSON valid (sentiment/interest/quality_score fields), TTS
  friendly words, no cross-client data.
- **Settings UI nahi** (client/operator dono ko na dikhe).
- **Passcode** sirf server-side; client JS me nahi; wrong attempts limited.
- **Bot** sirf whitelisted group + tag par; no broadcast; no real-group test message
  without permission; har reply me short + link.
- **Test call** pe cost/credits warning; simulation default.
- Koi bhi file delete/rename nahi; template edit bhi passcode ke baad.
- Sab kuch **client ke liye bahut easy**: bade buttons, Hinglish labels, voice input,
  minimum typing.

---

*Phase 1 doc: `Client_Script/OPERATIONS_DASHBOARD_SPEC.md` (isme kuch add nahi kiya gaya).
Ye Phase 2 addendum uske upar ka kaam hai.*
