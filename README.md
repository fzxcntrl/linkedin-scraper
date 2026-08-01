# LinkedIn Lead Capture — Demo Chrome Extension

Captures Name, Designation, Company, and Location from LinkedIn search-results
pages and profile pages you're already viewing, then exports everything to a
clean `.xlsx` file.

## How to install (Load unpacked)

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select this folder (`linkedin-scraper`)
5. Pin the extension icon to your toolbar

## How to demo it

1. Log into LinkedIn normally in Chrome
2. Go to a **People search results** page
   (e.g. `linkedin.com/search/results/people/?keywords=marketing manager`)
   — or open any individual **profile page**
3. Click the extension icon → **Scan This Page**
4. Scroll down / go to the next page of results / open more profiles →
   **Scan This Page** again each time (it merges and de-duplicates by
   profile URL automatically)
5. Click **Export to Excel** → downloads `linkedin_leads_<date>.xlsx` with
   columns: Name, Designation, Company, Location, Profile URL, Captured At,
   Source

## Files

- `manifest.json` — extension config (Manifest V3)
- `content.js` — reads the data already rendered on the LinkedIn page in your
  own session (no external requests, no login-bypass, no API calls to
  LinkedIn's backend)
- `popup.html` / `popup.js` — the toolbar UI: scan, export, clear
- `xlsx.full.min.js` — SheetJS library, used to build the `.xlsx` file
  entirely in the browser
- `icons/` — placeholder icons, swap for branded ones later

## Known limitations (worth being upfront about)

- **LinkedIn's markup changes often.** The selectors in `content.js` are
  written to be resilient (structural patterns, not brittle class names),
  but LinkedIn ships frequent UI updates, so this needs occasional
  maintenance.
- **This reads only what's rendered on screen.** It does not paginate,
  auto-scroll, or auto-click through results — that's intentional. Full
  automation (auto-scrolling hundreds of profiles per hour) is what gets
  LinkedIn accounts rate-limited or restricted. This tool is built as a
  "scan what I'm looking at" assistant, not a bot.
- **Terms of Service:** scraping LinkedIn's pages, even manually assisted
  like this, is against LinkedIn's User Agreement. It's a common pattern
  (Sales Navigator export tools, Evaboot, PhantomBuster, Dux-Soup, etc. all
  do variations of this), but worth naming clearly in the interview so
  there are no surprises — and worth pairing with sensible rate limits if
  this goes into real use, so client accounts don't get flagged.
- No phone numbers or emails are captured — LinkedIn doesn't expose those on
  standard profile/search pages, so any "contact number" field would need a
  separate enrichment step (e.g. a verified data provider), not scraping.

## Possible next steps if they want to move forward

- Auto-scroll with randomized delays to reduce detection risk
- CSV export in addition to Excel
- CRM push (Zoho/Salesforce/HubSpot API) directly from the popup, since
  that's the stack they mentioned using
- De-dup against existing CRM contacts before export
