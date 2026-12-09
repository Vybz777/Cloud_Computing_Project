// Daily booking report (AWS Lambda, Node.js 20)
// Trigger: Amazon EventBridge schedule, once a day.
// Reads every booking from DynamoDB and saves a CSV report to S3.

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const BOOKINGS_TABLE = process.env.BOOKINGS_TABLE || 'Bookings';
const REPORT_BUCKET = process.env.REPORT_BUCKET;

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});

const COLUMNS = ['booking_id', 'book_id', 'book_title', 'student_name', 'student_id', 'pickup_date', 'status', 'created_at'];

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const handler = async () => {
  if (!REPORT_BUCKET) throw new Error('REPORT_BUCKET environment variable is not set.');

  // Read all bookings (following pagination)
  const bookings = [];
  let ExclusiveStartKey;
  do {
    const res = await db.send(new ScanCommand({ TableName: BOOKINGS_TABLE, ExclusiveStartKey }));
    bookings.push(...(res.Items || []));
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey);

  const today = new Date().toISOString().slice(0, 10);
  const active = bookings.filter((b) => b.status === 'active');
  const overdue = active.filter((b) => b.pickup_date < today);
  const madeToday = bookings.filter((b) => (b.created_at || '').startsWith(today));

  bookings.sort((a, b) => (a.pickup_date || '').localeCompare(b.pickup_date || ''));

  const lines = [
    `Library booking report for ${today}`,
    `Total bookings,${bookings.length}`,
    `Active bookings,${active.length}`,
    `Bookings made today,${madeToday.length}`,
    `Overdue pickups (active and past pickup date),${overdue.length}`,
    '',
    COLUMNS.join(','),
    ...bookings.map((b) => COLUMNS.map((c) => csvCell(b[c])).join(',')),
  ];

  const key = `reports/bookings-${today}.csv`;
  await s3.send(new PutObjectCommand({
    Bucket: REPORT_BUCKET,
    Key: key,
    Body: lines.join('\n'),
    ContentType: 'text/csv',
  }));

  const summary = { report: `s3://${REPORT_BUCKET}/${key}`, total: bookings.length, active: active.length, overdue: overdue.length, madeToday: madeToday.length };
  console.log('Report saved', JSON.stringify(summary));
  return summary;
};
