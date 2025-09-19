const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({ dest: path.join(__dirname, 'uploads/') });

const pdf = require('pdf-parse');
const fs = require('fs');

const TripSchema = new mongoose.Schema({
  trip_number: String,
  origin: String,
  destination: String,
  mode: String,
  time: String,
  accompanying: String,
  ticket_pdf: String, // file path on server
  createdAt: { type: Date, default: Date.now }
});

const Trip = mongoose.model('Trip', TripSchema);

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/sihdb';

mongoose.connect(MONGODB_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log('Connected to MongoDB'))
  .catch(err => console.error('MongoDB connection error:', err));

app.post('/api/trips', upload.single('ticket_pdf'), async (req, res) => {
  try {
    const body = req.body;
    const trip = new Trip({
      trip_number: body.trip_number,
      origin: body.origin,
      destination: body.destination,
      mode: body.mode,
      time: body.time,
      accompanying: body.accompanying,
      ticket_pdf: req.file ? req.file.path : null,
    });
    const saved = await trip.save();
    // Return the full saved trip document so frontend can verify stored data
    res.status(201).json({ success: true, trip: saved });
  } catch (e) {
    console.error('Error saving trip:', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// Extract text from uploaded PDF and try to parse basic trip fields
app.post('/api/extract', upload.single('ticket_pdf'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, error: 'No file uploaded' });
    const dataBuffer = fs.readFileSync(req.file.path);
    const data = await pdf(dataBuffer);
    const text = data.text || '';

    // Improved heuristic extraction
    function findPNR(t) {
      const patterns = [
        /\bPNR[:\s]*([A-Z0-9]{4,10})\b/i,
        /\bBooking\s*Ref[:\s]*([A-Z0-9-]{3,12})\b/i,
        /\bTicket\s*(?:No|Number)[:\s]*([A-Z0-9-]{3,15})\b/i,
        /\bRef[:\s]*([A-Z0-9-]{4,12})\b/i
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
      const mt = t.match(timeRe);
      if (mt) return mt[1];
      const dateRe = /(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/;
      const md = t.match(dateRe);
      if (md) return md[1];
      return null;
    }

    function findMode(t) {
      const m = t.match(/\b(bus|train|coach|flight|metro|ferry|tram|cab|taxi|indigo|redbus|irctc)\b/i);
      if (!m) return null;
      const v = m[1].toLowerCase();
      if (v.includes('indigo') || v.includes('flight') || v === 'airlines') return 'flight';
      if (v.includes('redbus') || v === 'bus') return 'bus';
      if (v.includes('irctc') || v === 'train') return 'train';
      return v;
    }

    function findFromTo(t) {
      // from X to Y (explicit)
      let m = t.match(/from[:\s]*([^,\n\-]+?)\s+to[:\s]*([^,\n\-]+)/i);
      if (m) return { from: m[1].trim(), to: m[2].trim() };
      // loose pattern: 'CityName to CityName' e.g. 'Delhi to Manali'
      m = t.match(/\b([A-Za-z][A-Za-z\s]{1,40}?)\s+to\s+([A-Za-z][A-Za-z\s]{1,40}?)\b/i);
      if (m) return { from: m[1].trim(), to: m[2].trim() };
      // patterns like DEL - TRV or NDLS-CDG
      m = t.match(/\b([A-Z]{2,5}|[A-Za-z\s]{2,40})\s*[-–—>]{1,2}\s*([A-Z]{2,5}|[A-Za-z\s]{2,40})\b/);
      if (m) return { from: m[1].trim(), to: m[2].trim() };
      // short code with parenthesis: DEL (Delhi) To: COK (Cochin)
      m = t.match(/From[:\s]*([A-Z]{2,5})\s*\(([^)]+)\)\s*To[:\s]*([A-Z]{2,5})\s*\(([^)]+)\)/i);
      if (m) return { from: `${m[1]} (${m[2]})`, to: `${m[3]} (${m[4]})` };
      // look for keywords Departure/Arrival lines
      m = t.match(/Departure[:\s]*([^,\n]+)/i);
      const arr = t.match(/Arrival[:\s]*([^,\n]+)/i);
      if (m && arr) return { from: m[1].trim(), to: arr[1].trim() };
      // fallback: From: X and To: Y
      const f = t.match(/From[:\s]*([^\n,]+)/i);
      const r = t.match(/To[:\s]*([^\n,]+)/i);
      if (f && r) return { from: f[1].trim(), to: r[1].trim() };
      return null;
    }

    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    let trip_number = null, origin = null, destination = null, time = null, mode = null;
    const diagnostics = [];

    // First pass: line-by-line pattern matching
    for (const line of lines) {
      if (!trip_number) {
        const p = findPNR(line);
        if (p) {
          trip_number = p;
          diagnostics.push({ field: 'trip_number', source: line });
        }
      }
      if (!time) {
        const t = findTime(line);
        if (t) {
          time = t;
          diagnostics.push({ field: 'time', source: line });
        }
      }
      if (!mode) {
        const mo = findMode(line);
        if (mo) {
          mode = mo;
          diagnostics.push({ field: 'mode', source: line });
        }
      }
      if (!origin || !destination) {
        const ft = findFromTo(line);
        if (ft) {
          origin = origin || ft.from;
          destination = destination || ft.to;
          diagnostics.push({ field: 'fromto', source: line });
        }
      }
    }

    // Second pass: full text fallbacks
    if ((!origin || !destination)) {
      const ft = findFromTo(text);
      if (ft) {
        origin = origin || ft.from;
        destination = destination || ft.to;
        diagnostics.push({ field: 'fromto_fulltext', source: ft });
      }
    }
    if (!trip_number) {
      const p = findPNR(text);
      if (p) {
        trip_number = p;
        diagnostics.push({ field: 'trip_number_fulltext', source: text.substr(0, 200) });
      }
    }

    // Provide confidence flags
    const result = {
      success: true,
      text,
      trip_number: trip_number || null,
      origin: origin || null,
      destination: destination || null,
      time: time || null,
      mode: mode || null,
      diagnostics,
    };

    return res.json(result);
  } catch (e) {
    console.error('PDF extract error:', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// Test route to create a sample trip (convenience for quick DB verification)
app.get('/api/test-create', async (req, res) => {
  try {
    const trip = new Trip({
      trip_number: 'SAMPLE001',
      origin: 'SampleOrigin',
      destination: 'SampleDest',
      mode: 'bus',
      time: '09:00',
      accompanying: '0',
      ticket_pdf: null,
    });
    await trip.save();
    res.json({ success: true, id: trip._id });
  } catch (e) {
    console.error('Error creating sample trip:', e);
    res.status(500).json({ success: false, error: e.message });
  }
});

const PORT = process.env.PORT || 4000;
const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => console.log(`Server running on http://${HOST}:${PORT}`));
