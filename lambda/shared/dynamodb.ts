import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import { JobRecord, JobStatus, FeedbackAnalysis } from './types';

const dynamoClient = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(dynamoClient, {
  marshallOptions: {
    removeUndefinedValues: true,
  },
});

export async function getJob(
  tableName: string,
  jobId: string
): Promise<JobRecord | null> {
  const result = await docClient.send(
    new GetCommand({
      TableName: tableName,
      Key: { jobId },
    })
  );
  return (result.Item as JobRecord) ?? null;
}

export async function createJob(
  tableName: string,
  record: JobRecord
): Promise<void> {
  await docClient.send(
    new PutCommand({
      TableName: tableName,
      Item: record,
      ConditionExpression: 'attribute_not_exists(jobId)',
    })
  );
}

export async function updateJobStatus(
  tableName: string,
  jobId: string,
  status: JobStatus
): Promise<void> {
  await docClient.send(
    new UpdateCommand({
      TableName: tableName,
      Key: { jobId },
      UpdateExpression: 'SET #status = :status, updatedAt = :updatedAt',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': status,
        ':updatedAt': new Date().toISOString(),
      },
    })
  );
}

export async function saveResult(
  tableName: string,
  jobId: string,
  analysis: FeedbackAnalysis
): Promise<void> {
  await docClient.send(
    new UpdateCommand({
      TableName: tableName,
      Key: { jobId },
      UpdateExpression:
        'SET #status = :status, updatedAt = :updatedAt, summary = :summary, insights = :insights, actionItems = :actionItems, sentiment = :sentiment',
      ConditionExpression: '#status <> :completed',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': JobStatus.COMPLETED,
        ':updatedAt': new Date().toISOString(),
        ':summary': analysis.summary,
        ':insights': analysis.insights,
        ':actionItems': analysis.actionItems,
        ':sentiment': analysis.sentiment,
        ':completed': JobStatus.COMPLETED,
      },
    })
  );
}

export async function saveError(
  tableName: string,
  jobId: string,
  errorMessage: string
): Promise<void> {
  await docClient.send(
    new UpdateCommand({
      TableName: tableName,
      Key: { jobId },
      UpdateExpression:
        'SET #status = :status, updatedAt = :updatedAt, errorMessage = :errorMessage',
      ExpressionAttributeNames: {
        '#status': 'status',
      },
      ExpressionAttributeValues: {
        ':status': JobStatus.FAILED,
        ':updatedAt': new Date().toISOString(),
        ':errorMessage': errorMessage,
      },
    })
  );
}
