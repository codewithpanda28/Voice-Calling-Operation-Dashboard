# Voice-Calling-Operation-Dashboard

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
- [ ] Phase 1 code (dashboard + live DB sync + improve engine)
- [ ] Phase 2 code (templates + AI help + test call + bots + PWA)
