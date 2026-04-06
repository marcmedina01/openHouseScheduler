require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const { lookupOpenHouses } = require('./src/scraper');
const { generateSchedule } = require('./src/scheduler');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: '1.0.0' });
});

// Main endpoint: look up open houses for a list of addresses
app.post('/api/schedule', async (req, res) => {
  const { addresses, preferences } = req.body;

  if (!addresses || !Array.isArray(addresses) || addresses.length === 0) {
    return res.status(400).json({ error: 'Please provide an array of addresses.' });
  }
  if (addresses.length > 10) {
    return res.status(400).json({ error: 'Maximum 10 addresses per request.' });
  }

  try {
    // 1. Look up open house info for each address
    const listings = await lookupOpenHouses(addresses);

    // 2. Use AI to generate an optimized schedule
    const schedule = await generateSchedule(listings, preferences || '');

    res.json({
      success: true,
      listings,
      schedule,
      generatedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('Schedule error:', err.message);
    res.status(500).json({ error: err.message || 'Failed to generate schedule.' });
  }
});

app.listen(PORT, () => {
  console.log(`\n🏠 Open House Scheduler running at http://localhost:${PORT}\n`);
});
