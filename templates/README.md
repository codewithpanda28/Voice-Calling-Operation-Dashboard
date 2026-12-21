# SCHOOL SCRIPT TEMPLATES

Har template ek script type ka blueprint hai — naye school ke liye copy karo, placeholders bharo, script ready.

```
School_Templates/
├── Fee_Reminder/            (fee reminder call)
├── Parent_Feedback/         (simple parent feedback — padhai, exam, school raay, sudhar)
├── Uniform_Reminder/        (uniform reminder call — Hindi Devanagari lines)
├── Parent_Feedback_Overall/ (parent feedback + 4 overall areas (Admin/Accounts/Admissions/Academics) + admission queries)
├── Academics_Feedback/      (Academics Department — parents & students feedback — 7 questions)
└── Admission_Calling/       (admission enquiry AI calling — 3 basic details → intro → current school → closing)
```

Har template folder me **5 files** (exact names):
```
script.template.md          ← main script
intro.template.md           ← engine intro fields (initialGreeting, firstTurn, stopRule, ...)
knowledge_base.template.md  ← facts + client lines + [CONFIRM] + NEVER SAY
analysis.template.md        ← post-call analysis prompt (JSON schema + scoring + sentiment + interest)
client_data.template.md     ← "Field | Value" table — client sirf ye bharega
```

## Kaise use karein (naya school)

1. **Folder copy karo** — `cp -r School_Templates/<type> ../<New_School_Name>` (Client_Script ke andar).
2. **`.template.md` hata do** — `script.template.md` → `script.md`, baaki same tarah.
3. **`client_data.template.md` bharo** — school ka data (naam, city, agent, timings, principal, phone, address, dates...).
4. **Placeholders replace karo** — sab 4 files me (`[SCHOOL NAME]`, `[AGENT NAME]`, etc. — neeche list).
5. **`[CONFIRM]` wali jagah** — jo client ne nahi diya uske liye safe line rehne do ("school office bata degi"). Client se confirm hone par bhar do.
6. **Test copy banao** — `script_test.md` / `intro_test.md` (sample naam: Rakesh / Aarav / class five).

> Dashboard (Operations Dashboard) me ye kaam auto hota hai: template choose karo → `client_data.template.md` ke fields ka form → values bharo → "Banao" → 5 files + test copies ready.
> Naya template upload/add karne ke liye passcode chahiye hota hai (dashboard me `TEMPLATE_PASSCODE` env se verify hota hai — repo me passcode nahi rakha).

## Placeholders (common — sab templates me)

| Placeholder | Kya bharna hai |
|---|---|
| `[SCHOOL NAME]` | School ka poora naam |
| `[CITY]` | City |
| `[CITY, STATE]` | City, State |
| `[AGENT NAME]` | Agent ka naam (female) |
| `[PRINCIPAL NAME]` | Principal ka naam (+ ji) |
| `[SCHOOL TIMINGS]` | School time (e.g., 8:30–2:35) |
| `[SCHOOL TIMINGS SPOKEN]` | School time bolne ka tarika (e.g., 8:30 se 2:35) |
| `[SCHOOL ADDRESS]` | School ka address |
| `[SCHOOL PHONE]` | School ka general phone |
| `[ADMISSION PHONE 1]` | Admission contact number 1 |
| `[ADMISSION PHONE 2]` | Admission contact number 2 |
| `[BOARD]` | Board (CBSE / ICSE / State Board) |
| `[EST. YEAR]` | School ki shuruaat ka saal (e.g., 1982) |
| `[ADMISSION RANGE]` | Admission classes (e.g., Nursery se Class 9 tak) |
| `[ADMISSION RANGE — spoken]` | Wahi bolne ka tarika (e.g., Nursery se Class nau tak) |
| `[ADMISSION CLASSES]` | Admission classes — chhota roop (e.g., nursery se 8th class) |
| `[MEDIUM]` | School ka medium (e.g., English) |
| `[FACILITIES LIST]` | Facilities list (e.g., "Smart Classrooms, AC Classrooms, Science Labs, Computer Lab, Language Lab") |
| `[ACTIVITIES LIST]` | Activities / extra focus list (e.g., "Sports, Music Academy, School Band, Fine Arts, Personality Development") |
| `[BOARDING OPTIONS]` | Boarding options (e.g., "Day Boarding, Week Boarding aur Term Boarding") |
| `[APPROACH LINE]` | School ka approach line (Admission template) |
| `[VISION LINE]` | School ka vision/commitment line (Admission template) |
| `[SCHOOL TIMINGS — spoken]` | Uniform_Reminder me (shabdon me time) |
| `[CONFIRM]` | **Replace nahi karna** — missing data ka safe marker |

> Template me jo placeholder hai wahi `client_data.template.md` me field hai — dono match karte hain.
> `Nullable` / `[CONFIRM]` items form me "client se poochhna hai" list me dikhte hain.

## Rules (template bharne ke baad bhi)

- **Koi data apne se mat banao** — jo client ne diya bas wahi. Missing → `[CONFIRM]` + safe line.
- Sirf client-approved lines hi bolo; template me jo client lines hain (Uniform/Parent Feedback/Fee/Admission/Academics) unhe shabd-ba-shabd rakho.
- `{customerName}`, `{studentName}`, `{studentClass}`, `{DueAmount}` vagairah variables single curly + camelCase me hi (underscore nahi).
- English honorific (Sir/Ma'am) — 0 baar. Sirf "ji" ya bina address.
- Script line count 595 se kam (target 590).
- Opening line & call length template me already set hain — client se dobara mat poochho.
- Bharna ke baad ek baar check: koi `[SCHOOL NAME]`, `[AGENT NAME]` jaisa placeholder bacha to nahi.
