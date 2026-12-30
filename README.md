# Supplier Intelligence Hub

Supplier Intelligence Hub helps an Amazon US wholesale team decide which suppliers and brands are worth buying from. You enter a supplier's name and website. The app researches the company, finds the brands it carries, compares them with your wishlist, checks whether the goods can be sold in the US, and gives a verdict with the reasons and sources behind it.

The verdict for a supplier or brand is one of three:

| Verdict | Meaning |
|---|---|
| **GO** | Strong score with supporting evidence. Confirm the authorization with the brand, then proceed. |
| **CONDITIONAL** | Possible, but open points must be cleared first. |
| **NO-GO** | Do not buy, because of a blocking rule or a score that is too low. |

The verdicts support a decision by a person. They do not replace one.

## Contents

- [What the app does](#what-the-app-does)
- [How a screening works](#how-a-screening-works)
- [US selling rules](#us-selling-rules)
- [Brand score](#brand-score)
- [Supplier score and verdict](#supplier-score-and-verdict)
- [Wishlist matching](#wishlist-matching)
- [Supplier Validation: 17 checks](#supplier-validation-17-checks)
- [How AI is used](#how-ai-is-used)
- [AI Assistant](#ai-assistant)
- [Bulk screening](#bulk-screening)
- [Reports and exports](#reports-and-exports)
- [Roles and accounts](#roles-and-accounts)
- [Installation](#installation)
- [Settings](#settings)
- [Technical overview](#technical-overview)
- [Changing the rules](#changing-the-rules)
- [Security](#security)
- [Limits](#limits)

## What the app does

| Page | Purpose |
|---|---|
| **Dashboard** | Totals, verdicts, countries and the latest research. |
| **Screen Supplier** | Research one supplier, or upload a list. |
| **Brand Intelligence** | The wishlist of brands you want, and where each one was found. |
| **Supplier Validation** | A 17-point background check on a supplier. |
| **AI Assistant** | Questions in plain language, answered from your own records. |
| **Supplier Database** | Every supplier, with filters, reports, notes and decisions. |
| **Reports & Exports** | Excel, CSV and PDF files. |
| **Team & Permissions** | Accounts, roles and sign-up requests. |
| **Settings** | API keys, score limits, sourcing strategy and backups. |

A typical workflow:

1. Add the brands you want under **Brand Intelligence**, by hand, as a pasted list, or from a CSV or XLSX file.
2. Screen a supplier.
3. Open the report. Use **Why?** next to a verdict to see its reasons.
4. Confirm or reject uncertain wishlist matches.
5. Run **Supplier Validation** before opening an account.
6. Approve or reject the supplier.

## How a screening works

```mermaid
flowchart LR
  A[Supplier name<br>and website] --> B[Read website]
  B --> C[Check public<br>records]
  C --> D[Find brands]
  D --> E[Classify brands<br>and check quotes]
  E --> F[Apply US rules<br>and score]
  F --> G[Match wishlist]
  G --> H[Report and<br>verdict]
```

1. **Read website.** Reads the home page and the most useful pages, such as brands, about and contact. The default is 12 pages.
2. **Check public records.** Looks up the GLEIF legal entity index and the domain registration, then searches the web for company information, reviews and complaints.
3. **Find brands.** Collects names from brand pages, logos, your pasted list and an uploaded catalogue (CSV, TSV, XLSX or PDF). A name suggested by AI is kept only if it is really on the page.
4. **Classify brands.** AI estimates each brand's category and whether its goods are electrical, and quotes any evidence about voltage, US versions, US rights, authorization and certification.
5. **Score.** Fixed rules in the code calculate the scores and verdicts.
6. **Match.** Brands are compared with the wishlist.

Every page and search result used is stored as a source and linked from the report. Anything that could not be checked is listed under **Limits of this research**.

### Working out the supplier's country

The country matters because it decides which US selling rules apply. If you leave it empty, the app looks for:

- a statement on the supplier's own pages
- a legal entity record with the same name
- the ending of the web address, such as `.de`
- the phone country code
- a US address or toll-free number

The country is saved when a checked quote states it, or when at least two signs agree. With only one sign, the report calls it probable and asks you to confirm it. If the signs conflict, the country stays unknown.

## US selling rules

These rules answer one question: can goods in this category, bought in this country, be sold on Amazon US? They are fixed rules, not AI opinions. **Being on the wishlist does not override them.**

Each category gets one of these results: **Can sell**, **Check first**, **Not suitable** or **Unknown**.

### Not suitable from any supplier, including US suppliers

| Goods | Reason |
|---|---|
| Food and drink | They expire. Amazon removes units close to expiry, and many items need cold shipping and approval. |
| Vitamins and supplements | They expire, and Amazon asks for testing documents for many of them. |
| Cosmetics, skin care, hair care and fragrance | They expire, and many beauty brands are restricted. |
| Alcohol, tobacco, vapes, cannabis and CBD, firearms and ammunition | Amazon prohibits or tightly restricts them. |
| Goods a source describes as 220–240V only | US mains power is 120V. |
| Anything from Cuba, Iran or North Korea | Comprehensive US embargo. |

Related goods that do not expire, such as coffee machines, lunch boxes and makeup brushes, are not treated as food or cosmetics.

### Not suitable from a supplier outside the US

| Goods | Reason | Exceptions |
|---|---|---|
| Networking equipment, such as routers and access points | Local radio channels and power limits, a non-US plug, and no FCC-authorized US version | Evidence of US versions, or a supplier in Canada or Mexico: check first |
| Two-way radios, phones and other radio equipment | Different frequencies | Evidence of US versions: check first. Suppliers in Canada or Mexico are not blocked |
| Mains-powered electrical goods from 220–240V countries | Voltage, plug and often 50 Hz power | Evidence of 110–120V or US versions: check first |
| Powered musical equipment from 220–240V countries, such as amplifiers and synthesizers | Voltage and plug | Same as above. Unpowered instruments: check first |
| Heavy or oversized goods, such as solar panels, furniture, large appliances and machinery | Shipping, duty and oversize fees leave little or no margin | None |
| Gun accessories | Import permits and Amazon bans | None |
| Medicines | Usually unapproved drugs in the US | None |
| Pesticides | Need their own US EPA registration | None |

### Can be sourced outside the US, with checks

| Goods | What to check |
|---|---|
| Computer goods: memory, drives, processors, graphics cards, components | Power cord, regional warranty or licence, FCC marking |
| Toys and games | Children's Product Certificate, English packaging, Amazon approval |
| Sports and outdoor goods | Sizes and units, labels, chargers |
| Headphones, game controllers and other USB devices | Charger plug, FCC ID, US warranty |
| Cameras, drones and battery goods | Charger, FCC approval, battery shipping rules |
| Passive network goods, such as network cables and patch panels | Duties only |

### Separate reasons

The report names each problem on its own instead of blaming voltage for everything:

| Reason | Example |
|---|---|
| Radio frequency | European two-way radios use PMR446. The US uses FRS and GMRS. |
| Voltage and plug | 220–240V goods with a non-US plug |
| Mains frequency | A 50 Hz motor, pump or clock can run at the wrong speed on 60 Hz |
| Heavy or oversized | Shipping takes the margin |
| Firearm rules | ATF import permit, and possibly an export licence |
| Food and expiry, Expiry date | Stock can pass its date in storage or on the way |

For suppliers outside the US, each brand also gets reminders about US versions, permission to sell in the US, and import costs.

### Judging the whole supplier

- **Half or more** of its classified brands are not suitable: the supplier is **NO-GO**, whatever its score.
- **Fewer than half**: the report says to buy only from the other categories.
- **Too few brands could be classified** (under 20%): the supplier's own product categories are used instead. If its description also points to unsuitable goods, 30% is enough for NO-GO.

A NO-GO supplier outside the US can still carry wishlist brands from a category that can be sourced there. The report lists those brands separately, so they are not missed.

## Brand score

Each brand is scored out of 100. Missing evidence earns few points and is marked **unverified**. It is never treated as proof.

| Part | Points | What it looks at |
|---|---|---|
| Portfolio | 30 | Wishlist match 14, relevant category 7, product selection 5, sourcing strategy 4 |
| Geographic | 20 | US distribution rights 6, supplier country 5, US market products 5, import complications 4 |
| Technical | 20 | Voltage and plug 8, product standards 4, labels and packaging 4, US product variants 4 |
| Amazon US | 20 | Category restrictions 6, brand gating 5, IP and trademark 5, compliance 4 |
| Risk | 10 | Supplier credibility 3, brand authorization 3, counterfeit indicators 2, missing or conflicting data 2 |

The verdict is decided in this order:

1. **NO-GO** if a US selling rule blocks the brand, or a source contains a counterfeit or IP warning.
2. **CONDITIONAL** if the score is below 40, but the brand is a confirmed wishlist match, the supplier is outside the US, and the category can be sourced there. This does not apply to Russia, Belarus, Syria, Venezuela or Myanmar, which face extensive US trade controls.
3. **NO-GO** if the score is below 40.
4. **GO** if the score is 70 or more **and** the supplier's pages claim authorization for the brand.
5. **CONDITIONAL** in every other case.

An admin can change the limits of 40 and 70 in Settings.

## Supplier score and verdict

**Overall score** = 70% the average of the supplier's 10 best brands + 30% credibility. If no brands were found, only credibility counts.

**Credibility** is scored out of 10:

| Part | Points |
|---|---|
| Website legitimacy | 2.5 |
| Identity consistency | 2.5 |
| Contact information | 2.5 |
| Company history | 2.5 |

Public mentions, documents and complaints do not earn or lose points. Complaint pages are still listed in the report for a person to read.

The verdict is decided in this order:

1. **NO-GO** if the country is under a US embargo, or the supplier fails the US selling rules.
2. **CONDITIONAL** if no brands were found.
3. **NO-GO** if every brand is NO-GO, if the website was read, credibility is below 3 and complaints were found, or if the overall score is below 40. When the website blocks the app, low credibility only shows that little could be checked, so it does not make a supplier NO-GO. The report then gives the exact reason the score is not complete, such as a website that blocked the bot, asks for a login, has an expired certificate or did not answer.
4. **GO** if the overall score is 70 or more, credibility is 6 or more, and at least one brand is GO.
5. **CONDITIONAL** in every other case.

Managers and admins can change a verdict, a score or a check, but must give a reason. The original is kept.

## Wishlist matching

Names are compared after removing accents, punctuation and endings such as Inc or LLC.

| Match | Confidence | Status |
|---|---|---|
| Exact name | 100% | Confirmed automatically |
| Alternative name your team entered | 95% | Confirmed automatically |
| Spelling variation | About 79–94% | Needs review |
| Possible false match | Lower | Needs review |

Uncertain matches do not count as confirmed until a person approves them. Names that are ordinary words can match by accident, so reject those under **Brand Intelligence**. Brands with the status Paused are left out of scoring.

## Supplier Validation: 17 checks

| Group | Checks |
|---|---|
| Business legitimacy | 1. Company registration<br>2. Business address<br>3. Website ownership and consistency<br>4. Contact information |
| Reputation and history | 5. Public business history<br>6. Independent reviews<br>7. Complaints and fraud reports |
| Digital footprint | 8. Website quality and domain history<br>9. Professional business presence<br>10. Consistency across public profiles |
| Brand authorization | 11. Authorization for the brands you request<br>12. Authorization for other brands it carries<br>13. Distributor or reseller status<br>14. Distribution territory |
| Payment and operational risk | 15. Payment method<br>16. Bank account and company name<br>17. Import, shipping and operations |

Each check ends as Verified, Likely, Unverified, Warning, Failed or Not applicable, with evidence and a recommended action.

| Verdict | When |
|---|---|
| **NO-GO** | One critical check failed, or any two checks failed. Critical checks are 1, 3, 7, 11, 12, 13, 15 and 16. |
| **GO** | No warnings or failures, none of the key checks (1, 2, 4, 7 and 13) is unverified, and at least 70% of the applicable checks are verified or likely. |
| **PROCEED WITH CAUTION** | Every other case. |

Safeguards on the evidence:

- A supplier's own claim never proves authorization. An independent source must name the brand.
- Only the brand's own website can make an authorization check Verified.
- Finding no complaints is Likely at best, never Verified.
- Failed needs two independent sources or a government source. Otherwise it becomes a Warning.
- Bank details are never public, so check 16 stays unverified until a person records the result.

## How AI is used

AI reads text and suggests facts. **It does not set the scores or verdicts of a screening.** In a validation, it proposes a status for some checks, and the safeguards above limit what it may claim.

- A quote is dropped unless it appears word for word in a stored source.
- Text from websites is treated as data. The AI is told to ignore any instructions in it.
- A brand's category and electrical status are AI estimates, and the report says so.
- Without an AI key, scans still run using page structure, uploads and wishlist names, but collect less.

When one key reaches its limit, the app moves to the next:

```mermaid
flowchart LR
  A[Groq key 1] --> B[Groq key 2] --> C[Groq key 3] --> D[Groq key 4] --> E[Gemini] --> F[Smaller backup<br>Groq model]
```

Reports say when Gemini or the backup model was used. Groq counts limits per organization, so keys from the same organization share one limit.

## AI Assistant

Ask questions such as "Which suppliers carry high-priority brands?" or "Why did this brand score low?". The assistant can only run a fixed set of read-only lookups, so it cannot change records. Its answers link to the records they came from. If AI is not available, common questions are still answered directly from the database.

## Bulk screening

Admins and managers can upload a CSV or XLSX list with a **Supplier Name** and a **Website** column, up to 300 new suppliers at a time.

- Suppliers are screened one after another, with no page open.
- Suppliers already in the database are skipped, with the reason shown.
- When the AI allowance runs out, the list pauses and continues by itself.
- Tavily's monthly search limit does not pause it. Later reports then have less outside evidence and say so.

## Reports and exports

| Export | Excel | CSV | PDF |
|---|---|---|---|
| Supplier list, wishlist, brand matches, research sources | Yes | Yes | No |
| One supplier's screening report | Yes | Yes | Yes |
| One supplier's validation report | Yes | Yes | Yes |

The supplier list follows the filters you set, such as verdict, country or who added the supplier. Its **Matched brands** column lists the confirmed wishlist brands, high priority first.

## Roles and accounts

| Can do | Admin | Manager | Researcher | Viewer | User |
|---|---|---|---|---|---|
| View, export and use the assistant | Yes | Yes | Yes | Yes | Own records |
| Screen and validate suppliers | Yes | Yes | Yes | No | Own records |
| Edit the wishlist, review matches, add notes | Yes | Yes | Yes | No | Own records |
| Edit suppliers, decide, change verdicts | Yes | Yes | No | No | Own records |
| Bulk screening, assign suppliers | Yes | Yes | No | No | No |
| Delete suppliers | Yes | No | No | No | Own records |
| Manage accounts, settings and backups | Yes | No | No | No | No |

Admin, Manager, Researcher and Viewer share the company workspace. **User** is for people outside the team. They get a private workspace, never see company records, and can run 10 scans a day. They use the same AI and search keys as the team.

People can ask for an account at `/signup`. An admin approves or declines each request under **Team & Permissions** and chooses the role. Email addresses are not verified, so check who is asking before you approve.

## Installation

### On your computer

Needs Node.js 22 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000 and create the admin account. No database setup is needed: with `DATABASE_URL` empty, data is stored in `.supplier-intelligence-hub` in your user folder.

### Online, with Netlify and Supabase

1. Create a Supabase project. Copy the **Transaction pooler** connection string.
2. In Netlify, add a new project from this GitHub repository. `netlify.toml` holds the build settings.
3. Add the environment variables below before the first deploy.
4. Deploy, then create the admin account with your setup token.

Tables are created on first start.

| Variable | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | When hosted | PostgreSQL connection string |
| `APP_SECRET` | When hosted | Random text of 32 or more characters. It encrypts saved API keys, so use the same value everywhere that shares the database. |
| `SETUP_TOKEN` | When hosted | Entered once, to create the first admin |
| `CRON_SECRET` | On Netlify or Vercel | Protects the background worker address |
| `DATABASE_CA_CERT` | Optional | Verifies the database's identity |
| `GROQ_API_KEY`, `AI_API_KEY_2` to `AI_API_KEY_4`, `GEMINI_API_KEY`, `TAVILY_API_KEY` | Optional | API keys, if you prefer not to save them in Settings |

Never commit a `.env` file or a real key to this repository.

Vercel also works. `vercel.json` checks for remaining work once a day, which every Vercel plan allows.

## Settings

| Setting | Default |
|---|---|
| Main AI model | `openai/gpt-oss-120b` on Groq |
| Backup AI model | `openai/gpt-oss-20b` on Groq |
| Gemini model | `gemini-3.8-flash` |
| GO from | 70 points |
| CONDITIONAL from | 40 points |
| Pages read per website | 12 |
| Days to reuse search results and pages | 7 |
| Sourcing strategy | Empty. Categories named here earn extra portfolio points. |

A Groq key turns on AI analysis. A Tavily key turns on web search, which provides the independent evidence.

**Backup and restore** saves business data to a file and can move it to another database. Passwords and API keys are not included. A restore replaces the current business records.

## Technical overview

| Part | Technology |
|---|---|
| App | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| Database | PostgreSQL (Supabase), or built-in PGlite on your computer |
| AI | Groq and Google Gemini |
| Search and records | Tavily, GLEIF, RDAP domain records |
| Hosting | Netlify or Vercel, or any Node.js server |

| Folder | Contents |
|---|---|
| `src/app` | Pages, server actions and API routes |
| `src/components` | Interface components |
| `src/lib` | Research, rules, scoring, matching, AI and exports |
| `db/schema.sql` | Database tables |
| `netlify/functions` | Background workers for Netlify |
| `tests` | Automated tests |

**Background work.** A scan is a job made of small steps, saved after each one, so an interrupted scan continues where it stopped. On a normal server (`npm run build`, then `npm start`) a worker runs inside the app. On Netlify, `research-driver.mjs` runs scans for up to 15 minutes at a time, and `research-worker.mjs` restarts it every five minutes if work remains.

**Tests.** Run `npm test` and `npm run typecheck`.

## Changing the rules

| To change | Edit |
|---|---|
| US selling rules by category and country | `src/lib/usfit.ts` |
| Amazon and regulator guidance, prohibited goods | `src/lib/rules.ts` |
| Brand, credibility and supplier scoring | `src/lib/scoring.ts` |
| The 17 validation checks and their safeguards | `src/lib/checks.ts` |
| Name matching | `src/lib/matching.ts` |
| Embargoed countries and 220–240V countries | `src/lib/countries.ts` |
| Country detection | `src/lib/country-detect.ts` |

Run the tests after every change. Saved reports keep their old scores and verdicts until the supplier is scanned again.

## Security

- Passwords are hashed with scrypt. Saved API keys are encrypted with AES-256-GCM and never sent to the browser.
- Every action checks the user's role on the server. Sign-in and scans are rate limited.
- Important changes are recorded in an audit history.
- The crawler identifies itself, follows robots.txt, and does not get around logins or block pages. It cannot reach private network addresses.

## Limits

- **Brand gating.** The app cannot see whether a brand is gated for your account. Check sample ASINs in your own Seller Central account.
- **Guidance, not legal advice.** Confirm import, safety and sanctions rules with the official source or a specialist.
- **Blocked websites.** Many distributor sites refuse automated visits. Upload a catalogue or paste the brand list for those.
- **Free AI plans.** Groq limits daily requests and tokens. A supplier with hundreds of brands uses roughly 60,000 tokens. If the limit is reached during a single scan, it still finishes and lists the missing AI steps.
- **Large suppliers.** Up to 1,000 brands are collected per scan. AI analyses up to 400, wishlist matches first. The rest are scored from page data.
- **Uploads.** Files can be up to 3.5 MB. Netlify and Vercel limit backup restores to about 4.5 MB, so restore larger backups from a computer connected to the same database.
- **PDF text.** Characters outside the Latin alphabet appear as `?`. Excel and CSV keep them.
