const https = require('https');
const fs = require('fs');
const axios = require('axios');

// -----------------------------
// Google Sheets Auth
// Uses the same service account approach as the data refresh script.
// Requires GOOGLE_SERVICE_ACCOUNT_JSON and GOOGLE_SHEET_ID in .env
// -----------------------------
async function getGoogleAccessToken() {
  const path = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || './service-account.json';
  const key = JSON.parse(fs.readFileSync(path, 'utf8'));

  const now = Math.floor(Date.now() / 1000);
  const claim = {
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  };

  const { createSign } = require('crypto');
  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const header = { alg: 'RS256', typ: 'JWT' };
  const signingInput = `${encode(header)}.${encode(claim)}`;
  const sign = createSign('RSA-SHA256');
  sign.update(signingInput);
  const jwt = `${signingInput}.${sign.sign(key.private_key, 'base64url')}`;

  const postData = `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`;

  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'oauth2.googleapis.com',
      path: '/token',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData),
      },
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        const parsed = JSON.parse(data);
        if (!parsed.access_token) reject(new Error('Auth failed: ' + JSON.stringify(parsed)));
        else resolve(parsed.access_token);
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

// -----------------------------
// Fetch all rows from the sheet
// Returns an array of objects keyed by header row
// -----------------------------
async function fetchSheetRows(accessToken) {
  const sheetId = process.env.GOOGLE_SHEET_ID;
  if (!sheetId) throw new Error('GOOGLE_SHEET_ID is not set in .env');

  return new Promise((resolve, reject) => {
    const path = `/v4/spreadsheets/${sheetId}/values/Sheet1?majorDimension=ROWS`;
    const req = https.request({
      hostname: 'sheets.googleapis.com',
      path,
      method: 'GET',
      headers: { 'Authorization': `Bearer ${accessToken}` },
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) return reject(new Error(JSON.stringify(parsed.error)));

          const [headers, ...rows] = parsed.values || [];
          if (!headers) return resolve([]);

          // Normalize header names (lowercase, trim)
          const normalizedHeaders = headers.map(h => h.toLowerCase().trim());

          const objects = rows.map(row => {
            const obj = {};
            normalizedHeaders.forEach((h, i) => {
              obj[h] = row[i] ?? '';
            });
            return obj;
          });

          resolve(objects);
        } catch (err) {
          reject(new Error('Failed to parse Sheets response: ' + err.message));
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

// Cache the sheet data for the lifetime of the process so repeated requests
// within the same server session don't hammer the Sheets API.
// Call refreshSheetCache() to force a reload (e.g. on a schedule).
let _sheetCache = null;
let _cacheLoadedAt = null;
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

async function getSheetData() {
  const now = Date.now();
  if (_sheetCache && _cacheLoadedAt && (now - _cacheLoadedAt) < CACHE_TTL_MS) {
    return _sheetCache;
  }
  const accessToken = await getGoogleAccessToken();
  _sheetCache = await fetchSheetRows(accessToken);
  _cacheLoadedAt = now;
  console.log(`[sheets] Loaded ${_sheetCache.length} rows from Google Sheets`);
  return _sheetCache;
}

// -----------------------------
// Address matching
// Normalizes both strings and checks if one contains the other,
// so "123 Main St" matches "123 Main St, Chicago, IL 60614"
// -----------------------------
function normalizeAddr(str) {
  return str.toLowerCase().replace(/[.,#]/g, '').replace(/\s+/g, ' ').trim();
}

function addressesMatch(queryAddr, sheetAddr) {
  const a = normalizeAddr(queryAddr);
  const b = normalizeAddr(sheetAddr);
  return a === b || b.startsWith(a) || a.startsWith(b);
}

// -----------------------------
// Parse open_houses_schedule string from the sheet into structured objects
// Format written by the data refresh script:
//   "Mar 22, 2026 1:00 PM - 4:00 PM; Mar 23, 2026 11:00 AM - 1:00 PM"
// -----------------------------
function parseOpenHouses(scheduleStr) {
  if (!scheduleStr) return [];

  return scheduleStr.split(';').map(s => s.trim()).filter(Boolean).map(entry => {
    // e.g. "Mar 22, 2026 1:00 PM - 4:00 PM"
    const match = entry.match(/^(.+?)\s+(\d{1,2}:\d{2}\s*[AP]M)\s*-\s*(\d{1,2}:\d{2}\s*[AP]M)$/i);
    if (match) {
      const [, datePart, startTime, endTime] = match;
      return {
        date: datePart.trim(),
        startTime: startTime.trim(),
        endTime: endTime.trim(),
        raw: entry,
      };
    }
    return { date: null, startTime: null, endTime: null, raw: entry };
  });
}

// -----------------------------
// Lookup a single address against the sheet rows
// -----------------------------
function lookupInSheet(address, rows) {
  const result = {
    address,
    found: false,
    openHouses: [],
    price: null,
    beds: null,
    baths: null,
    sqft: null,
    neighborhood: null,
    url: null,
    photo: null,
    lat: null,
    lng: null,
    error: null,
  };

  const row = rows.find(r => addressesMatch(address, r['address'] || ''));

  if (!row) return result;

  result.found = true;
  result.price = row['price'] ? Number(row['price']) || row['price'] : null;
  result.beds = row['beds'] || null;
  result.baths = row['baths_full'] || null;
  result.sqft = row['sqft'] ? Number(row['sqft']) || null : null;
  result.neighborhood = row['neighborhood'] || null;
  result.url = row['url'] || null;
  result.photo = row['primary_photo'] || null;
  result.openHouses = parseOpenHouses(row['open_houses_schedule']);

  // Coordinates aren't stored in the sheet — geocode fallback handles it below
  result.lat = null;
  result.lng = null;

  return result;
}

// -----------------------------
// Geocode fallback (unchanged)
// -----------------------------
async function geocodeAddress(address) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1`;
    const resp = await axios.get(url, { headers: { 'User-Agent': 'OpenHouseScheduler/1.0' } });
    const hit = resp.data?.[0];
    return hit ? { lat: parseFloat(hit.lat), lng: parseFloat(hit.lon) } : { lat: null, lng: null };
  } catch {
    return { lat: null, lng: null };
  }
}

// -----------------------------
// Batch Lookup (same signature as before — server.js unchanged)
// -----------------------------
async function lookupOpenHouses(addresses) {
  // Load sheet data once for the whole batch
  let rows;
  try {
    rows = await getSheetData();
  } catch (err) {
    // If the sheet is unreachable, return error results for every address
    return addresses.map(address => ({
      address,
      found: false,
      openHouses: [],
      price: null, beds: null, baths: null, sqft: null,
      neighborhood: null, url: null, photo: null, lat: null, lng: null,
      error: 'Could not load sheet data: ' + err.message,
    }));
  }

  const results = [];

  for (let i = 0; i < addresses.length; i++) {
    const addr = addresses[i].trim();
    if (!addr) continue;

    const result = lookupInSheet(addr, rows);

    // Geocode if coords are missing (sheet doesn't store them)
    if (!result.lat) {
      const coords = await geocodeAddress(addr);
      result.lat = coords.lat;
      result.lng = coords.lng;
    }

    results.push(result);

    // Small delay between geocode calls to respect Nominatim rate limit
    if (i < addresses.length - 1) {
      await new Promise(r => setTimeout(r, 600));
    }
  }

  return results;
}

module.exports = { lookupOpenHouses };