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
    await trip.save();
    res.status(201).json({ success: true, id: trip._id });
  } catch (e) {
    console.error('Error saving trip:', e);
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
