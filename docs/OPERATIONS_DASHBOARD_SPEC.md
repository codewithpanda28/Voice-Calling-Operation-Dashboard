# OPERATIONS DASHBOARD — FULL HANDOVER SPEC
## (Self-serve script operations for clients — "client khud se script improve kar saku")

> **Kisko diya ja raha hai:** ye document doosre AI / developer ko poora context dene ke liye hai
> jo ye dashboard + backend banana hai.
> **Stack:** LLM = DeepSeek (OpenAI-compatible API, model configurable; default `deepseek-chat`
> ya `deepseek-v4.1-flash` jaisa jo available ho). STT = local `faster-whisper` (already machine par hai).
> **Creator ne kaha hai:** "operation ka part easy karna hai — dashboard banao, template ho taki
> client khud se kar sake." Ye document uska complete spec + data + rules hai.

---

# 0. ONE-PARAGRAPH SUMMARY (pehle ye padh lo)

Hum **AI calling scripts** banate hain India ke schools/clinics/businesses ke liye (outbound
calls: fee reminder, parent feedback, admission calling, uniform reminder, etc.).
Har client ka data `Client_Script/<ClientName>/` folder me hota hai — 4-6 markdown files
(`script.md`, `intro.md`, `knowledge_base.md`, `analysis.md`, `.support/call_flow.md`,
`.support/client_requirements.md`). Client ke chhote-chhote issues aate rehte hain ("ye line
galat hai", "call me loop ho raha hai", "naya data add karo", "transcript dekho ye problem
aa rahi hai"). Abhi har change manually AI se karwana padta hai — aur kabhi ek issue fix karte
me poora script kharab ho jata hai (3 naye issue aa jate hain).

**Solution:** ek **self-serve Operations Dashboard** jisme client (aur hum) ye kar sakein:
1. Script / intro / knowledge base / analysis prompt / call flow **dekh sakein, edit kar sakein**.
2. Apna issue likhe ya **voice note record kare**, ya **call transcript paste kare**, ya
   **call recording upload kare** → AI use samjhe → **surgical change suggest kare** (diff
   ke saath) → **"Apply" button** dabate hi change script me lag jaye (auto snapshot +
   checks ke baad).
3. Naya script chahiye to **template choose karo → school data bharo / bol do** → poora
   5-file script generate ho jaye, preview dekhe, apply kare.
4. **Call flow preview** ho (steps, sawal, branches, RUKO points) — visual.
5. Galat change ho jaye to **1-click rollback** (har change ka snapshot).

**Sabse important:** client ka data kabhi galat na ho, script pehle se accha tha waisa hi
rahe — isliye **HARD RULES** (section 6) LLM prompt me aur post-checks me lagana zaroori hai.

---

# 1. CURRENT SETUP (kya-kya already hai — accurate paths)

## 1.1 Workspace
```
/home/Akash/Desktop/Voice Locally/
├── Client_Script/                ← SAARA script content yahan
├── Website/                      ← ThinkAIQ website (marketing site — is project se related nahi)
├── _release/engine/              ← (purana/khali) 
└── _LAB/                         ← experiments
```

**Engine / calling server (asli):**
```
/home/Akash/Desktop/System/Voice Calling/
├── livekit-calling-server/       ← calling backend (Python)
└── ThinkAIQ-calling-app/         ← calling app frontend
```
Calling DB me script fields: `content` (script), `voiceId`, `initialGreeting`,
`prePhrase`, `prePhraseArray` (intros, prephrases). Script content DB/engine me save hota hai.
(Paseo CLI: `/opt/Paseo/resources/bin/paseo` — agents manage karne ke liye.)

## 1.2 Client_Script folder structure (har client ke liye)

```
Client_Script/
├── README.md
├── AGENTS.md                     ← HARD RULES (section 6 me copy hai)
├── _TEMPLATE/                    ← master templates, QA checklist, forms, docx templates
│   ├── 00_MASTER_TEMPLATE.md
│   ├── 01_CLIENT_INTAKE.md
│   ├── 02_SCRIPT_QA_CHECKLIST.md
│   ├── 03_EDIT_PROTOCOL.md
│   ├── 05_ANALYSIS_PROMPT_TEMPLATE.md
│   ├── 07_TRANSCRIPT_IMPROVEMENT.md
│   └── ... (docx: PARENT_FEEDBACK_SCRIPT_TEMPLATE, RR_PATEL_VISA_* etc.)
├── School_Templates/             ← copy-paste templates for naye school
│   ├── README.md                 ← how-to + placeholders + rules
│   ├── Fee_Reminder/             ← script.template.md, intro.template.md,
│   │                               knowledge_base.template.md, analysis.template.md,
│   │                               client_data.template.md
│   ├── Parent_Feedback/          ← same 5 files
│   └── Uniform_Reminder/         ← same 5 files
│
├── <School/Client folder>/       ← e.g. Example_Client_Admission_AI_Calling/
│   ├── script.md                 ← MAIN script (<= 595 lines)
│   ├── intro.md                  ← engine fields: initialGreeting, firstTurn, stopRule,
│   │                               audioRepeatLine, silenceRepeatGreeting, variableFallback,
│   │                               branch replies table, sample call, test checklist
│   ├── knowledge_base.md         ← facts + client-given questions + [CONFIRM] + NEVER SAY
│   ├── analysis.md               ← post-call analysis prompt (LLM se JSON output)
│   ├── script_test.md            ← script with sample values filled (Rakesh/Aarav/...)
│   ├── intro_test.md             ← intro_test with sample values
│   └── .support/
│       ├── call_flow.md          ← flow map, turn-by-turn, coverage, sample call, edit sheet
│       ├── client_requirements.md ← client ka verbatim data/source
│       └── script_before_*.md    ← snapshots / backups (before each edit)
│
└── ThinkAIQ Template/            ← MASTER_TEMPLATE.md + check_script.py (validator)
```

## 1.3 Existing client folders

> (Private — client folders/scripts operator machine par rehte hain, public repo me nahi.)


## 1.4 Engine me variables kaunse substitute hote hain (VERIFIED)
```
{customerName}   -> haan
{customerPhone}  -> NAHI (engine substitute nahi karta — isliye bolna/confirm mat karwao)
{productName}    -> haan
{orderAmount}    -> haan
{orderNumber}    -> haan
{orderTotal}     -> haan
{city}           -> haan
{address}        -> haan
{order_date}, {order_id}, {repeat_order_dates}, {repeat_order_count} -> haan (service scripts)
```
School scripts me mainly: `{customerName}` (parent), `{studentName}`, `{studentClass}`,
`{customerPhone}` (never spoken), fee script me `{DueAmount}`.
**Rule:** single curly only `{name}`, **camelCase** — underscore `_` allowed nahi (user rule).

---

# 2. PROBLEM STATEMENT (design ka aadhaar)

1. **Har chhota change = manual AI call.** Client bolta hai "ye line change karo", "naya data
   add karo", "result wala hatao", "call me problem aa rahi hai" — hum AI se edit karwate hain.
2. **Regression:** ek issue fix karte waqt poora script kharab ho jata hai — 3 naye issue
   paida ho jate hain. Example: client ne kaha "result ki baat chhod do", humne over-edit kar
   diya (ASR map/topics bhi hata diye) → script break. Another: transcript me parent ne
   "Class 9 seat?" poochha → AI loop karke wahi line repeat karta raha.
3. **Client khud nahi karta** kyunki bahut text likhna padta hai / writing me dikkat hoti hai.
   Isliye **voice recording / transcript / simple buttons** chahiye.
4. **Bugs jo real calls me milte hain** (design me handle karo):
   - repeated questions / loop ("aap kis class?", dobara-dobara same sawal)
   - sawal poochha par agent ne jawab nahi diya, script padhta raha
   - closed call me galat line ("maine enquiry nahi ki" → turant close, jabki parent bataiye bola)
   - TTS pronunciation (STEAM → "S-T-E-A-M" letter by letter; "area" → "एरिया"; "Patna" → "पटना")
   - "Sir/Ma'am" galti se bolna (banned)
   - "AI hoon" bolna jab Mode B chahiye
   - invented fees/dates/names/address (KB me na ho)
   - over-edit se script ka structure/analysis/ASR toot jana
   - closing "Thank you..." baar-baar repeat hona
   - male verbs ("call kiya hai" → "call ki hai")
   - intro/firstTurn ek saath bolna jab rukna tha
   - repeating whole intro after interruption

---

# 3. KYA BANANA HAI (product requirements)

## 3.1 Product = "Operations Dashboard" (web app)

**Users:**
- **Operator (admin/owner — Akash/hum):** saare clients, template manager, approvals, LLM settings.
- **Client (school/company):** sirf apne school ke scripts, simple UI, voice/text issue,
  transcript/recording upload, "Apply" par change (ya request → operator approve).

**Two modes (role-based):**
- `client` = simplified view: 3 bade buttons (Issue batao / Recording-Transcript do / Naya script banao)
- `operator` = full control (files, templates, snapshots, approval, logs)

## 3.2 Screens / Modules

### A. Home / Clients
- Cards: Client name, scripts count, last updated, pending issues, quality score (last analysis).
- "+ New Client / New Script" button.
- Search.

### B. Script Workspace (client detail page)
Tabs:
1. **Script** (`script.md`) — markdown rendered + line numbers; edit/improve box; line count
   meter (`295/595` green, `>590` yellow, `>595` red); "Run Checks" button.
2. **Intro** (`intro.md`) — engine fields shown as cards: initialGreeting, firstTurn,
   stopRule, audioRepeatLine, silenceRepeatGreeting, variableFallback; branch table.
3. **Knowledge Base** (`knowledge_base.md`) — facts, client-given questions, [CONFIRM], NEVER SAY.
4. **Analysis** (`analysis.md`) — JSON schema, valid example, scoring.
5. **Call Flow** (`.support/call_flow.md` + auto flow preview — section 3.3).
6. **Client Data** (`.support/client_requirements.md`) — verbatim client input.
7. **History** — snapshots list, diff, restore.
8. **Issues / Change log** — pending + applied changes.

**Right sidebar — "Improve" panel (main feature):**
- Textarea: "Kya issue hai? / kya change karna hai?" (client apne shabdon me)
- **Voice note 🎤** — record karo (15–90 sec), auto transcribe (STT) → textarea bhar jati hai.
- **Paste transcript** tab.
- **Upload recording** tab (audio file) → STT → transcript text.
- Button: **"Improve script"** → AI suggestions aate hain (ensure: sirf issue-related
  changes, protected blocks safe) → **diff view** (old vs new lines, red/green) →
  **"Apply"** / "Ask operator" / "Cancel".
- "Quick chips": `Line galat hai`, `Call me loop ho raha hai`, `Sawal ka jawab nahi de raha`,
  `Naya data add karo`, `Pronunciation galat`, `Tone change`, `Sir/Ma'am/AI bol raha hai`.

### C. Transcript / Recording Pipeline (two entry points)
1. **Paste transcript** (client call ka transcript text)
2. **Upload recording** (mp3/wav/m4a) → STT (faster-whisper) → transcript editable → aage same.

Flow:
```
transcript (paste/upload/STT)
   → auto-detect client script (manual select)
   → AI "Call Reviewer" (analysis prompt ya dedicated reviewer):
       * kya-kya problem hui? (garbled lines, repeated loops, unanswered questions,
         banned words, missed answers, closing repeat, male verbs, TTS issues)
       * har problem ka evidence (transcript se quote)
       * suggested script changes (exact old line → new line)
       * severity (critical/minor)
   → diff preview per change
   → Apply selected changes  (snapshot + checks)
```
- Audio upload me: file storage (local disk), transcription job queue, progress bar,
  language auto-detect (hi/en/gu), timestamped segments optional.
- Store transcript + analysis per client: `Client_Script/<Client>/.support/transcripts/<date>_<source>.md`.

### D. New Script Wizard
1. **Template choose**: Fee Reminder / Parent Feedback / Uniform Reminder / Admission Calling /
   Academics Feedback / Custom (blank).
2. **Client data form** — template ke `client_data.template.md` ke hisaab se fields
   (school name, city, address, phone, timings, principal, agent name, language,
   opening line, call length...). Har field ka placeholder batana ho.
   *Features:* previous values yaad rakhna (same school), "School details ek baar bharo →
   sab scripts me apply" (bulk).
3. **Voice / text description**: "naya script kaise chalna chahiye" — client record kare ya
   likhe → STT → LLM use structured brief me convert kare (flow, questions, rules).
4. **Generate**: LLM + template se 5 files banaye: `script.md`, `intro.md`,
   `knowledge_base.md`, `analysis.md`, `.support/call_flow.md` + `client_requirements.md` +
   test copies.
5. **Preview** — tabs (script, intro, KB, analysis, call flow preview); "Run Checks";
6. **Live preview (optional)**: TTS se opening / first turn suna do (browser audio).
7. **Approve → Save**: naya folder `Client_Script/<Name>/` me save; history me entry.

### E. Call Flow Preview (visual)
- Auto-parse `script.md` / `.support/call_flow.md` ke steps → flowchart:
  `STEP 1 → branches → STEP 2 → ...`; har box me step title + pehla sawal; branches arrows;
  "RUKO" pause points badge.
- Zig-zag branches for ANSWER FIRST / OBJECTIONS (optional).
- Purpose: client ko dikhe "call kaise chalega" (knowledge base + call flow preview).

### F. Templates Manager (operator)
- `School_Templates/*` list; template preview; edit; **"Create template from existing script"**
  (client data → placeholders automatically: `[SCHOOL NAME]`, `[AGENT NAME]`, `[CITY]`,
  `[CITY, STATE]`, `[PRINCIPAL NAME]`, `[SCHOOL TIMINGS]`, `[SCHOOL ADDRESS]`,
  `[SCHOOL PHONE]`).
- `_TEMPLATE/*` docs download/view.

### G. History / Versioning
- Har apply par snapshot: `.support/snapshots/<file>_<YYYYMMDD_HHMMSS>_<reason>.md`
  (ya `.support/script_before_<issue>.md`), aur ek `changelog.json` me entry:
  `{time, user, issue, files_changed, lines_added, lines_removed, checks, snapshot_path}`.
- UI: timeline; "View diff"; "Restore this version".
- **Undo last change** button (restore snapshot).
- Never delete any original/client data — sirf snapshots.

### H. Checks / QA panel
"Run Checks" button — automated validators run hote hain (section 6.3), result list:
- line count ≤ 595 (target 590)
- variable syntax valid (single curly, camelCase, no underscore, no `{{ }}`)
- banned words in spoken lines (Sir/Ma'am/Madam, "Main AI hoon" in Mode B etc.)
- REQUIRED sections present (PREPHRASER block verbatim, IDENTITY, ADDRESS, NEVER SAY, etc.)
- `[CONFIRM]` still present where needed
- analysis.md JSON example valid
- no leftover `[SCHOOL NAME]` / placeholders in final client script
- exact question list present w/o paraphrasing (for feedback scripts)
- (warning) lines >200 chars for TTS readability

### I. Analytics (nice-to-have, v2)
- Har analyzed call ka JSON (outcome, sentiment, interest, quality_score) DB me save → charts
  (sentiment trend, outcome mix, interest score, top objections).
- "Har hafte ka report".

### J. Settings
- LLM keys (DeepSeek API), model name, temperature (low: 0.1–0.2), max tokens.
- Language default (Hinglish; mirror rule).
- Auto-approve toggle (client apply → seedha lag jaye; ya operator approval).
- STT model path.
- Backup/export all files (zip).
- Auth (simple username/password or magic link; roles).

---

# 4. WORKFLOW (detail me — developer isi order me banaye)

## 4.1 "Client issue → script fix" (sabse important flow)
1. Client workspace kholta hai → "Improve" panel.
2. Issue likhta/hawa bolta hai (voice → STT) ya transcript/recording deta hai.
   Example: "admission wale script me jab parent number source poochhe to ab bole
   'aapne Instagram/Facebook pe enquiry ki thi'" ya "call pe parent class 9 seat poochh raha
   hai, bot loop kar raha hai".
3. **Frontend** POST `/api/improve` → `{client, script, issue, transcript?}`.
4. **Backend AI (DeepSeek)** ko prompt (section 6.2) + current files + client data + rules
   milte hain. Output **strict JSON**:
```json
{
  "issue_understanding": "one line",
  "target_files": ["script.md"],
  "edits": [
    {
      "file": "script.md",
      "old_text": "exact existing text",
      "new_text": "replacement text",
      "reason": "why (issue link)",
      "risk": "low|medium|high"
    }
  ],
  "new_content_preview": null,
  "checks_expected": {"line_count": 310},
  "notes": "..."
}
```
5. **Backend** validate: `old_text` file me exactly mile (one match), apply karke diff banao,
   checks chalao (line count ≤595, banned words etc.). Agar fail ho to revert + error.
6. **Frontend** diff view dikhata hai (add/remove highlight) + checks result + "Apply".
7. **Apply** → backend:
   - snapshot save (before change)
   - files write
   - changelog entry
   - re-run checks & store result
   - (agar auto-approve off hai) → status `pending_approval` for operator
8. Success message: "Apply ho gaya — 2 lines change hui, 310 lines".

**Hard requirements for edits:**
- Sirf issue-related changes — file ke unrelated lines ki diff **zero** ho. Backend
  enforce kare: edit ke baad unified diff me sirf `edits` se aaye changes hon.
- Kabhi file delete/rename nahi; naya file create only wizard me.
- Agar AI ko naya data chahiye jo client ne nahi diya → change me `[CONFIRM]` + safe line
  likhe (invent na kare).

## 4.2 Transcript paste / Recording upload flow
Same as above, plus **Call Reviewer** stage:
- input: transcript + current script + KB + analysis prompt.
- output:
```json
{
  "call_summary": "...",
  "problems": [
    {"type": "loop|unanswered|wrong_answer|banned_word|tts|tone|repetition|other",
     "evidence": "verbatim quote",
     "what_went_wrong": "...",
     "script_fix_needed": true}
  ],
  "script_edits": [ ... same edit format ... ],
  "analysis": { ... optional call analysis JSON ... }
}
```
- UI: "Call me kya-kya problem hui" list (red/yellow), "Suggested fix" → diff → apply.
- Recording upload: `POST /api/transcribe` (multipart) → `faster-whisper`
  (`WhisperModel("large-v3" or "medium")`, `language=None` auto) → segments → merge text.
  Save audio path + transcript `.md` under `.support/transcripts/`.
  Transcription me timeouts/queue; progress status endpoint (`GET /api/jobs/:id`).
- Transcript format: STT me `['...']` jaisa **actual transcript** dikhta hai (customer vs
  agent turns mix ho sakte hain; label optional). Reviewer me line-level evidence kisi bhi
  verbatim phrase se ho.

## 4.3 New Script flow (template → fill → generate → preview → apply)
1. Template pick (`School_Templates/<Type>/`).
2. Form → `client_data.template.md` fill (UI form fields).
3. Generate: template files me placeholders replace (`[SCHOOL NAME]`, `[AGENT NAME]`,
   `[CITY]`, `[CITY, STATE]`, `[PRINCIPAL NAME]`, `[SCHOOL TIMINGS]`, `[SCHOOL ADDRESS]`,
   `[SCHOOL PHONE]`, `[CALL LENGTH]`, `[OPENING LINE]`) — deterministic replace.
   Phir LLM (optional) user ke description ke hisaab se questions/rules customize kare
   (client-given questions verbatim me rakhe).
4. "Run Checks" + preview + approve → folder save.
5. Checklist before save: no leftover placeholder, no `[CONFIRM]` typed error, line count.

## 4.4 Bulk school update
Client bole "school ka address/timing/principal badla" → ek form (school-level) → sabhi
scripts of that school me **sirf wahi fact** replace ho (surgical per occurrence) → diff →
apply. (Ye alag `school_profile.md` maintain kare.)

---

# 5. DATA MODEL (files + DB)

> **IMPORTANT:** Calling engine live script **calling DB (`CallScript`)** se padhta hai.
> Markdown files review/edit copy hain. Apply par dono sync hote hain — poora detail **section 13** me.

## 5.1 Filesystem (documentation/edit copy — live copy calling DB me hai, section 13 dekho)
```
Client_Script/
  <ClientFolder>/
    script.md
    intro.md
    knowledge_base.md
    analysis.md
    script_test.md
    intro_test.md
    .support/
      call_flow.md
      client_requirements.md
      transcripts/
        2026-12-18_<name>.md
      snapshots/
        script_YYYYMMDD_HHMMSS_<slug>.md
      changelog.jsonl
    metadata.json     (recommended: client info, school profile, aliases)
```
`metadata.json` example:
```json
{
  "client_id": "example_admission",
  "display_name": "Example Public School",
  "folder": "Example_Client_Admission_AI_Calling",
  "script_type": "admission_ai_calling",
  "language": "Hinglish",
  "agent_name": "Agent",
  "identity_mode": "B",
  "address_rule": "ji",
  "school": {
    "name": "Example Public School",
    "city": "पटना",
    "address": "[School Address]",
    "principal": "[Principal]",
    "timings": "8:30–2:35",
    "phone": null,
    "admission_contact": ["[CLIENT_PHONE_1]", "[CLIENT_PHONE_2]"]
  },
  "audio": {"voice_id": null},
  "analysis": {"has_scoring": true, "sentiment": true, "interest": true}
}
```

## 5.2 DB tables (SQLite/Postgres — simple)
- `clients(id, slug, display_name, folder, school_json, created_at)`
- `scripts(id, client_id, folder, files_json)` (files mostly file-system; DB me metadata)
- `issues(id, client_id, script_id, text, source ['text','voice','transcript','recording'], audio_path, transcript_path, status, created_at, created_by)`
- `edits(id, issue_id, file, old_text, new_text, reason, diff_json, status ['draft','pending','applied','rejected','rolled_back'], applied_at, snapshot_path)`
- `snapshots(id, client_id, file, path, reason, lines_count, created_at)`
- `transcripts(id, client_id, source, audio_path, text, stt_model, duration_sec, created_at)`
- `analyses(id, client_id, transcript_id, json_result, outcome, sentiment, interest, quality_score, created_at)`
- `templates(id, name, folder, files_json, placeholders_json, updated_at)`
- `audit_log(id, user_id, action, client_id, detail_json, created_at)`
- `users(id, email, password_hash, role ['operator','client'], client_id nullable)`

## 5.3 Conventions
- Snapshot naming: `.support/snapshots/<file>_<YYYYMMDD_HHMMSS>_<slug>.md`
  (slug = issue ka short 2-4 word).
- Changelog: `.support/changelog.jsonl`, ek line per apply:
  `{"time":"...","user":"client/operator","issue":"...","files":["script.md"],"added":2,"removed":1,"snapshot":"...","checks":"ok"}`
- File write atomic (tmp file → rename).
- Original `client_requirements.md` kabhi edit na ho (verbatim client data).

---

# 6. AI RULES + PROMPTS (ye sabse critical — implement exactly)

## 6.1 NON-NEGOTIABLE RULES (LLM prompt me + UI warnings + post-checks)

### A. Edit discipline (regression se bachne ke liye)
1. **SURGICAL EDIT ONLY** — sirf issue se judi lines change karo. Baaki script ek byte bhi na badle.
2. **SNAPSHOT first** — har apply se pehle backup (backend khud kare).
3. **NEVER REWRITE/REFORMAT** poora file; **NEVER DELETE** sections/content unless issue karta ho.
4. **Minimum diff** — same meaning, same style, same language (Hinglish) me.
5. **Preserve verbatim blocks**: `## PREPHRASER HANDLING` ka pura block, client-given
   question lines, client-approved lines, `[CONFIRM]` lines, `NEVER SAY` rules — inhe bina
   issue ke na badlo.
6. Issue fix ke baad **diff check** — agar unrelated lines me change aaya to reject.
7. `script.md` line limit: **≤ 595** (target 590). Compress blank lines / merge short
   lines, content delete nahi.
8. Same fix ko 2+ jagah barabar karo (e.g., brand new number add kiya to header, ANSWER
   FIRST, KB, call_flow sab jagah consistent — par sirf relevant jagah).

### B. Data fidelity (client data)
1. Sirf client-given data (client_requirements / KB) — **naya data apne se nahi**.
2. Missing → `[CONFIRM]` + safe line (e.g., "School office bata degi." / "Hamari team
   aapse contact karegi.") — invent mat karo.
3. Numbers, fee, dates, names, phones, addresses **kabhi guess nahi**.
4. Client ne jo mana kiya (`NEVER SAY` / banned list): fee discount, admission pakka/seat
   confirm, exam/result date apne man se, "Main AI hoon" (jab Mode B), Sir/Ma'am (house rule).
5. Existing data ko badalna sirf tab jab client bole / update de.

### C. Script house style (sab scripts me)
1. **Variables:** single curly `{customerName}`, `{studentName}`, `{studentClass}`,
   `{customerPhone}` (never spoken), etc. camelCase, underscore `_` **banned**;
   `{{ }}` banned.
2. **Address:** "Sir/Ma'am/Madam" **0 baar** — sirf "ji" ya bina address.
3. **Identity modes:**
   - Mode A (AI disclose): "Main AI Immigration Assistant..." (jab client bole)
   - Mode B (default school): "Main <school> team se baat kar rahi hoon." AI/robot/assistant/
     caller/bot **kabhi nahi**.
   - C: jo client de.
4. **Language:** Hinglish default; "customer English / Hindi / Gujarati bole to usi bhasha
   me jawab do" (one-line mirror rule). Agli language me alag script nahi.
5. **Tone:** female verbs (Agent/Puja/Riya), ek turn me **ek hi sawal** + 1–2 chhote
   vakya → **RUKO**; prephraser ke baad acknowledgement nahi ("Achha/Bilkul/Theek hai/Ji/Sure").
6. **ONE QUESTION PER TURN** + RUKO; answer first (parent ka sawal pehle answer, phir agla sawal).
7. **PREPHRASER block verbatim** har script me:
```
## PREPHRASER HANDLING (IMPORTANT)

Your calling system has an automatic prephraser that speaks a short conversational phrase before your response.

**STRICT RULES:**
- Never start your response with an acknowledgement or reaction to the customer's previous statement.
- Assume the prephraser has already handled the acknowledgement.
- Directly continue with the actual response, answer, explanation, or next relevant question.
- Do not repeat, rephrase, or generate another acknowledgement.
- Avoid openings such as "Achha", "Bilkul", "Samajh gaya/gayi", "Theek hai", "Ji", "Sure", "I understand", etc.
- Start naturally from the actual point you need to communicate.
- This rule applies to every turn, not just the opening.
```
8. **TTS-friendly spoken lines:** numbers shabdon me (₹ digits nahi; dates words me),
   Devanagari where TTS English galat bole (e.g., स्टीम, एरिया, पटना), abbreviation letter-by-letter
   avoid (STEAM → स्टीम; CCTV → "CCTV" needs check).
9. **NEVER SAY list** har script me; **`[CONFIRM]`** table; **`AUDIT: lines=...`** last line
   maintain kare.
10. **Objective vs answers:** feedback scripts me 7 questions client ke exact shabdon me;
    calling scripts me steps client flow ke exact steps.
11. **`intro.md` engine fields:** `initialGreeting`, `firstTurn`, `stopRule`,
    `audioRepeatLine`, `silenceRepeatGreeting`, `variableFallback`, branches, sample,
    checklist. Greeting aur firstTurn **ek saath nahi** — `stopRule` clear likho:
    "(greeting) → RUKO → customer bole → firstTurn → RUKO". (Jab client chahe "greeting"
    intro hi ho to usme enquiry/context line rakhna allowed hai — par intro ke baad RUKO.)
12. **Analysis prompt** (`analysis.md`) me hamesha: outcome categories (exact strings),
    success_outcome SUCCESS/PARTIAL/FAIL, success_criteria, `customer_sentiment`
    (positive/neutral/negative/angry) + `sentiment_evidence` + `sentiment_reason`,
    `customer_interest` (interested/not_interested/unclear/wrong_person) + rule that
    interested call kabhi "not interested" na dikhe, `quality_score` 0–100 +
    `quality_breakdown` 5 parts × 20 + `quality_grade` A–F (sum = score; hard violation →
    ≤50), violations[], call_summary, next_step, valid JSON example. JSON example valid ho.
13. **Do not run/print WhatsApp messages** — (house rule; unrelated to dashboard but never
    build auto-send).
14. **No cross-client data** — dusre client ka data kabhi mat milao.
15. **Files names:** `script.md`, `intro.md`, `knowledge_base.md`, `analysis.md`,
    `script_test.md`, `intro_test.md`, `.support/call_flow.md`,
    `.support/client_requirements.md`. `script_test`/`intro_test` = sample values
    (Rakesh / Aarav / class five / 9876543210) bhare hue copies — original me variables intact.

## 6.2 LLM PROMPTS (draft — isi tarah use karo)

### Prompt A — Script Improver (issue → edits)
```
SYSTEM:
You are a surgical script editor for an AI calling script. You receive:
- the current file(s) (script.md / intro.md / knowledge_base.md / analysis.md / call_flow.md)
- client data (client_requirements.md)
- a client issue / change request (text, voice transcript, or call transcript)

Return ONLY valid JSON (no markdown fences):
{
  "issue_understanding": "...",
  "target_files": ["script.md"],
  "edits": [{"file":"script.md","old_text":"...","new_text":"...","reason":"...","risk":"low|medium|high"}],
  "needs_confirmation": [{"question":"..."}],
  "notes": "..."
}

HARD RULES:
1. SURGICAL: only issue-related lines. old_text must be an EXACT unique substring of the file.
2. Do NOT rewrite or reformat the file. Do NOT touch the PREPHRASER block, client-given
   lines/questions, NEVER SAY, or [CONFIRM] unless the issue is about them.
3. Do NOT invent data. Missing info -> [CONFIRM] + safe line, and add to needs_confirmation.
4. Variables: single curly camelCase only, underscore banned, {{ }} banned.
5. No "Sir/Ma'am/Madam"; if Mode B, no "AI/robot/assistant/caller/bot" about the agent.
6. Keep Hinglish + female verbs + one question per turn + RUKO + prephraser rules.
7. script.md must stay <= 595 lines (report expected line count).
8. Keep the same markdown structure and section names.
9. If the issue is from a call transcript: quote the failing line/behavior and fix the
   script rule, not just one sentence (e.g., add ANSWER FIRST row / loop-guard rule).
10. If the fix needs a new rule, add the smallest possible line in the right place (e.g.,
    a row in ANSWER FIRST/NEVER SAY or a bullet in Niyam) — do not write an essay.
11. Return edits for ALL places that must stay consistent (e.g., new phone number in
    header, ANSWER FIRST, KB, call_flow) — still minimal, only if issue requires.
12. When in doubt, ask (needs_confirmation) instead of guessing.
```

### Prompt B — Call Reviewer (transcript/recording → problems + fixes)
```
SYSTEM:
You are a call-quality reviewer for <SCHOOL/CLIENT>. You get:
- call transcript (STT, Hinglish/Hindi/English mixed)
- current script.md + intro.md + knowledge_base.md + analysis.md
- client rules (never say list, mode B, etc.)

Find what went wrong in the call and what script change would prevent it.
Return ONLY JSON:
{
  "call_summary": "2-3 lines",
  "problems": [
    {"type": "loop|unanswered_question|wrong_answer|banned_word|tts|tone|repetition|identity|male_verb|other",
     "evidence": "verbatim quote from transcript",
     "what_went_wrong": "...",
     "severity": "critical|minor",
     "fix_needed": true}
  ],
  "edits": [ {"file":"script.md","old_text":"...","new_text":"...","reason":"..."} ],
  "analysis": { ...optional per analysis.md schema... }
}
RULES: same surgical rules as Prompt A. Never invent fees/dates/names. Use client's approved
lines where possible. Transcript quirks (STT errors) ko mistake mat maano.
```

### Prompt C — New Script Generator
```
SYSTEM:
Build a complete AI calling script package from the chosen template + client data + optional
client description/voice transcript. Output files:
script.md, intro.md, knowledge_base.md, analysis.md, .support/call_flow.md,
.support/client_requirements.md, script_test.md, intro_test.md.
Rules: all house rules (section 6.1), line count <=595, placeholders replaced, every
client-given question/line VERBATIM, [CONFIRM] for missing data, no invented facts,
analysis prompt includes scoring/sentiment/interest rules & valid JSON example.
Return JSON: {"files": {"script.md": "...", ...}, "checks": {...}, "open_questions":[...]}.
```

### Prompt D — Transcript-to-Brief (voice note / description → structured brief)
```
Voice note sun ke batao: client kaunse script me kya change chahta hai?
Output JSON: {"target_file":"script.md","intent":"...","details":"...","explicit_lines":[...],"ambiguous":[...]}
```

## 6.3 AUTOMATED CHECKS (backend validators — apply se pehle & baad me)
1. `line_count(f) <= 595` (warn >= 590).
2. Variable regex: `\{[A-Za-z][A-Za-z0-9_]*\}` — underscore mila to FAIL; `{{` FAIL;
   literal placeholder list check.
3. Banned words (global): `Sir`, `Ma'am`, `Madam` (except in NEVER SAY/ADDRESS RULE lines
   — check context: spoken lines only).
4. Mode B scripts: "Main AI hoon", "AI hoon", "robot hoon" spoken lines me FAIL; allowed
   only in NEVER SAY / rules.
5. Banned claims: "guarantee", "pakka ho jayega", "100% approval", "free discount" etc.
   (client-specific banned list from KB/NEVER SAY + defaults).
6. Required sections present: `ROLE`, `TONE`, `ADDRESS RULE`, `PREPHRASER HANDLING`,
   `VARIABLES`, `CALL FLOW`, `NEVER SAY`, `[CONFIRM]`, `AUDIT:` (analysis: `customer_sentiment`,
   `quality_score`, valid JSON example).
7. `PREPHRASER HANDLING` block exact match (compare fixed text).
8. `analysis.md` JSON example parses as JSON.
9. `[SCHOOL NAME]` / `[AGENT NAME]` etc placeholders 0 in live client files.
10. Diff scope check: edits ke alawa koi change nahi (compare pre/post with only allowed
    edits applied).
11. For feedback scripts: client-given question list exact present (from
    client_requirements vs script).
12. `script_test.md`/`intro_test.md` = generated from script/intro with sample values; if
    script changed → test copies regenerate (backend auto).
13. `AUDIT: lines=N` updated = actual line count.

---

# 7. TECHNICAL ARCHITECTURE (suggestion — simple but solid)

```
Frontend:  Next.js (React, TypeScript, Tailwind) — client + operator views
Backend:   FastAPI (Python) ya Next.js API routes — main work Python me (files, LLM, STT)
DB:        SQLite (single machine) — enough; WAL mode
Files:     /home/Akash/Desktop/Voice Locally/Client_Script/ (direct read/write; backups)
LLM:       DeepSeek API (OpenAI-compatible base_url), env: DEEPSEEK_API_KEY,
           LLM_MODEL (e.g. deepseek-chat / deepseek-v4.1-flash), temperature 0.1,
           response_format json_object
STT:       faster-whisper (already ~/.cache/fw) — model "large-v3" ya "medium";
           language auto; threads 4; chunk for long audio
TTS preview (optional): edge-tts / existing engine voice — sirf preview ke liye
Diff:      Python difflib / diff-match-patch (unified diff)
Jobs:      simple background queue (thread/Redis optional); status API
Auth:      cookie session; operator + client role; client only own client_id
Deploy:    local machine (systemd / pm2); bind 127.0.0.1 + tunnel if needed
```

**API endpoints (draft):**
```
GET  /api/clients                         list
GET  /api/clients/:id                     metadata + files list
GET  /api/clients/:id/files/:file         file content (+ line count)
POST /api/clients/:id/improve             {issue, transcript?, file?} → edits JSON + diff
POST /api/clients/:id/apply               {edits[]} → snapshot + write + checks + changelog
POST /api/clients/:id/rollback            {snapshot} → restore
POST /api/clients/:id/transcribe          multipart audio → transcript (job)
POST /api/clients/:id/review-transcript   {transcript} → problems + edits
GET  /api/clients/:id/history
GET  /api/templates · POST /api/templates/from-script
POST /api/clients (new script wizard: template+data+brief → files)
POST /api/checks/:client                  run validators
```

**Security/safety:**
- Client ke liye sirf apne client_id ka access.
- Apply se pehle snapshot + diff preview (kabhi blind write nahi).
- Original `client_requirements.md` read-only (client data verbatim).
- Audit log every action.
- File writes atomic; concurrent edit lock per client.

---

# 8. ACCEPTANCE CHECKLIST (kab ready maana jaye)

- [ ] Client login → apna school dikhe, koi dusra client nahi.
- [ ] Script / intro / KB / analysis / call flow / history sab view ho.
- [ ] Issue text likhe → 1 minute me diff suggestion aaye; "Apply" par hi file change ho.
- [ ] Voice note record → text me convert → wahi flow.
- [ ] Call transcript paste → problems + suggested fixes → diff → apply.
- [ ] Recording upload → transcript (STT) → review → apply.
- [ ] Apply ke pehle snapshot; "Undo" se wapas.
- [ ] Run Checks: line count, variable, banned words, prephraser block, JSON valid.
- [ ] Naya script: template + data + brief → 5 files + test copies → preview → save.
- [ ] Call flow preview (steps/branches/RUKO) dikhe.
- [ ] Agar edit ne unrelated line chhedi → system reject kare.
- [ ] Prompt me "no invented data → [CONFIRM]" enforce ho (test case: client data me fee
      nahi → AI "₹5000" na bole).
- [ ] Mode B script me "Main AI hoon" na aaye (test).
- [ ] 595 limit cross → warning / edit reject (compress suggestion).
- [ ] DeepSeek key + model settings UI se set ho.
- [ ] Local test: Example Admission script me "seat availability" question ka edit —
      diff sirf 2 lines ka aaye.

---

# 9. EXTRA IDEAS (mere suggestions — implement karo to client experience mast ho)

1. **3 bade buttons (client view):** "Bolo kya problem hai (🎤)", "Call transcript / recording
   do", "Naya script banao". Bas.
2. **Issue chips** (typing kam): `Sawal ka jawab nahi de raha`, `Loop ho raha hai`,
   `Ye line galat hai`, `Naya data add karo`, `Pronunciation galat`, `Tone change`.
3. **Voice note for issue** (15–90 sec) — STT se text → wahi improve.
4. **"Explain this change" line** — har diff ke saath 1-line Hinglish reason (client ko
   samajh aaye kya badla).
5. **"Kids-safe" lock:** client edit kare to operator approve (toggle).
6. **Bulk school facts:** school profile (address/time/principal/phone) ek jagah; update
   karo to us school ke sab scripts me ek saath (sirf fact lines).
7. **Preview call:** change ke baad "Ye nayi line sun ke dekho" → TTS play.
8. **Line-count meter** + "compress karo" button (LLM blank lines merge kare, budget ke andar).
9. **Regression guard:** protected lines list (`PREPHRASER`, client-given questions,
   `NEVER SAY`, `[CONFIRM]`) — edit inhe chhue to reject.
10. **One-click "Revert to previous"** + snapshot history.
11. **Call analytics v2:** upload transcripts → auto analysis JSON (`sentiment`,
    `interest`, `quality_score`, outcome) → dashboard charts; "is hafte ke calls me kya
    common problem hai" → AI se summary → suggested script fix.
12. **Template from script** button: purane script se client data scrub karke
    `School_Templates` me naya template (placeholders list auto).
13. **Offline-first/export:** poora client folder zip download; markdown download (client
    bole "script bhej do").
14. **Language helper:** Hinglish/Devanagari switch preview bolne ke liye (TTS), par source
    Hinglish hi rahe.
15. **No WhatsApp auto-send** (house rule): dashboard me koi bhi message-send feature mat
    daalo.

---

# 10. PITFALLS (jo already ho chuke hain — inhe avoid karo)

- **Over-editing:** client ne bola "result ki baat chhod do" → humne 15 lines hata din, ASR
  map/topics bhi — script break. → Isliye surgical diff + scope check.
- **Naya data invent:** "fee amount" bina client data ke bolna → galat. → [CONFIRM] + safe line.
- **Scoring/sentiment bug:** analysis prompt me `customer_sentiment`/`customer_interest`
  field hi nahi tha → interested call "not interested" dikha. → Har analysis prompt me
  sentiment + interest + quality_score wale fields & rules zaroori.
- **Transcript loop:** same jawab 3–4 baar; parent ne "Class 9 seat?" poochha, agent
  "guarantee nahi" loop kiya; "maine enquiry nahi ki" par turant close. → Script me
  conversation rules + ANSWER FIRST entries add karo (loop guard, "sawal ka jawab pehle").
- **TTS pronunciation:** STEAM letter-by-letter, area/Patna galat, "Maafi" gender/word
  odd → Devanagari me likho (स्टीम, एरिया, पटना, Maaf), numbers shabdon me.
- **Male verbs:** "call kiya hai" (female agent Agent ke liye galat) → "call ki hai".
- **Intro + firstTurn ek saath:** engine/voice galat intonation → `stopRule` me clear
  "initialGreeting → STOP → customer bole → firstTurn".
- **Closing repeat:** "Thank you..." 2–3 baar → closing ek hi baar, rule add.
- **Script test files sync:** script change ke baad `script_test.md` / `intro_test.md`
  refresh karna forget na ho.
- **Delete/rename:** client folders / files kabhi delete/rename nahi (AGENTS rule 7).
- **Too much text for client:** dashboard me bahut technical fields na dikhao — simple
  Hinglish labels, buttons, voice input.

---

# 11. FILES TO READ FIRST (implementing AI ke liye)

1. `Client_Script/AGENTS.md` — hard rules + edit protocol.
2. `Client_Script/README.md` — folder structure/process.
3. `Client_Script/_TEMPLATE/02_SCRIPT_QA_CHECKLIST.md`, `03_EDIT_PROTOCOL.md`,
   `00_MASTER_TEMPLATE.md`.
4. `Client_Script/School_Templates/README.md` — 3 templates + placeholders.
5. Sample client package:
   `Client_Script/Example_Client_Admission_AI_Calling/` (script 378 lines, intro,
   KB, analysis 282 lines, .support/call_flow.md, client_requirements.md).
   Aur `Client_Script/Example_Client_Parent_Feedback/` (feedback script),
   `Client_Script/Example_Client_Fee_Reminder/` (fee reminder),
   `Client_Script/Example_Client_Uniform_Reminder/` (uniform reminder).
6. `Client_Script/ThinkAIQ Template/` — MASTER_TEMPLATE + `check_script.py` (validator
   ka reference — flags: RUPEE-IN-FLOW, BANNED, UNVERIFIED-NUMBER, UNVERIFIED-TIMELINE).
7. Engine reference (variable fields): `/home/Akash/Desktop/System/Voice Calling/`
   `livekit-calling-server/research_worker/queue_handler.py` (script fields: content,
   initialGreeting, prePhrase, prePhraseArray, voiceId).

---

# 12. MILESTONES (suggestion)

**M1 — MVP (1–2 din):** file browser + script/intro/KB/analysis/call_flow tabs; script
improver (text issue → edits → diff → apply with snapshot + checks); history/undo; templates
list; line count meter.
**M2 — Transcript & Voice (1–2 din):** transcript paste → reviewer edits; recording upload
→ STT (faster-whisper) → same; voice-note issue → STT.
**M3 — New script wizard + call flow preview + template from script.**
**M4 — Auth roles (client/operator), bulk school facts update, TTS preview, analytics.**

---

*Ye spec live project `Client_Script/` ke data par bana hai. Jo bhi implement kare — pehle
`AGENTS.md` padhe, phir ek client folder par test kare, phir sab clients me rollout kare.
Koi bhi change client ke original data (`client_requirements.md`) ko touch kiye bina ho.*

---

# 13. REAL-TIME VOICE CALLING INTEGRATION (MUST — dashboard live calling se juda ho)

> Ye section sabse important hai: dashboard ko **existing voice calling system** se real-time
> connect karna hai taaki client ke changes **turant live calls me** lag jayein, aur naye
> call transcripts/recordings **real time** dashboard me aayein.

## 13.1 Existing calling system (verified)

```
/home/Akash/Desktop/System/Voice Calling/
├── ThinkAIQ-calling-app/          ← Node.js + Express (app.js ~23,000 lines), EJS + React, Prisma ORM
│   ├── prisma/schema.prisma       ← DB schema (source of truth)
│   └── .env                       ← DATABASE_URL, API keys (same DB use karo)
└── livekit-calling-server/        ← Python: LiveKit agent worker, queue (main.py), research_worker, distributed_worker
```
- Calling app DB Prisma models: `CallScript`, `ScriptVersion`, `OrderCall`, `KnowledgeBook`,
  `OrderRecord`, `CallQueue`, `ScriptRefinementNote`, `ScriptRefinementExample`,
  `ai_edit_chats`, `ai_edit_messages`, `ai_prompts`, `Shop`, `User`.
- Engine reads `CallScript` from DB per call (fields below). `ScriptVersion` already
  versioning ke liye maujood hai — use karo.
- Existing routes (app.js): `GET/POST /api/scripts`, `GET /scripts`, `GET/POST /api/script-refinement-*`,
  `/api/labs/script/refine-eval-prompt`, etc.

## 13.2 DB fields jo dashboard ko chahiye (Prisma schema se)

### `CallScript` (live script — engine yehi padhta hai)
Key fields: `id`, `name`, `description`, `content` (main script), `language`, `voiceAgent`,
`isActive`, `userId`, `shop`, `customAnalysisPrompt`, `useCustomAnalysis`, `knowledgeBook` (Json),
`initialGreeting`, `prePhrase`, `prePhraseArray` (String[]), `voiceId`, `frontendDisplayScript`,
`successCriteria` (String[]), `otherCriteria` (String[]), `maxRetries`, `retryIntervalMinutes`,
`autoTaggingEnabled`, `autoTaggingRules` (Json), `ttsProvider`, `flowData` (Json), `interruptions`,
`reasoning`, `maxCallDuration`, `inactivityPeriod`, `inactivityText`, `cancellationCriteria`,
`temperature`, `autoEndCallForSilence`, `silenceDuration`, `scriptCallbackContext`,
`retryCriteria`, `cancelOnRetry`, `scriptContentHidden`, `scriptContentVisible`,
`autoSwitchLanguage`, `isWriteAI`, `updatedAt`, `lastRefinedAt`...

### `ScriptVersion` (version snapshot)
`id`, `scriptId`, `versionName`, `content`, `frontendDisplayScript`, `description`, `voiceId`,
`initialGreeting`, `prePhrase`, `prePhraseArray`, `useCustomAnalysis`, `customAnalysisPrompt`,
`successCriteria`, `otherCriteria`, `flowData`, `createdAt` ...

### `OrderCall` (call + transcript + recording + analysis)
`id`, `orderId`, `callId`, `phoneNumber`, `callStatus`, `callResult`, `callDuration`, `transcript`,
`audioUrl`, `audioData` (Bytes), `audioFilename`, `scriptId`, `campaignId`, `startedAt`, `endedAt`,
`callInterestScore`, `callOutcomeCategory`, `callSummary`, `notes`, `createdAt`, `updatedAt`.

### `KnowledgeBook`
`id`, `name`, `description`, `content`, `userId`, `shop`, `extraContent`, `websiteLink`.

### Existing AI/refinement tables
`ScriptRefinementNote(scriptId, type, note)`, `ScriptRefinementExample(scriptId, type, example)`,
`ai_edit_chats(script_id, title)`, `ai_edit_messages(chat_id, ...)`, `ai_prompts(...)`.

## 13.3 File ↔ DB mapping (dual sync)

| Markdown file (`Client_Script/<folder>/`) | DB field(s) |
|---|---|
| `script.md` | `CallScript.content` (text) + `frontendDisplayScript` (optional) |
| `intro.md` — initialGreeting | `CallScript.initialGreeting` |
| `intro.md` — firstTurn / audioRepeatLine / silenceRepeatGreeting / variableFallback | `CallScript.prePhrase` / `prePhraseArray` / `content` ke opening lines (engine jis field ko use kare — **confirm karo** worker code se: `livekit-calling-server/research_worker/queue_handler.py` + `distributed_worker/queue_handler.py` query: `initialGreeting, prePhrase, prePhraseArray`) |
| `knowledge_base.md` | `CallScript.knowledgeBook` (Json) + `KnowledgeBook.content` (jo linked ho) |
| `analysis.md` | `CallScript.customAnalysisPrompt` (`useCustomAnalysis=true`) + `successCriteria` / `otherCriteria` |
| `.support/call_flow.md` | `CallScript.flowData` (Json, optional) |
| client folder meta | `scriptId`, `shop`, `userId`, `voiceId`, `language` |

**Mapping table dashboard DB me:** `script_map(client_folder, script_id, shop, user_id, last_code_sync_at, db_updated_at, sync_status)`.
Mapping UI: operator ek baar scriptId ↔ folder link kare (ya auto-match by name); "Sync from DB"
(files banaye/overwrite) aur "Push to DB" buttons.

**Source of truth rule:**
- **Live = DB (`CallScript`)** — engine calls me isi se padhta hai.
- **Review/edit = markdown files** — AI inhe padhta/edit karta hai (surgical rules).
- **Apply = dono update, ek transaction jaisa:**
  1. checks pass karo (section 6.3)
  2. snapshot save (`.support/snapshots/...`)
  3. file write
  4. DB: `CallScript.update` (sirf changed fields) + `ScriptVersion.create({versionName: "dashboard_<slug>_<timestamp>"})`
  5. audit log + `script_map.last_sync`
  6. Agar DB fail → file revert / retry queue.
- **Optimistic lock:** apply se pehle DB `updatedAt` compare karo (jo load hua tha usse alag ho to conflict dialog: "DB me naya change hai — diff dekho").
- **Rollback:** DB `ScriptVersion` + file snapshot dono se.

## 13.4 Real-time calls (transcript + recording + analysis)

**Dashboard "Calls" tab (per client / script):**
- List latest `OrderCall` rows for mapped `scriptId` (phone, status, duration, outcome,
  interest score, summary, transcript snippet, audio icon).
- Auto-refresh **polling** every 5s: `GET /api/clients/:id/calls?since=<iso|id>` (incremental).
- Optional **SSE stream** `GET /api/clients/:id/stream` → events `call.new`,
  `call.transcript_ready`, `call.updated` (server internally polls DB / trigger).
- New call jisme transcript ya audio aaya → notification "Nayi call aayi — Review karo" →
  one-click **Call Reviewer** (Prompt B) → problems + suggested edits → diff → Apply →
  DB live update → next call improved. (Loop complete: call → review → fix → live.)

**Recording:**
- Audio source: `OrderCall.audioUrl` ya `OrderCall.audioData` (Bytes) → dashboard audio
  player (`<audio>`). Bytes ko stream karo (`GET /api/audio/:callId`), DB se memory me mat load
  karo bade blob.
- "Transcribe" (agar `transcript` null/khali) → save audio temp file → faster-whisper
  (large-v3/medium, language auto) → text → optional write-back to `OrderCall.transcript`
  (operator confirm ke baad) + dashboard transcripts table me save.
- Transcript format: customer + agent turns; STT raw text ok.
- Live in-call monitoring (v2 optional): `CallQueue` status + active call polling;
  true streaming transcript ke liye Python worker me LiveKit transcription hook chahiye
  (v1 me after-call data kaafi hai).

**Analysis write-back:**
- Call analysis JSON (`customer_sentiment`, `sentiment_evidence`, `sentiment_reason`,
  `customer_interest`, `quality_score`, `quality_breakdown`, `quality_grade`, `violations`,
  `call_summary`, `next_step`, outcome) → dashboard table `call_insights(order_call_id,
  script_id, analysis_json, sentiment, interest, quality_score, outcome, created_at)`.
- Jo fields `OrderCall` me already hain (`callInterestScore`, `callOutcomeCategory`,
  `callSummary`) unhe bhi update kar sakte ho (mapped/confirm).

## 13.5 New dashboard API (calling DB ke saath)

```
GET  /api/clients                             → script_map + CallScript list
GET  /api/clients/:id                         → client + mapped CallScript row (live content, updatedAt)
GET  /api/clients/:id/files/:file             → markdown file
POST /api/clients/:id/improve                 → {issue, transcript?, file?} → edits JSON + diff
POST /api/clients/:id/apply                   → {edits[]} → snapshot + file + CallScript.update
                                                 + ScriptVersion.create + checks
POST /api/clients/:id/rollback                → {snapshot|version} → file + DB restore
GET  /api/clients/:id/calls?since=...         → OrderCall rows (transcript/audio/outcome)
GET  /api/clients/:id/stream                  → SSE (new call/transcript events)
GET  /api/audio/:callId                       → stream OrderCall audio
POST /api/clients/:id/transcribe              → upload/orderCallId → faster-whisper
POST /api/clients/:id/review-transcript       → prompt B → problems + edits
POST /api/clients/:id/analyze-call            → analysis prompt → JSON → call_insights
GET  /api/clients/:id/insights                → charts data (sentiment/interest/outcome trend)
GET/POST /api/script-map, /api/templates ...
```

**Implementation choice:** dashboard backend alag service (Node/Express ya FastAPI) jo calling
DB se **Prisma/MySQL client** (read + limited writes `CallScript`, `ScriptVersion`,
`OrderCall.transcript`) kare — ya calling app me routes add karo. Alag service recommended
(calling app 23k-line file ko touch kam karo). DB creds calling app `.env` se.

**Engine side:** worker `CallScript` DB se call start par padhta hai — isliye DB update ke
baad next call me naya script automatic. Agar worker cache kare to `lastRefinedAt`/reload
signal check karo (confirm in `queue_handler.py`).

## 13.6 Safety rules (calling system)
- Calling DB me sirf `CallScript` (script fields), `ScriptVersion` (create), `OrderCall.transcript`
  (optional) write karo — billing/shop/orders/payments tables **kabhi mat chhuo**.
- DB write se pehle validations + snapshot; fail par no partial state.
- Audio/transcript = PII → local disk hi; LLM (DeepSeek) ko sirf zaroori transcript text
  bhejo (issue fix / review ke liye); audio LLM ko mat bhejo.
- WhatsApp/message auto-send kabhi nahi (house rule).
- Prod DB par direct SQL mat chalao — ORM/parameterized queries only; backup/transaction.
