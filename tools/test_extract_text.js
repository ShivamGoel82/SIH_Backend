const fs = require('fs');

// Reuse heuristics similar to server.js for quick local tests
function findPNR(t) {
  const patterns = [
    /\bPNR[:\s]*([A-Z0-9]{4,10})\b/i,
    /\bBooking\s*Ref[:\s]*([A-Z0-9-]{3,12})\b/i,
    /\bTicket\s*(No|Number)[:\s]*([A-Z0-9-]{3,15})\b/i,
    /\bRef[:\s]*([A-Z0-9-]{4,12})\b/i,
    /\bPNR\s*([A-Z0-9]{4,10})\b/i,
    /\bPNR\s*([0-9A-Z]{6,12})\b/i,
    /\bPNR\s*[:]?\s*([A-Z0-9-]{4,12})/i
  ];
  for (const p of patterns) {
    const m = t.match(p);
    if (m) return m[1] || m[2];
  }
  // numeric-only fallback (IRCTC 10-digit PNR)
  const mNum = t.match(/\b(\d{9,10})\b/);
  if (mNum) return mNum[1];
  return null;
}

function findTime(t) {
  const timeRe = /(\d{1,2}:\d{2}\s?(?:AM|PM)?)/i;
  const md = t.match(timeRe);
  if (md) return md[1];
  const dateRe = /(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/;
  const md2 = t.match(dateRe);
  if (md2) return md2[1];
  return null;
}

function findMode(t) {
  const m = t.match(/\b(bus|train|coach|flight|metro|airlines|indigo|redbus|irctc)\b/i);
  if (!m) return null;
  const v = m[1].toLowerCase();
  if (v.includes('indigo') || v.includes('flight') || v === 'airlines') return 'flight';
  if (v.includes('redbus') || v === 'bus') return 'bus';
  if (v.includes('irctc') || v === 'train') return 'train';
  return v;
}

function findFromTo(t) {
  let m = t.match(/From[:\s]*([^,\n\-]+?)\s+To[:\s]*([^,\n\-]+)/i);
  if (m) return { from: m[1].trim(), to: m[2].trim() };
  // loose pattern: 'CityName to CityName' e.g. 'Delhi to Manali'
  m = t.match(/\b([A-Za-z][A-Za-z\s]{1,40}?)\s+to\s+([A-Za-z][A-Za-z\s]{1,40}?)\b/i);
  if (m) return { from: m[1].trim(), to: m[2].trim() };
  m = t.match(/\b([A-Z]{2,5})\s*\(|From\s*:\s*([A-Za-z\s]+)\b/i);
  // try DEL (Delhi) To COK (Cochin) pattern
  const short = t.match(/From[:\s]*([A-Z]{2,5})\s*\(([^)]+)\)\s*To[:\s]*([A-Z]{2,5})\s*\(([^)]+)\)/i);
  if (short) return { from: `${short[1]} (${short[2]})`, to: `${short[3]} (${short[4]})` };
  m = t.match(/\b([A-Z]{2,5})\s*-\s*([A-Z]{2,5})\b/);
  if (m) return { from: m[1], to: m[2] };
  // NDLS-CDG style
  m = t.match(/\b([A-Z]{2,5})\s*[-–]\s*([A-Z]{2,5})\b/);
  if (m) return { from: m[1], to: m[2] };
  // fallback: look for 'From: X' and 'To: Y'
  const f = t.match(/From[:\s]*([^\n,]+)/i);
  const r = t.match(/To[:\s]*([^\n,]+)/i);
  if (f && r) return { from: f[1].trim(), to: r[1].trim() };
  return null;
}

function extract(text) {
  const trip_number = findPNR(text);
  const time = findTime(text);
  const mode = findMode(text);
  const ft = findFromTo(text) || {};
  const diagnostics = [];
  if (trip_number) diagnostics.push({ field: 'trip_number', value: trip_number });
  if (time) diagnostics.push({ field: 'time', value: time });
  if (mode) diagnostics.push({ field: 'mode', value: mode });
  if (ft.from || ft.to) diagnostics.push({ field: 'fromto', value: ft });
  return { trip_number: trip_number || null, origin: ft.from || null, destination: ft.to || null, time: time || null, mode: mode || null, diagnostics };
}

const samples = [
  {
    name: 'RedBus',
    text: `RedBus Ticket: Delhi to Manali
PNR: RB56789
Date: 21-09-2025
Departure: 06:30 PM
Seat: 12
This would be the data for RedBus`
  },
  {
    name: 'Indigo',
    text: `PNR: XY7Z8A
Passenger: Shivam Goel
Flight: 6E203
From: DEL (Delhi) To: COK (Cochin)
Date: 22-09-2025
Departure: 10:30 AM
This for Indigo Airlines Ticket,`
  },
  {
    name: 'IRCTC',
    text: `PNR 1234567890 Train 12045 NDLS-CDG DOJ 20-09-2025 Dep 07:00
Passenger: Shivam Seat: B2/34
This for IRCTC SMS Ticket`
  }
];

for (const s of samples) {
  console.log('----', s.name, '----');
  const out = extract(s.text);
  console.log(JSON.stringify(out, null, 2));
}
