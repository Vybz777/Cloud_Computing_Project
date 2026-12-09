// Daily booking report (AWS Lambda, Node.js 22)
// Trigger: Amazon EventBridge schedule, once a day at 6:00 a.m. Jamaica time.
// Reads every booking from DynamoDB and saves a CSV report to S3.
//
// Error handling: settings are checked first, each AWS call is wrapped so the log
// says which step failed, and any error is logged as JSON and then re-thrown.
// Re-throwing marks the run as failed, so the Lambda "Errors" metric goes up,
// the CloudWatch alarm fires, and EventBridge retries the run automatically.

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

const BOOKINGS_TABLE = process.env.BOOKINGS_TABLE || 'Bookings';
const REPORT_BUCKET = process.env.REPORT_BUCKET;

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});

const COLUMNS = ['booking_id', 'book_id', 'book_title', 'student_name', 'student_id', 'pickup_date', 'status', 'created_at'];

// One JSON line per log entry, so CloudWatch Logs Insights can filter on the fields
function log(level, message, details = {}) {
  console.log(JSON.stringify({ level, message, ...details }));
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Runs one step and, if it fails, adds the step's name to the error
async function step(name, work) {
  try {
    return await work();
  } catch (err) {
    err.step = name;
    throw err;
  }
}

async function readAllBookings() {
  const bookings = [];
  let ExclusiveStartKey;
  do {
    const res = await db.send(new ScanCommand({ TableName: BOOKINGS_TABLE, ExclusiveStartKey }));
    bookings.push(...(res.Items || []));
    ExclusiveStartKey = res.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return bookings;
}

export const handler = async (event, context) => {
  const requestId = context?.awsRequestId;
  try {
    if (!REPORT_BUCKET) {
      const err = new Error('REPORT_BUCKET environment variable is not set.');
      err.step = 'check settings';
      throw err;
    }
    log('INFO', 'Report started', { requestId, table: BOOKINGS_TABLE, bucket: REPORT_BUCKET });

    const bookings = await step('read bookings from DynamoDB', readAllBookings);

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
    await step('save report to S3', () => s3.send(new PutObjectCommand({
      Bucket: REPORT_BUCKET,
      Key: key,
      Body: lines.join('\n'),
      ContentType: 'text/csv',
    })));

    const summary = { report: `s3://${REPORT_BUCKET}/${key}`, total: bookings.length, active: active.length, overdue: overdue.length, madeToday: madeToday.length };
    log('INFO', 'Report saved', { requestId, ...summary });
    return summary;
  } catch (err) {
    log('ERROR', 'Report failed', {
      requestId,
      step: err.step || 'unknown',
      error: err.name,
      detail: err.message,
    });
    throw err;
  }
};
