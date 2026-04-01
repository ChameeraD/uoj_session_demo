import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { randomUUID } from 'node:crypto';
import { createJob } from '../shared/dynamodb';
import { generatePresignedPutUrl } from '../shared/s3';
import {
  success,
  handleError,
  ValidationError,
} from '../shared/api-response';
import {
  JobStatus,
  ContentCategory,
  ALLOWED_CONTENT_TYPES,
  InitiateUploadRequest,
} from '../shared/types';

const TABLE_NAME = process.env.TABLE_NAME!;
const BUCKET_NAME = process.env.BUCKET_NAME!;

export async function handler(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    // Extract userId from Cognito claims
    const userId =
      event.requestContext.authorizer?.claims?.sub ??
      event.requestContext.authorizer?.claims?.['cognito:username'];
    if (!userId) {
      throw new ValidationError('Unable to identify user from token');
    }

    // Parse and validate request body
    if (!event.body) {
      throw new ValidationError('Request body is required');
    }

    const body: InitiateUploadRequest = JSON.parse(event.body);

    if (!body.fileName || !body.contentType || !body.eventId) {
      throw new ValidationError(
        'fileName, contentType, and eventId are required'
      );
    }

    // Validate content type
    const contentCategory = ALLOWED_CONTENT_TYPES[body.contentType];
    if (!contentCategory) {
      throw new ValidationError(
        `Unsupported content type: ${body.contentType}. Allowed: ${Object.keys(ALLOWED_CONTENT_TYPES).join(', ')}`
      );
    }

    // Sanitize file name
    const sanitizedFileName = body.fileName
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .substring(0, 255);

    // Generate job ID and S3 key
    const jobId = randomUUID();
    const objectKey = `raw/${jobId}/${sanitizedFileName}`;

    // Generate presigned PUT URL
    const uploadUrl = await generatePresignedPutUrl(
      BUCKET_NAME,
      objectKey,
      body.contentType
    );

    // Create initial job record
    const now = new Date().toISOString();
    await createJob(TABLE_NAME, {
      jobId,
      userId,
      eventId: body.eventId,
      status: JobStatus.PENDING_UPLOAD,
      fileName: sanitizedFileName,
      contentType: body.contentType,
      contentCategory,
      objectKey,
      createdAt: now,
      updatedAt: now,
    });

    return success(
      {
        jobId,
        uploadUrl,
        objectKey,
      },
      201
    );
  } catch (error) {
    return handleError(error);
  }
}
