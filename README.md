# Supplier Intelligence Hub

Supplier screening, brand matching and due diligence for an Amazon US wholesale team.

## Run it on your computer

Needs Node.js 22 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000 and create the admin account. Data is stored in `.supplier-intelligence-hub` in your user folder. No other account is needed.

Add your Groq key and a search key (Tavily, Serper or Brave) under **Settings**. Without them, scans still run but collect less evidence and say so.

## Put it online (Vercel and Supabase)

1. Create a Supabase project. Copy the **Transaction pooler** connection string.
2. Import this repository in Vercel.
3. Set `DATABASE_URL`, `APP_SECRET`, `SETUP_TOKEN` and `CRON_SECRET`. See `.env.example`.
4. Deploy, open the site and create the admin account with your setup token.

Tables are created on first start. To move local data online, use **Settings > Backup and restore**. API keys and passwords are not in backups.

### Background research

On a normal server (`npm run build`, then `npm start`) a worker runs inside the app. On Vercel or Netlify, research advances after each request and while a progress page is open. `/api/cron/worker` picks up anything left over. `vercel.json` calls it once a day, which every Vercel plan allows. On a paid plan, change the schedule to `* * * * *` so scans finish with no page open. On Netlify, call the address from a scheduler with the header `Authorization: Bearer <CRON_SECRET>`.

## How results are produced

- Scores and verdicts come from fixed rules in `src/lib/scoring.ts` and `src/lib/checks.ts`, not from the AI.
- AI reads sources and proposes facts. A quote is dropped unless it appears in the stored source.
- A supplier's own claim never counts as proof of brand authorization.
- Only exact names and aliases your team entered are confirmed matches. Others wait for review.
- The crawler identifies itself, follows robots.txt and does not get around logins or block pages. Many distributor sites refuse automated visits, so upload a catalogue or paste the brand list for those.

## Limits

- Uploads are limited to 3.5 MB. Vercel also limits backup restores to about 4.5 MB, so restore larger backups from a computer connected to the same database.
- PDF reports show characters outside the Latin alphabet as `?`. Excel and CSV keep them.
- The AI analyses up to 150 brands per scan, wishlist matches first. The rest are scored from page data.
- Groq's free plan allows few requests per day. Check your limit before scanning many suppliers.

## Tests

`npm test` and `npm run typecheck`
