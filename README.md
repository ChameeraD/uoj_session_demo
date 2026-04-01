# AI-Powered Event Feedback Platform

A serverless AWS application that processes event feedback files (documents, audio, text), extracts content using Textract/Transcribe, and generates AI-powered summaries and insights using Amazon Bedrock.

## Architecture

```
User -> Cognito Auth -> API Gateway -> Lambda (presigned URL) -> S3 Direct Upload
S3 (ObjectCreated) -> SQS -> Processing Lambda -> Textract/Transcribe -> Bedrock -> DynamoDB + SNS
User -> API Gateway -> Lambda (get job/result) -> DynamoDB
```

### AWS Services

| Service | Purpose |
|---------|---------|
| Cognito | User authentication |
| API Gateway | REST API with Cognito authorizer |
| Lambda | API handlers + async processing |
| S3 | File storage (direct upload via presigned URLs) |
| SQS | Async job queue with DLQ |
| DynamoDB | Job metadata and results |
| SNS | Processing completion notifications |
| Textract | PDF/image text extraction |
| Transcribe | Audio-to-text conversion |
| Bedrock | AI summarization and insights |
| KMS | Encryption at rest |
| CloudWatch | Monitoring and alarms |

### Stacks

| Stack | Resources |
|-------|-----------|
| AuthStack | Cognito User Pool + Client |
| StorageStack | S3 bucket, SQS queue + DLQ, KMS key |
| DataStack | DynamoDB table, SNS topic |
| ComputeStack | 4 Lambda functions, IAM, SQS event source |
| ApiStack | API Gateway, Cognito authorizer, routes |
| ObservabilityStack | CloudWatch alarms |

## Prerequisites

- Node.js >= 22.x
- npm >= 11.x
- AWS CLI configured with appropriate credentials
- AWS account bootstrapped for CDK

## Setup

```bash
# Clone and install
cd event-feedback-platform
npm install

# Configure environment
# Edit cdk.json -> context.environments.dev with your AWS account ID and region
```

## Environment Configuration

Edit `cdk.json` to set your environment-specific values:

```json
{
  "context": {
    "environments": {
      "dev": {
        "account": "YOUR_ACCOUNT_ID",
        "region": "us-east-1",
        "stage": "dev",
        "logRetentionDays": 7
      },
      "prod": {
        "account": "YOUR_ACCOUNT_ID",
        "region": "us-east-1",
        "stage": "prod",
        "logRetentionDays": 90
      }
    }
  }
}
```

## Deployment

```bash
# Bootstrap CDK (first time only)
npx cdk bootstrap aws://ACCOUNT_ID/REGION --profile YOUR_PROFILE

# Synthesize CloudFormation templates
npx cdk synth --context env=dev

# Review changes
npx cdk diff --all --context env=dev

# Deploy all stacks
npx cdk deploy --all --context env=dev --require-approval broadening

# Deploy a single stack
npx cdk deploy dev-ComputeStack --context env=dev
```

## API Endpoints

All endpoints require a valid Cognito JWT token in the `Authorization` header.

### POST /uploads/initiate

Request a presigned S3 upload URL.

```json
{
  "fileName": "feedback.pdf",
  "contentType": "application/pdf",
  "eventId": "event-123"
}
```

Response (201):
```json
{
  "jobId": "uuid",
  "uploadUrl": "https://s3.amazonaws.com/...",
  "objectKey": "raw/uuid/feedback.pdf"
}
```

### GET /jobs/{jobId}

Check job processing status.

Response:
```json
{
  "jobId": "uuid",
  "status": "PROCESSING",
  "createdAt": "2024-01-01T00:00:00.000Z",
  "updatedAt": "2024-01-01T00:01:00.000Z",
  "contentType": "application/pdf",
  "eventId": "event-123"
}
```

### GET /jobs/{jobId}/result

Retrieve AI analysis results.

Response:
```json
{
  "jobId": "uuid",
  "status": "COMPLETED",
  "summary": "The event feedback was largely positive...",
  "insights": ["Participants valued the networking sessions...", "..."],
  "actionItems": ["Extend break duration between sessions", "..."],
  "sentiment": {
    "overall": "POSITIVE",
    "score": 0.72,
    "breakdown": { "positive": 0.65, "negative": 0.15, "neutral": 0.20 }
  }
}
```

## Supported File Types

| Type | Formats | Processing |
|------|---------|------------|
| Documents | PDF, JPEG, PNG, TIFF | Textract text extraction |
| Audio | MP3, WAV, M4A, OGG, FLAC | Transcribe speech-to-text |
| Text | TXT, CSV, Markdown | Direct reading |

## Testing

```bash
# Run CDK unit tests
npm test

# Run a specific test
npx jest test/auth-stack.test.ts
```

## Manual Testing Flow

1. **Sign up** a user via AWS CLI:
   ```bash
   aws cognito-idp sign-up \
     --client-id YOUR_CLIENT_ID \
     --username user@example.com \
     --password YourPassword1
   ```

2. **Confirm** the user:
   ```bash
   aws cognito-idp admin-confirm-sign-up \
     --user-pool-id YOUR_POOL_ID \
     --username user@example.com
   ```

3. **Get auth token**:
   ```bash
   aws cognito-idp initiate-auth \
     --client-id YOUR_CLIENT_ID \
     --auth-flow USER_PASSWORD_AUTH \
     --auth-parameters USERNAME=user@example.com,PASSWORD=YourPassword1
   ```

4. **Initiate upload**:
   ```bash
   curl -X POST https://API_URL/dev/uploads/initiate \
     -H "Authorization: Bearer TOKEN" \
     -H "Content-Type: application/json" \
     -d '{"fileName":"feedback.txt","contentType":"text/plain","eventId":"event-1"}'
   ```

5. **Upload file** using the presigned URL from step 4:
   ```bash
   curl -X PUT "PRESIGNED_URL" \
     -H "Content-Type: text/plain" \
     --data-binary @feedback.txt
   ```

6. **Check status**:
   ```bash
   curl https://API_URL/dev/jobs/JOB_ID \
     -H "Authorization: Bearer TOKEN"
   ```

7. **Get results**:
   ```bash
   curl https://API_URL/dev/jobs/JOB_ID/result \
     -H "Authorization: Bearer TOKEN"
   ```

## Bedrock Model Configuration

The default model is `anthropic.claude-3-sonnet-20240229-v1:0`. To change it, pass `bedrockModelId` to the ComputeStack props or update the `BEDROCK_MODEL_ID` environment variable.

Ensure the model is enabled in your AWS account via the Bedrock console.

## Cleanup

```bash
# Destroy all stacks (dev only - prod has RETAIN policies)
npx cdk destroy --all --context env=dev
```

## Project Structure

```
bin/app.ts                          CDK app entrypoint
lib/
  config/environments.ts            Environment configuration
  stacks/                           CDK stack definitions
  constructs/                       Reusable L3 constructs
lambda/
  shared/                           Shared Lambda utilities
  api-initiate-upload/              Presigned URL generation
  api-get-job/                      Job status retrieval
  api-get-result/                   Result retrieval
  processor/                        SQS-triggered file processor
test/                               CDK unit tests
```
