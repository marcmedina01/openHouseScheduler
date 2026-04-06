# 🏠 Open House Scheduler

An AI-powered web app where users enter home addresses and get an organized open house schedule with a map, conflict detection, and driving route suggestions.

## Features

- **Address lookup** — scrapes Realtor.com for open house times for any address
- **AI schedule generation** — Claude organizes visits by day/time, flags conflicts, groups nearby homes
- **Map view** — plots all listings with Google Maps (or OpenStreetMap fallback)
- **Conflict detection** — warns about overlapping or back-to-back visits
- **Priority matching** — highlights listings that match your stated preferences
- **Route tips** — suggests an efficient driving order

---

## Quick Start

### 1. Clone / download

```bash
cd open-house-scheduler
npm install
```

### 2. Set up environment variables

```bash
cp .env.example .env
```

Edit `.env`:

```env
OPENAI_API_KEY=sk-...              # Required for AI schedule
GOOGLE_MAPS_API_KEY=AIza...        # Optional but recommended
PORT=3000
```

**Getting API keys:**
- **OpenAI**: https://platform.openai.com/api-keys
- **Google Maps**: https://console.cloud.google.com → Enable **Maps JavaScript API**, **Geocoding API**, **Directions API** → Create credentials

### 3. Run

```bash
npm start
```

Open http://localhost:3000

---

## API Keys

### Without Google Maps key
The app still works — it uses an OpenStreetMap embed as fallback. You won't get geocoded markers for each address.

### Without OpenAI key
A basic schedule is generated using raw scraped data (no conflict detection, route tips, or preference matching).

---

## How it works

1. User enters addresses → clicks "Build my schedule"
2. Server scrapes Realtor.com for each address, extracting:
   - Open house dates & times
   - Price, beds, baths, sqft
   - Coordinates (for mapping)
3. Listings are sent to Claude which generates:
   - A day-by-day sorted schedule
   - Conflict flags (overlapping times)
   - Route tips (grouping nearby homes)
   - Highlights for listings matching preferences
4. Results render with an interactive map + schedule cards

---

## Deployment

### Railway / Render / Fly.io

1. Push to GitHub
2. Connect repo to Railway/Render
3. Set environment variables in the platform dashboard
4. Deploy

### Heroku

```bash
heroku create your-app-name
heroku config:set ANTHROPIC_API_KEY=your_key
heroku config:set GOOGLE_MAPS_API_KEY=your_key
git push heroku main
```

### Self-hosted (with PM2)

```bash
npm install -g pm2
pm2 start server.js --name open-house-scheduler
pm2 save
pm2 startup
```

---

## Notes on Realtor.com scraping

- The scraper is rate-limited (800ms between requests) to be polite
- Realtor.com's page structure can change — if lookups fail, open house data will be minimal
- For production use, consider the **Realtor.com API** (requires partner access) or **RapidAPI** Realtor.com endpoints
- Max 10 addresses per request

---

## Folder structure

```
open-house-scheduler/
├── server.js          # Express server + API routes
├── src/
│   ├── scraper.js     # Realtor.com scraper
│   └── scheduler.js   # Claude AI schedule generator
├── public/
│   └── index.html     # Frontend (single page)
├── .env.example       # Environment variable template
└── package.json
```
