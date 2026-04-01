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

# Configure environment -- edit cdk.json -> context.environments.dev with your AWS account ID and region
```

### Environment Configuration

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

## How It Works

The platform follows a fully asynchronous, event-driven architecture. The end-to-end flow works as follows:

1. **Authentication** -- A user signs up and authenticates through Cognito, receiving a JWT token.
2. **Upload initiation** -- The user calls `POST /uploads/initiate` with a file name, content type, and event ID. The API Lambda validates the request, creates a job record in DynamoDB (status: `PENDING_UPLOAD`), generates a presigned S3 PUT URL, and returns it.
3. **Direct file upload** -- The user uploads the file directly to S3 using the presigned URL. This avoids routing file bytes through API Gateway/Lambda and supports large files.
4. **Event-driven processing** -- S3 emits an `ObjectCreated` event (filtered to the `raw/` prefix) to the SQS processing queue. The processor Lambda picks up the message.
5. **Text extraction** -- Based on the file's content category, the processor routes to the appropriate AWS service:
   - **Documents** (PDF, JPEG, PNG, TIFF) -- Amazon Textract extracts text via `DetectDocumentText`.
   - **Audio** (MP3, WAV, M4A, OGG, FLAC) -- Amazon Transcribe runs an async transcription job with automatic language detection; the Lambda polls until completion.
   - **Text** (TXT, CSV, Markdown) -- Read directly from S3.
6. **AI analysis** -- The extracted text is sent to Amazon Bedrock (Claude 3 Sonnet by default) with a structured prompt that requests a summary, insights, action items, and sentiment analysis. The response is parsed as JSON.
7. **Result storage** -- The analysis is saved to the DynamoDB job record (status: `COMPLETED`), and a completion notification is published to SNS.
8. **Result retrieval** -- The user polls `GET /jobs/{jobId}` for status and `GET /jobs/{jobId}/result` for the full analysis once complete.

**Error handling**: Failed messages are retried up to 3 times (SQS maxReceiveCount), then moved to a dead letter queue. Only transient errors (throttling, timeouts) trigger retries; permanent failures are recorded in DynamoDB and published to SNS.

## How to Run

### Local development

```bash
# Install dependencies
npm install

# Compile TypeScript (watch mode)
npm run watch

# Run CDK unit tests
npm test

# Synthesize CloudFormation templates (validates your code without deploying)
npx cdk synth --context env=dev
```

### Deploying to AWS

```bash
# Bootstrap CDK (first time only, per account/region)
npx cdk bootstrap aws://ACCOUNT_ID/REGION --profile YOUR_PROFILE

# Review changes before deploying
npx cdk diff --all --context env=dev

# Deploy all stacks
npm run deploy:dev
# or equivalently:
npx cdk deploy --all --context env=dev --require-approval broadening

# Deploy a single stack
npx cdk deploy dev-ComputeStack --context env=dev

