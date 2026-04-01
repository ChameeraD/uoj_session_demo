import { SQSHandler, SQSEvent, SQSBatchResponse } from 'aws-lambda';
import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { getJob, updateJobStatus, saveResult, saveError } from '../shared/dynamodb';
import { getObjectAsString } from '../shared/s3';
import { extractTextFromDocument } from '../shared/textract';
import { transcribeAudio } from '../shared/transcribe';
import { analyzeFeedback } from '../shared/bedrock';
import { JobStatus, ContentCategory } from '../shared/types';

const TABLE_NAME = process.env.TABLE_NAME!;
const BUCKET_NAME = process.env.BUCKET_NAME!;
const TOPIC_ARN = process.env.TOPIC_ARN!;

const snsClient = new SNSClient({});

const RETRYABLE_ERROR_PATTERNS = [
  'ThrottlingException',
  'TooManyRequestsException',
  'ServiceUnavailableException',
  'InternalServerError',
  'LimitExceededException',
  'ECONNRESET',
  'ETIMEDOUT',
];

function isRetryableError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return RETRYABLE_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

function extractJobIdFromKey(key: string): string | null {
  // Key format: raw/{jobId}/{fileName}
  const parts = key.split('/');
  return parts.length >= 2 ? parts[1] : null;
}

export const handler: SQSHandler = async (
  event: SQSEvent
): Promise<SQSBatchResponse> => {
  const batchItemFailures: Array<{ itemIdentifier: string }> = [];

  for (const record of event.Records) {
    let jobId: string | null = null;

    try {
      // Parse S3 event from SQS message body
      const messageBody = JSON.parse(record.body);
      const s3Records = messageBody.Records;

      if (!s3Records || s3Records.length === 0) {
        console.warn('No S3 records in SQS message, skipping');
        continue;
      }

      const s3Event = s3Records[0].s3;
      const bucket = s3Event.bucket.name;
      const key = decodeURIComponent(s3Event.object.key.replace(/\+/g, ' '));

      jobId = extractJobIdFromKey(key);
      if (!jobId) {
        console.error('Could not extract jobId from key:', key);
        continue;
      }

      console.log('Processing job:', { jobId, bucket, key });

      // Load job record
      const job = await getJob(TABLE_NAME, jobId);
      if (!job) {
        console.warn('Job not found, skipping:', jobId);
        continue;
      }

      // Idempotency: skip if already completed
      if (job.status === JobStatus.COMPLETED) {
        console.log('Job already completed, skipping:', jobId);
        continue;
      }

      // Update status to PROCESSING
      await updateJobStatus(TABLE_NAME, jobId, JobStatus.PROCESSING);

      // Extract text based on content category
      let extractedText: string;

      switch (job.contentCategory) {
        case ContentCategory.DOCUMENT:
          console.log('Extracting text from document via Textract');
          await updateJobStatus(TABLE_NAME, jobId, JobStatus.EXTRACTING_TEXT);
          extractedText = await extractTextFromDocument(bucket, key);
          break;

        case ContentCategory.AUDIO:
          console.log('Transcribing audio via Transcribe');
          await updateJobStatus(TABLE_NAME, jobId, JobStatus.EXTRACTING_TEXT);
          extractedText = await transcribeAudio(bucket, key, jobId);
          break;

        case ContentCategory.TEXT:
          console.log('Reading text file directly');
          extractedText = await getObjectAsString(bucket, key);
          break;

        default:
          throw new Error(`Unsupported content category: ${job.contentCategory}`);
      }

      // Validate extracted text
      if (!extractedText || extractedText.trim().length < 10) {
        throw new Error(
          'Insufficient text extracted from the uploaded file. Please ensure the file contains readable content.'
        );
      }

      // Send to Bedrock for analysis
      console.log('Sending text to Bedrock for analysis');
      await updateJobStatus(TABLE_NAME, jobId, JobStatus.ANALYZING);

      const analysis = await analyzeFeedback(
        extractedText,
        job.eventId,
        job.contentCategory
      );

      // Save results to DynamoDB
      await saveResult(TABLE_NAME, jobId, analysis);
      console.log('Job completed successfully:', jobId);

      // Publish completion event to SNS
      await snsClient.send(
        new PublishCommand({
          TopicArn: TOPIC_ARN,
          Message: JSON.stringify({
            jobId,
            eventId: job.eventId,
            userId: job.userId,
            status: 'COMPLETED',
          }),
          Subject: 'Feedback Processing Complete',
          MessageAttributes: {
            eventId: { DataType: 'String', StringValue: job.eventId },
            status: { DataType: 'String', StringValue: 'COMPLETED' },
          },
        })
      );
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      console.error('Failed to process record:', {
        error: errorMessage,
        jobId,
        messageId: record.messageId,
      });

      // Save error status to DynamoDB (best-effort)
      if (jobId) {
        try {
          await saveError(TABLE_NAME, jobId, errorMessage);
        } catch (saveErr) {
          console.error('Failed to save error status:', saveErr);
        }
      }

      // Only retry retryable errors
      if (isRetryableError(error)) {
        batchItemFailures.push({ itemIdentifier: record.messageId });
      }

      // Publish failure event to SNS (best-effort)
      try {
        if (jobId) {
          await snsClient.send(
            new PublishCommand({
              TopicArn: TOPIC_ARN,
              Message: JSON.stringify({
                jobId,
                status: 'FAILED',
                error: errorMessage,
              }),
              Subject: 'Feedback Processing Failed',
              MessageAttributes: {
                status: { DataType: 'String', StringValue: 'FAILED' },
              },
            })
          );
        }
      } catch (snsErr) {
        console.error('Failed to publish failure event:', snsErr);
      }
    }
  }

  return { batchItemFailures };
};
