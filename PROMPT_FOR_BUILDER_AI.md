# PROMPT FOR BUILDER AI

> Copy-paste this whole prompt to the AI that will build the project.

---

You are building **Voice-Calling-Operation-Dashboard** — a self-serve operations dashboard
for AI voice-calling scripts (schools/businesses ke outbound calls: fee reminder, parent
feedback, uniform reminder, admission calling, etc.).

**Repo (your workspace):** https://github.com/codewithpanda28/Voice-Calling-Operation-Dashboard
**GitHub account:** `codewithpanda28` (git already configured; if not, ask operator).

## START HERE

1. Clone the repo and read ALL of these first (they are the complete spec):
   - `README.md`
   - `docs/OPERATIONS_DASHBOARD_SPEC.md` (Phase 1 — full spec + rules + prompts + DB schema)
   - `docs/OPERATIONS_DASHBOARD_PHASE2_ADDENDUM.md` (Phase 2 — templates, AI help, live
     testing, bots, harness)
   - `templates/` (3 school templates — real format you must support)
2. **If you already have Phase 1 code built somewhere:** copy it into this repo and push
   FIRST (`git add . && git commit -m "..." && git push origin main`), then continue.
   If not: start Phase 1 from the spec.
3. **Push to GitHub regularly** — after every working feature / at least every session.
   `git pull --rebase` before push; never force-push. Do NOT commit `.env`, API keys,
   client data, audio/transcripts (` .gitignore` covers them — respect it).

## GOAL (client ke shabdon me)

"Client khud se sab kar sake — bahut zyada easy ho. Mera pura operation ka kaam khatam ho
jaye." Product must be extremely simple for non-technical clients (Hinglish labels, big
buttons, voice input, minimum typing), low/zero cost (DeepSeek LLM + local faster-whisper
STT + Telegram free bot).

## WHAT TO BUILD — Phase 1 (docs/OPERATIONS_DASHBOARD_SPEC.md)

- Web dashboard (Next.js/React ya jo spec me hai) + backend (Node/Express ya FastAPI);
  SQLite/Postgres dashboard DB.
- **Script workspace** (per client): tabs — Script, Intro, Knowledge Base, Analysis,
  Call Flow, Client Data, History/Issues.
- **Improve panel:** client issue likhe / 🎤 voice note (STT) / call transcript paste /
  recording upload (STT) → DeepSeek → **surgical edits JSON** (`old_text`/`new_text`) →
  diff preview → **Apply** button.
- **Apply pipeline:** checks → snapshot → file write → **calling DB update**
  (`CallScript.update` + `ScriptVersion.create`) → changelog + audit. Rollback available.
- **Hard rules (in LLM prompt + automated checks):** surgical edit only, no rewrite/delete,
  snapshot first, no invented data (`[CONFIRM]` + safe line), single-curly camelCase
  variables (no `_`), no Sir/Ma'am, identity Mode A/B/C, prephraser block verbatim,
  script ≤ 595 lines, analysis JSON valid (sentiment / interest / quality_score fields),
  TTS-friendly words, no cross-client data.
- **Calling system integration:** existing calling system uses `CallScript` (content,
  initialGreeting, prePhrase, prePhraseArray, customAnalysisPrompt, knowledgeBook,
  successCriteria, otherCriteria, flowData, voiceId...) and `OrderCall` (transcript,
  audioUrl, audioData, callStatus, callDuration, callInterestScore, callOutcomeCategory,
  callSummary...). Dashboard reads/writes live DB; polls/SSE for new calls; audio player +
  transcribe.
- **New script wizard:** template → form → generate 5 files (`script.md`, `intro.md`,
  `knowledge_base.md`, `analysis.md`, `.support/call_flow.md` + test copies) → preview →
  save.
- **Call flow preview** (visual steps/branches/RUKO).

## WHAT TO BUILD — Phase 2 (docs/OPERATIONS_DASHBOARD_PHASE2_ADDENDUM.md)

1. **Templates:** gallery of templates (reads `templates/` folder; 3 existing:
   Fee_Reminder, Parent_Feedback, Uniform_Reminder). Client selects → auto form generated
   from `client_data.template.md` → fills values only → placeholders replaced across the 5
   files → preview → save. Opening line/call length never asked.
2. **New template upload (passcode protected):** "+ Naya Template" button → passcode
   (value is in env `TEMPLATE_PASSCODE`; ask operator if needed — **never hardcode it in
   public repo**) → upload 5 `.template.md` files or zip → validate → saved to
   `templates/<NewTemplate>/` → appears in gallery. Future templates work without code
   change. Wrong passcode → 403 + rate limit.
3. **AI Help on template page:** client describes business/service (text or voice) →
   DeepSeek → call purpose, flow steps, likely questions, objections, suggested script
   lines, missing data → "Use in template" / "Generate full draft". No invented facts.
4. **Live script fetch + live update + live testing:**
   - Header: live status `● Live · script #id · updated ...`
   - **🎙️ Test Call (Voice)** button → phone number modal → triggers existing test-call
     API (`POST /api/test-call` / Python `/test-call` with `order_id`) → live status →
     transcript + audio + outcome → "Review karo".
   - **💬 Simulate Call** (phone-less, cheap) → simulation/script-agent → transcript +
     review.
   - **🧭 Voice Calling Dashboard kholo** button → opens existing calling app
     (`CALLING_APP_URL`).
   - Auto regression simulate after apply (optional).
5. **Web app:** responsive/PWA (mobile install), Hinglish fresh UI. **NO Settings UI** —
   Settings menu/page kahin na dikhe; all config via env/config file.
6. **Per-client bots (Telegram default; WhatsApp optional):**
   - Har client ka alag bot; bot sirf us client ka data dekhe.
   - Group me `@bot` tag → bot kaam kare → result usi group me reply kare.
   - Handles: issue text, voice note/audio (STT), transcript paste, recording upload →
     fix suggestion/diff → apply (confirm unless auto_apply), `script dikhao`, `status`,
     `rollback`, `test <number>`, template AI idea.
   - Whitelisted groups/users only; ignore without mention; no broadcast; dry-run mode;
     no test message in real client groups without permission. Audit log.
7. **Harness:** single backend orchestrating dashboard ↔ calling DB ↔ DeepSeek ↔ STT ↔
   test-call/sim ↔ bots ↔ templates ↔ markdown files.

## BEFORE YOU FINISH / AFTER EACH MILESTONE

- `git push origin main` — code, README updates, status checklist.
- Update `README.md` → run instructions, status checkboxes, architecture summary.
- Ensure `npm run build` / tests pass and the app runs with `.env.example`.
- Run acceptance checklist from both docs (Phase 2 section 9).
- If something needs operator input (passcode, real DB URL, calling app URL, bot tokens),
  list it clearly in README → "Needs from operator" — do not block the rest of the build.

**Start now: clone, read the 2 docs + templates, push existing work if any, then build
Phase 1 → Phase 2.** Push frequently so the operator can see progress on GitHub.
