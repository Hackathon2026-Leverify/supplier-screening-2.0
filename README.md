# Supplier Intelligence Hub

Supplier screening, brand matching and due diligence for an Amazon US wholesale team.

## Run it on your computer

Needs Node.js 22 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000 and create the admin account. Data is stored in `.supplier-intelligence-hub` in your user folder. No other account is needed.

Add your Groq key and a Tavily search key under **Settings**. Without them, scans still run but collect less evidence and say so.

## Put it online (Netlify and Supabase)

1. Create a Supabase project. Copy the **Transaction pooler** connection string.
2. In Netlify, add a new project from this GitHub repository. `netlify.toml` holds the build settings.
3. Add `DATABASE_URL`, `APP_SECRET`, `SETUP_TOKEN` and `CRON_SECRET` as environment variables before the first deploy. See `.env.example`. Use the same `APP_SECRET` everywhere that shares the database, or saved API keys cannot be read.
4. Deploy and sign in. On a new database, create the admin account with your setup token.

Tables are created on first start. To move data between databases, use **Settings > Backup and restore**. API keys and passwords are not in backups.

### Accounts

People can ask for an account at `/signup`. An admin approves or declines each request under **Team & Permissions** and chooses the access level. Manager, Researcher and Viewer share the company workspace. **User** is for people outside the team: they get a private workspace and never see company records. They use the same AI and search keys, limited to 10 scans a day each. Email addresses are not verified, so check who is asking before you approve.

### Background research

On a normal server (`npm run build`, then `npm start`) a worker runs inside the app. On Netlify, starting a scan starts the background function `netlify/functions/research-driver.mjs`, which keeps it going with no page open for up to 15 minutes. `netlify/functions/research-worker.mjs` starts it again every five minutes in case work remains.

Vercel also works. `vercel.json` checks once a day, which every Vercel plan allows.

## How results are produced

- Scores and verdicts come from fixed rules in `src/lib/scoring.ts` and `src/lib/checks.ts`, not from the AI.
- AI reads sources and proposes facts. A quote is dropped unless it appears in the stored source.
- A supplier's own claim never counts as proof of brand authorization.
- Only exact names and aliases your team entered are confirmed matches. Others wait for review.
- The crawler identifies itself, follows robots.txt and does not get around logins or block pages. Many distributor sites refuse automated visits, so upload a catalogue or paste the brand list for those.

## Limits

- Uploads are limited to 3.5 MB. Netlify and Vercel also limit backup restores to about 4.5 MB, so restore larger backups from a computer connected to the same database.
- PDF reports show characters outside the Latin alphabet as `?`. Excel and CSV keep them.
- The AI analyses up to 400 brands per scan, wishlist matches first. The rest are scored from page data.
- Groq's free plan has daily request and token limits. A supplier with hundreds of brands uses roughly 60,000 tokens, so expect only a few such scans a day. When the limit is reached, the scan still finishes and says which AI steps are missing. Scan again later to fill them in. When Groq key 1 reaches its limit, the app moves on to Groq keys 2, 3 and 4, then Gemini, then the smaller backup model. Reports say when Gemini or the backup model was used. Groq counts limits per organization, so keys from one organization share the same limit.

## Tests

`npm test` and `npm run typecheck`

## Bulk screening

An admin or manager can upload a CSV or XLSX list with a Supplier Name and a Website column under **Screen Supplier**, up to 300 suppliers at a time. The scans run one after another. Suppliers already in the database are skipped. When the AI allowance runs out, the list pauses and continues by itself. Tavily's monthly search limit does not pause it: later reports then have less outside evidence and say so.
