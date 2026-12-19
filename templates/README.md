# SCHOOL SCRIPT TEMPLATES

Teen school script types ke templates — ek naye school ke liye copy karo, placeholders bharo, script ready.

```
School_Templates/
├── Fee_Reminder/          (fee reminder call — script + intro + KB + analysis templates)
│   ├── script.template.md
│   ├── intro.template.md
│   ├── knowledge_base.template.md
│   ├── analysis.template.md
│   └── client_data.template.md
├── Parent_Feedback/       (parents se feedback call — script + intro + KB + analysis templates)
│   ├── script.template.md
│   ├── intro.template.md
│   ├── knowledge_base.template.md
│   ├── analysis.template.md
│   └── client_data.template.md
└── Uniform_Reminder/      (uniform reminder call — script + intro + KB + analysis templates)
    ├── script.template.md
    ├── intro.template.md
    ├── knowledge_base.template.md
    ├── analysis.template.md
    └── client_data.template.md
```

## Kaise use karein (naya school)

1. **Folder copy karo** — `CP -r School_Templates/<type> ../<New_School_Name>` (Client_Script ke andar).
2. **`.template.md` hata do** — `script.template.md` → `script.md`, aur baaki same tarah.
3. **`client_data.template.md` bharo** — school ka data (naam, city, agent, opening line, timings, principal, phone, address, dates...).
4. **`script.md` me placeholders replace karo** — `[SCHOOL NAME]`, `[CITY]`, `[AGENT NAME]`, `[PRINCIPAL NAME]`, `[SCHOOL TIMINGS]`, `[SCHOOL ADDRESS]`, `[SCHOOL PHONE]`.
5. **`intro.md` + `knowledge_base.md` + `analysis.md` me bhi wahi placeholders bharo** (same names — search karo).
6. **`[CONFIRM]` wali jagah** — jo client ne nahi diya uske liye safe line rehne do ("school office bata degi"). Client se confirm hone par bhar do.
7. **Test copy banao** — `script_test.md` / `intro_test.md` (sample naam: Rakesh / Aarav / class five).

## Placeholders (sab templates me common)

| Placeholder | Kya bharna hai |
|---|---|
| `[SCHOOL NAME]` | School ka poora naam |
| `[CITY]` | City |
| `[CITY, STATE]` | City, State |
| `[AGENT NAME]` | Agent ka naam (female) |
| `[PRINCIPAL NAME]` | Principal ka naam (+ ji) |
| `[SCHOOL TIMINGS]` | School time (e.g. 8:30–2:35) |
| `[SCHOOL ADDRESS]` | School ka address |
| `[SCHOOL PHONE]` | School ka phone |

> `Uniform_Reminder` me `[SCHOOL TIMINGS — spoken]` bhi hai (shabdon me — "साढ़े आठ बजे से...") — wahi bharo.

## Rules (template bharne ke baad bhi)

- **Koi data apne se mat banao** — jo client ne diya bas wahi. Missing → `[CONFIRM]` + safe line.
- Sirf client-approved lines hi bolo; template me jo client lines hain (Uniform/Parent Feedback/Fee) unhe shabd-ba-shabd rakho.
- `{customerName}`, `{studentName}`, `{studentClass}`, `{DueAmount}` vagairah variables single curly + camelCase me hi (underscore nahi).
- English honorific (Sir/Ma'am) — 0 baar. Sirf "ji" ya bina address.
- Script line count 595 se kam (target 590).
- Bharna ke baad ek baar check: `[SCHOOL NAME]`, `[AGENT NAME]` jaisa koi placeholder bacha to nahi.
