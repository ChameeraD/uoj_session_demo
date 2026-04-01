import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { getJob } from '../shared/dynamodb';
import {
  success,
  handleError,
  ValidationError,
  NotFoundError,
  ForbiddenError,
} from '../shared/api-response';
import { GetResultResponse, JobStatus } from '../shared/types';

const TABLE_NAME = process.env.TABLE_NAME!;

export async function handler(
  event: APIGatewayProxyEvent
): Promise<APIGatewayProxyResult> {
  try {
    const userId =
      event.requestContext.authorizer?.claims?.sub ??
      event.requestContext.authorizer?.claims?.['cognito:username'];
    if (!userId) {
      throw new ValidationError('Unable to identify user from token');
    }

    const jobId = event.pathParameters?.jobId;
    if (!jobId) {
      throw new ValidationError('jobId path parameter is required');
    }

    const job = await getJob(TABLE_NAME, jobId);
    if (!job) {
      throw new NotFoundError('Job', jobId);
    }

    if (job.userId !== userId) {
      throw new ForbiddenError();
    }

    const response: GetResultResponse = {
      jobId: job.jobId,
      status: job.status,
    };

    if (job.status === JobStatus.COMPLETED) {
      response.summary = job.summary;
      response.insights = job.insights;
      response.actionItems = job.actionItems;
      response.sentiment = job.sentiment;
    }

    if (job.status === JobStatus.FAILED) {
      response.errorMessage = job.errorMessage;
    }

    return success(response as unknown as Record<string, unknown>);
  } catch (error) {
    return handleError(error);
  }
}