# Tear down (dev only -- prod has RETAIN policies)
npm run destroy:dev
```

CDK reads the target environment (account, region, stage) from the `environments` context in `cdk.json`. Pass `--context env=prod` to target production.

## Project Structure and File Descriptions

```
event-feedback-platform/
├── bin/
│   └── app.ts
├── lib/
│   ├── config/
│   │   └── environments.ts
│   ├── constructs/
│   │   └── api-lambda.ts
│   └── stacks/
│       ├── api-stack.ts
│       ├── auth-stack.ts
│       ├── compute-stack.ts
│       ├── data-stack.ts
│       ├── observability-stack.ts
│       └── storage-stack.ts
├── lambda/
│   ├── api-get-job/
│   │   └── index.ts
│   ├── api-get-result/
│   │   └── index.ts
│   ├── api-initiate-upload/
│   │   └── index.ts
│   ├── processor/
│   │   └── index.ts
│   └── shared/
│       ├── api-response.ts
│       ├── bedrock.ts
│       ├── dynamodb.ts
│       ├── s3.ts
│       ├── textract.ts
│       ├── transcribe.ts
│       └── types.ts
├── test/
│   ├── api-stack.test.ts
│   ├── auth-stack.test.ts
│   ├── compute-stack.test.ts
│   ├── data-stack.test.ts
│   ├── observability-stack.test.ts
│   └── storage-stack.test.ts
├── cdk.json
├── jest.config.js
├── package.json
└── tsconfig.json
```

### CDK Infrastructure (`bin/` and `lib/`)

| File | Description |
|------|-------------|
| `bin/app.ts` | CDK app entrypoint. Instantiates all six stacks in dependency order, wires cross-stack references (e.g., passes the S3 bucket from StorageStack into ComputeStack), and applies project-level tags. |
| `lib/config/environments.ts` | Reads the `--context env=<name>` flag, looks up the matching environment block from `cdk.json`, and returns a typed `EnvironmentConfig` object with stage name, AWS account/region, removal policy (DESTROY for dev, RETAIN for prod), and log retention. |
| `lib/constructs/api-lambda.ts` | Reusable L3 construct (`ApiLambda`) that wraps `NodejsFunction` with shared defaults for API-facing Lambdas: Node.js 22 on ARM64, esbuild bundling with minification and source maps, X-Ray tracing, and configurable log retention. |
| `lib/stacks/auth-stack.ts` | Creates the Cognito User Pool (email sign-in, self sign-up, password policy) and a User Pool Client with SRP and password auth flows. Outputs the User Pool ID and Client ID. |
| `lib/stacks/storage-stack.ts` | Creates the KMS encryption key (with rotation), S3 upload bucket (versioned, CORS for direct upload, lifecycle rules to transition to IA after 30 days), SQS processing queue (15-min visibility timeout), dead letter queue (max 3 receives), and the S3-to-SQS event notification filtered to the `raw/` prefix. |
| `lib/stacks/data-stack.ts` | Creates the DynamoDB table (`jobId` partition key, on-demand billing, point-in-time recovery, KMS encryption, GSI on `userId + createdAt`) and the SNS notification topic for processing events. |
| `lib/stacks/compute-stack.ts` | Creates all four Lambda functions. Wires the processor to the SQS queue via an event source mapping (batch size 1, partial batch failure reporting). Grants least-privilege IAM permissions: S3 read, DynamoDB read/write, SNS publish, KMS encrypt/decrypt, and scoped Textract, Transcribe, and Bedrock access. |
| `lib/stacks/api-stack.ts` | Creates the API Gateway REST API with a Cognito authorizer, access logging, throttling (100 rps dev / 1000 rps prod), X-Ray tracing, and CORS. Defines three routes: `POST /uploads/initiate`, `GET /jobs/{jobId}`, and `GET /jobs/{jobId}/result`. |
| `lib/stacks/observability-stack.ts` | Creates CloudWatch alarms for: DLQ messages > 0, processor Lambda errors > 5 per 5 min, processor p99 duration > 10 min, and API Gateway 5xx errors > 10 per 5 min. All alarms notify via the SNS topic. |

### Lambda Functions (`lambda/`)

| File | Description |
|------|-------------|
| `lambda/api-initiate-upload/index.ts` | API handler for `POST /uploads/initiate`. Extracts the user ID from Cognito JWT claims, validates the request body (fileName, contentType, eventId), checks the content type against the allowlist, generates a UUID job ID, creates a presigned S3 PUT URL under `raw/{jobId}/{fileName}`, writes the initial job record to DynamoDB, and returns the job ID + upload URL. |
| `lambda/api-get-job/index.ts` | API handler for `GET /jobs/{jobId}`. Looks up the job in DynamoDB, verifies the requesting user owns it (userId match), and returns job metadata (status, timestamps, content type, event ID). |
| `lambda/api-get-result/index.ts` | API handler for `GET /jobs/{jobId}/result`. Same ownership check as get-job. Returns the AI analysis (summary, insights, action items, sentiment) if the job is completed, or the error message if failed. |
| `lambda/processor/index.ts` | SQS-triggered processor. Parses the S3 event from the SQS message, extracts the job ID from the S3 key, routes to Textract/Transcribe/direct-read based on content category, sends extracted text to Bedrock, saves results to DynamoDB, and publishes a completion/failure event to SNS. Implements idempotency (skips already-completed jobs), partial batch failure reporting, and selective retry (only retryable errors are re-queued). |

### Shared Lambda Utilities (`lambda/shared/`)

| File | Description |
|------|-------------|
| `lambda/shared/types.ts` | TypeScript type definitions: `JobStatus` enum (PENDING_UPLOAD, PROCESSING, EXTRACTING_TEXT, ANALYZING, COMPLETED, FAILED), `ContentCategory` enum (DOCUMENT, AUDIO, TEXT), `JobRecord` interface, `FeedbackAnalysis` and `SentimentResult` interfaces, API request/response types, and the `ALLOWED_CONTENT_TYPES` mapping from MIME types to content categories. |
| `lambda/shared/api-response.ts` | API response helpers: `success()` builds a JSON response with CORS headers, `handleError()` maps custom error classes (`ValidationError` -> 400, `NotFoundError` -> 404, `ForbiddenError` -> 403) to HTTP responses, and falls back to 500 for unhandled errors. |
| `lambda/shared/dynamodb.ts` | DynamoDB operations using the Document Client: `createJob()` with a conditional put (prevents duplicates), `getJob()`, `updateJobStatus()`, `saveResult()` (with a condition to prevent overwriting completed jobs), and `saveError()`. |
| `lambda/shared/s3.ts` | S3 operations: `generatePresignedPutUrl()` for upload initiation (1-hour expiry), `getObjectAsString()` for reading text files, and `getObjectAsBuffer()` for reading binary files. |
| `lambda/shared/textract.ts` | Calls Textract `DetectDocumentText` on an S3 object and concatenates all detected LINE blocks into a single string. |
| `lambda/shared/transcribe.ts` | Starts an async Transcribe job with automatic language detection, polls for completion with exponential backoff (5s initial, 30s cap, ~15 min max), then reads and parses the transcript JSON from S3. |
| `lambda/shared/bedrock.ts` | Sends extracted text to Bedrock with a structured prompt requesting JSON output (summary, insights, action items, sentiment). Parses the response, strips markdown fences if present, and validates/defaults the sentiment structure. |

### Tests (`test/`)

| File | Description |
|------|-------------|
| `test/auth-stack.test.ts` | Verifies the Cognito User Pool and Client are created with the expected configuration. |
| `test/storage-stack.test.ts` | Verifies S3 bucket, SQS queues, KMS key, and S3-to-SQS notification are created correctly. |
| `test/data-stack.test.ts` | Verifies the DynamoDB table (schema, GSI, encryption) and SNS topic. |
| `test/compute-stack.test.ts` | Verifies Lambda functions, IAM policies, SQS event source mapping, and environment variables. |
| `test/api-stack.test.ts` | Verifies API Gateway resources, methods, Cognito authorizer, and stage configuration. |
| `test/observability-stack.test.ts` | Verifies CloudWatch alarms and their thresholds. |

### Configuration Files

| File | Description |
|------|-------------|
| `cdk.json` | CDK app configuration. Defines the synth command (`npx ts-node bin/app.ts`), CDK feature flags, and environment-specific settings (account, region, stage, log retention) under `context.environments`. |
| `package.json` | Project dependencies and npm scripts. Key deps: `aws-cdk-lib`, `constructs`. Dev deps: `typescript`, `jest`, `ts-jest`, `esbuild` (Lambda bundling), `aws-cdk` CLI. |
| `tsconfig.json` | TypeScript config targeting ES2022, strict mode. Includes `bin/`, `lib/`, and `test/` directories. Excludes `lambda/` (Lambda code is bundled separately by esbuild via `NodejsFunction`). |
| `jest.config.js` | Jest config using `ts-jest` transform, running tests from the `test/` directory. |
