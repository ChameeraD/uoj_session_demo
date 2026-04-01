import * as cdk from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as kms from 'aws-cdk-lib/aws-kms';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { ComputeStack } from '../lib/stacks/compute-stack';

describe('ComputeStack', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App();
    const testEnv = { account: '123456789012', region: 'us-east-1' };

    // Create mock resources in a separate stack
    const depStack = new cdk.Stack(app, 'TestDepStack', { env: testEnv });
    const key = new kms.Key(depStack, 'Key');
    const bucket = new s3.Bucket(depStack, 'Bucket');
    const queue = new sqs.Queue(depStack, 'Queue');
    const table = new dynamodb.TableV2(depStack, 'Table', {
      partitionKey: { name: 'jobId', type: dynamodb.AttributeType.STRING },
    });
    const topic = new sns.Topic(depStack, 'Topic');

    const stack = new ComputeStack(app, 'TestComputeStack', {
      env: testEnv,
      stage: 'test',
      uploadBucket: bucket,
      processingQueue: queue,
      jobsTable: table,
      notificationTopic: topic,
      encryptionKey: key,
      logRetentionDays: 7,
    });
    template = Template.fromStack(stack);
  });

  test('creates at least 4 Lambda functions', () => {
    // 4 app Lambdas + possible custom resource Lambdas for log retention
    const functions = template.findResources('AWS::Lambda::Function');
    expect(Object.keys(functions).length).toBeGreaterThanOrEqual(4);
  });

  test('processor Lambda has correct configuration', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs22.x',
      MemorySize: 1024,
      Timeout: 900,
      Architectures: ['arm64'],
    });
  });

  test('API Lambdas have correct memory', () => {
    // 3 API lambdas with 256MB
    const functions = template.findResources('AWS::Lambda::Function', {
      Properties: {
        MemorySize: 256,
      },
    });
    expect(Object.keys(functions).length).toBe(3);
  });

  test('creates SQS event source mapping', () => {
    template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      BatchSize: 1,
      FunctionResponseTypes: ['ReportBatchItemFailures'],
    });
  });

  test('processor Lambda has Bedrock invoke permissions', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'bedrock:InvokeModel',
            Effect: 'Allow',
          }),
        ]),
      },
    });
  });

  test('processor Lambda has Textract permissions', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: ['textract:DetectDocumentText', 'textract:AnalyzeDocument'],
            Effect: 'Allow',
          }),
        ]),
      },
    });
  });

  test('processor Lambda has Transcribe permissions', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: [
              'transcribe:StartTranscriptionJob',
              'transcribe:GetTranscriptionJob',
            ],
            Effect: 'Allow',
          }),
        ]),
      },
    });
  });
});
