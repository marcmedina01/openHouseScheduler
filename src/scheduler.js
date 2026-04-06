const { OpenAI } = require('openai');

async function generateSchedule(listings, preferences) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    // Return a basic schedule without AI
    return buildBasicSchedule(listings);
  }

  const openai = new OpenAI({ apiKey });

  const listingsSummary = listings.map((l, i) => {
    const oh = l.openHouses?.length
      ? l.openHouses.map(o => `${o.date || ''} ${o.startTime || ''}-${o.endTime || ''} ${o.raw || ''}`).join('; ')
      : 'No open house found';

    return `${i + 1}. ${l.address}
   Price: ${l.price ? formatPrice(l.price) : 'N/A'}
   Beds/Baths: ${l.beds || '?'}bd / ${l.baths || '?'}ba
   Sqft: ${l.sqft ? l.sqft.toLocaleString() : 'N/A'}
   Neighborhood: ${l.neighborhood || 'N/A'}
   Open Houses: ${oh}
   ${l.error ? `[Lookup error: ${l.error}]` : ''}`;
  }).join('\n\n');

  const prompt = `You are a home-buying assistant helping someone plan their open house visits.

Here are the listings they want to visit:

${listingsSummary}

Buyer preferences: ${preferences || 'Not specified'}

Please create:
1. A day-by-day open house schedule, sorted by date and time
2. Flag any time conflicts (overlapping visits or back-to-back with <30 min travel time)
3. Group nearby addresses together for an efficient driving route
4. Highlight which homes best match the stated preferences (if any)
5. For each listing, include a one-line note on why it's worth visiting or any concerns

Format your response as JSON with this structure:
{
  "summary": "Brief 2-sentence overview of the schedule",
  "days": [
    {
      "date": "Saturday, March 22",
      "visits": [
        {
          "address": "123 Main St",
          "time": "11:00 AM – 1:00 PM",
          "note": "One-line reason/concern",
          "conflict": false,
          "conflictNote": null,
          "highlight": true,
          "highlightReason": "Matches budget and 3bd requirement"
        }
      ],
      "routeTip": "Start on the north side and work south to avoid backtracking"
    }
  ],
  "noOpenHouse": ["123 Elm St — no open house scheduled"],
  "tips": ["Tip 1", "Tip 2"]
}

If open house dates/times are missing or unclear for a listing, still include it in noOpenHouse with a note.
Return ONLY valid JSON, no markdown.`;

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o',
      max_tokens: 2000,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }]
    });

    const text = response.choices[0]?.message?.content || '';
    return JSON.parse(text);
  } catch (err) {
    console.error('AI schedule error:', err.message);
    return buildBasicSchedule(listings);
  }
}

function buildBasicSchedule(listings) {
  const withOH = listings.filter(l => l.openHouses?.length > 0);
  const withoutOH = listings.filter(l => !l.openHouses?.length);

  const byDate = {};
  withOH.forEach(l => {
    l.openHouses.forEach(oh => {
      const key = oh.date || 'TBD';
      if (!byDate[key]) byDate[key] = [];
      byDate[key].push({
        address: l.address,
        time: `${oh.startTime || '?'} – ${oh.endTime || '?'}`,
        note: `${l.beds || '?'}bd/${l.baths || '?'}ba${l.price ? ' · ' + formatPrice(l.price) : ''}`,
        conflict: false,
        highlight: false
      });
    });
  });

  return {
    summary: `Found open houses for ${withOH.length} of ${listings.length} addresses.`,
    days: Object.entries(byDate).map(([date, visits]) => ({ date, visits, routeTip: null })),
    noOpenHouse: withoutOH.map(l => `${l.address} — ${l.error || 'no open house found'}`),
    tips: ['Confirm times directly with agents before visiting', 'Bring a checklist to each showing']
  };
}

function formatPrice(price) {
  if (typeof price === 'number') return '$' + price.toLocaleString();
  if (typeof price === 'string' && price.startsWith('$')) return price;
  return price ? '$' + price : 'N/A';
}

module.exports = { generateSchedule };
