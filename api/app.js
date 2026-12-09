// Library Booking System API
// Reads books from the Books table and saves bookings in the Bookings table.

const express = require('express');
const crypto = require('crypto');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient,
  ScanCommand,
  GetCommand,
  PutCommand,
  UpdateCommand,
} = require('@aws-sdk/lib-dynamodb');

const REGION = process.env.AWS_REGION || 'us-east-2';
const BOOKS_TABLE = process.env.BOOKS_TABLE || 'Books';
const BOOKINGS_TABLE = process.env.BOOKINGS_TABLE || 'Bookings';
const APP_VERSION = process.env.APP_VERSION || 'local';
// Injected by ECS from the encrypted SSM Parameter Store value /library/admin-key.
// It is never stored in the code or in the task definition.
const ADMIN_KEY = process.env.ADMIN_KEY || '';

const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: REGION }));

// Reads every item in a table, following pagination.
async function scanAll(params) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const res = await db.send(new ScanCommand({ ...params, ExclusiveStartKey }));
    items.push(...(res.Items || []));
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

// Counts active bookings per book.
async function activeBookingCounts() {
  const bookings = await scanAll({
    TableName: BOOKINGS_TABLE,
    FilterExpression: '#s = :active',
    ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: { ':active': 'active' },
  });
  const counts = {};
  for (const b of bookings) counts[b.book_id] = (counts[b.book_id] || 0) + 1;
  return counts;
}

// The book catalogue changes rarely, so it is cached in memory for a short time.
// This keeps the Books table from being read on every page load.
// (The availability counts are always read fresh from Bookings.)
const CATALOGUE_TTL_MS = Number(process.env.CATALOGUE_TTL_MS || 30000);
let catalogue = { items: null, loadedAt: 0, pending: null };

async function getCatalogue() {
  if (catalogue.items && Date.now() - catalogue.loadedAt < CATALOGUE_TTL_MS) return catalogue.items;
  if (!catalogue.pending) {
    catalogue.pending = scanAll({ TableName: BOOKS_TABLE })
      .then((items) => { catalogue = { items, loadedAt: Date.now(), pending: null }; return items; })
      .catch((err) => { catalogue.pending = null; throw err; });
  }
  return catalogue.pending;
}

// Books with no bk_copies value count as 1 copy.
const copiesOf = (book) => Number(book.bk_copies) || 1;

function createApp() {
  const app = express();
  app.use(express.json());

  // Health check used by the load balancer and the pipeline test.
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', version: APP_VERSION });
  });

  // List all books with how many copies are still available.
  app.get('/api/books', async (req, res, next) => {
    try {
      const [books, counts] = await Promise.all([
        getCatalogue(),
        activeBookingCounts(),
      ]);
      const result = books
        .map((b) => ({
          book_id: b.book_id,
          title: b.bk_title,
          author: b.bk_author,
          genre: b.bk_genre || 'General',
          copies: copiesOf(b),
          available: Math.max(copiesOf(b) - (counts[b.book_id] || 0), 0),
        }))
        .sort((a, b) => a.book_id.localeCompare(b.book_id));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Book a copy of a book.
  app.post('/api/bookings', async (req, res, next) => {
    try {
      const { book_id, student_name, student_id, pickup_date } = req.body || {};
      if (!book_id || !student_name || !student_id || !pickup_date) {
        return res.status(400).json({ error: 'book_id, student_name, student_id and pickup_date are all required.' });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(pickup_date)) {
        return res.status(400).json({ error: 'pickup_date must be in YYYY-MM-DD format.' });
      }

      const { Item: book } = await db.send(new GetCommand({ TableName: BOOKS_TABLE, Key: { book_id } }));
      if (!book) return res.status(404).json({ error: 'Book not found.' });

      const counts = await activeBookingCounts();
      if ((counts[book_id] || 0) >= copiesOf(book)) {
        return res.status(409).json({ error: 'Sorry, all copies of this book are already booked.' });
      }

      const booking = {
        booking_id: crypto.randomUUID(),
        book_id,
        book_title: book.bk_title,
        student_name: String(student_name).trim(),
        student_id: String(student_id).trim(),
        pickup_date,
        status: 'active',
        created_at: new Date().toISOString(),
      };
      await db.send(new PutCommand({ TableName: BOOKINGS_TABLE, Item: booking }));
      res.status(201).json(booking);
    } catch (err) {
      next(err);
    }
  });

  // List a student's bookings.
  app.get('/api/bookings', async (req, res, next) => {
    try {
      const studentId = String(req.query.student_id || '').trim();
      if (!studentId) return res.status(400).json({ error: 'student_id is required.' });
      const items = await scanAll({
        TableName: BOOKINGS_TABLE,
        FilterExpression: 'student_id = :sid',
        ExpressionAttributeValues: { ':sid': studentId },
      });
      items.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      res.json(items);
    } catch (err) {
      next(err);
    }
  });

  // Cancel a booking (kept in the table with status "cancelled").
  app.delete('/api/bookings/:id', async (req, res, next) => {
    try {
      await db.send(new UpdateCommand({
        TableName: BOOKINGS_TABLE,
        Key: { booking_id: req.params.id },
        UpdateExpression: 'SET #s = :c, cancelled_at = :t',
        ConditionExpression: 'attribute_exists(booking_id)',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':c': 'cancelled', ':t': new Date().toISOString() },
      }));
      res.json({ booking_id: req.params.id, status: 'cancelled' });
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') {
        return res.status(404).json({ error: 'Booking not found.' });
      }
      next(err);
    }
  });

  // Library staff: list every booking. Requires the x-admin-key header.
  app.get('/api/admin/bookings', async (req, res, next) => {
    try {
      if (!ADMIN_KEY) return res.status(503).json({ error: 'Admin access is not configured.' });
      const given = Buffer.from(String(req.get('x-admin-key') || ''));
      const expected = Buffer.from(ADMIN_KEY);
      if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
        return res.status(401).json({ error: 'A valid admin key is required.' });
      }
      const items = await scanAll({ TableName: BOOKINGS_TABLE });
      items.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      res.json(items);
    } catch (err) {
      next(err);
    }
  });

  // Errors are logged to CloudWatch and returned as a 500.
  app.use((err, req, res, next) => {
    console.error('Request failed:', req.method, req.path, err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  return app;
}

module.exports = { createApp };
