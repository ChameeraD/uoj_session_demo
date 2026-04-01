import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { SqsEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { Construct } from 'constructs';
import * as path from 'path';
import { ApiLambda } from '../constructs/api-lambda';

export interface ComputeStackProps extends cdk.StackProps {
  readonly stage: string;
  readonly uploadBucket: s3.IBucket;
  readonly processingQueue: sqs.IQueue;
  readonly jobsTable: dynamodb.ITableV2;
  readonly notificationTopic: sns.ITopic;
  readonly encryptionKey: kms.IKey;
  readonly logRetentionDays: number;
  readonly bedrockModelId?: string;
}

export class ComputeStack extends cdk.Stack {
  public readonly processorFunction: NodejsFunction;
  public readonly initiateUploadFunction: NodejsFunction;
  public readonly getJobFunction: NodejsFunction;
  public readonly getResultFunction: NodejsFunction;

  constructor(scope: Construct, id: string, props: ComputeStackProps) {
    super(scope, id, props);

    const lambdaDir = path.join(__dirname, '../../lambda');
    const bedrockModelId =
      props.bedrockModelId ?? 'apac.anthropic.claude-3-haiku-20240307-v1:0';

    // --- Processing Lambda ---
    this.processorFunction = new NodejsFunction(this, 'ProcessorFunction', {
      entry: path.join(lambdaDir, 'processor/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 1024,
      timeout: cdk.Duration.seconds(900),
      description: 'Processes uploaded feedback files through Textract/Transcribe and Bedrock',
      environment: {
        NODE_OPTIONS: '--enable-source-maps',
        TABLE_NAME: props.jobsTable.tableName,
        BUCKET_NAME: props.uploadBucket.bucketName,
        TOPIC_ARN: props.notificationTopic.topicArn,
        BEDROCK_MODEL_ID: bedrockModelId,
      },
      tracing: lambda.Tracing.ACTIVE,
      logRetention: logs.RetentionDays.ONE_WEEK,
      bundling: {
        minify: true,
        sourceMap: true,
        externalModules: ['@aws-sdk/*'],
      },
    });

    // SQS event source mapping
    this.processorFunction.addEventSource(
      new SqsEventSource(props.processingQueue, {
        batchSize: 1,
        maxBatchingWindow: cdk.Duration.seconds(0),
        reportBatchItemFailures: true,
      })
    );

    // Processor IAM grants
    props.uploadBucket.grantRead(this.processorFunction);
    props.jobsTable.grantReadWriteData(this.processorFunction);
    props.notificationTopic.grantPublish(this.processorFunction);
    props.encryptionKey.grantEncryptDecrypt(this.processorFunction);

    // Textract permissions
    this.processorFunction.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'textract:DetectDocumentText',
          'textract:AnalyzeDocument',
        ],
        resources: ['*'],
      })
    );

    // Transcribe permissions
    this.processorFunction.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: [
          'transcribe:StartTranscriptionJob',
          'transcribe:GetTranscriptionJob',
        ],
        resources: ['*'],
      })
    );

    // Bedrock permissions (scoped to model)
    this.processorFunction.addToRolePolicy(
      new iam.PolicyStatement({
        effect: iam.Effect.ALLOW,
        actions: ['bedrock:InvokeModel'],
        resources: [
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/${bedrockModelId}`,
          `arn:aws:bedrock:*::foundation-model/*`,
        ],
      })
    );

    // --- API Lambda: Initiate Upload ---
    const initiateUpload = new ApiLambda(this, 'InitiateUploadLambda', {
      entry: path.join(lambdaDir, 'api-initiate-upload/index.ts'),
      memorySize: 256,
      timeout: cdk.Duration.seconds(30),
      description: 'Generates presigned S3 upload URL and creates job record',
      environment: {
        TABLE_NAME: props.jobsTable.tableName,
        BUCKET_NAME: props.uploadBucket.bucketName,
      },
      logRetentionDays: props.logRetentionDays,
    });
    this.initiateUploadFunction = initiateUpload.function;

    props.uploadBucket.grantPut(this.initiateUploadFunction);
    props.jobsTable.grantWriteData(this.initiateUploadFunction);
    props.encryptionKey.grantEncryptDecrypt(this.initiateUploadFunction);

    // --- API Lambda: Get Job ---
    const getJob = new ApiLambda(this, 'GetJobLambda', {
      entry: path.join(lambdaDir, 'api-get-job/index.ts'),
      description: 'Returns job status',
      environment: {
        TABLE_NAME: props.jobsTable.tableName,
      },
      logRetentionDays: props.logRetentionDays,
    });
    this.getJobFunction = getJob.function;

    props.jobsTable.grantReadData(this.getJobFunction);
    props.encryptionKey.grantDecrypt(this.getJobFunction);

    // --- API Lambda: Get Result ---
    const getResult = new ApiLambda(this, 'GetResultLambda', {
      entry: path.join(lambdaDir, 'api-get-result/index.ts'),
      description: 'Returns processed feedback results',
      environment: {
        TABLE_NAME: props.jobsTable.tableName,
      },
      logRetentionDays: props.logRetentionDays,
    });
    this.getResultFunction = getResult.function;

    props.jobsTable.grantReadData(this.getResultFunction);
    props.encryptionKey.grantDecrypt(this.getResultFunction);
  }
}
