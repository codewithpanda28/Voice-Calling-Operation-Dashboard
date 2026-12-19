# [SCHOOL NAME] — CLIENT FACTS

> Sirf yahi data script me jayega. Jo yahan nahi, wo `[CONFIRM]`.

## Client ne diya
| Cheez | Value |
|---|---|
| School ka naam | [SCHOOL NAME] |
| Call type | Outbound fee reminder (parents) |
| Call goal | **Fee** |
| Agent ka naam | **[AGENT NAME]** (female) |
| Opening line | "Namaskar, main [SCHOOL NAME] se bol rahi hoon" |
| Language | Hinglish |

## Variables (engine se)
| Variable | Kya | Status |
|---|---|---|
| `{customerName}` | father / parent ka naam | engine placeholder ✅ |
| `{customerPhone}` | parent ka phone (reference, bolna nahi) | ⚠️ engine replace nahi karta |
| `{studentName}` | bachche ka naam | ⚠️ engine replace nahi karta — literal aaye to "bachche" |
| `{studentClass}` | bachche ki class | engine me `product_name` ka alias chahiye |
| `{DueAmount}` | due amount | engine me `order_amount` ka alias chahiye |

## Variable → script mapping (verified, engine code se)
| Script me | Variable |
|---|---|
| father / parent ka naam | `{customerName}` |
| parent ka phone | `{customerPhone}` |
| bachche ka naam | `{studentName}` |
| bachche ki class | `{studentClass}` |
| due amount | `{DueAmount}` |

## [CONFIRM] — client se lena hai
1. School ka poora address
2. School office ka phone number
3. Fee due date / last date
4. Late fee ka rule (hai? kitni?)
5. Discount / scholarship rule
6. Partial payment allowed hai ya nahi
7. Online payment link / UPI
8. Accounts office timing
9. Receipt verify karne ka process
10. Bachche ka naam variable chahiye ya nahi
11. Calling hours (kis time call karna hai)
12. Recording / consent ka process
13. **Student name chahiye ya nahi?** Engine me sirf `{customerName}` (father), `{studentClass}` (class), `{DueAmount}` hain — bachche ka naam alag variable me nahi aata. Chahiye to: (a) `product_name` me "class paanch – naam" bhejo, ya (b) engine me naya studentName field add karwao (code change).
