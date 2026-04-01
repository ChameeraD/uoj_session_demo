import * as cdk from 'aws-cdk-lib';
import * as kms from 'aws-cdk-lib/aws-kms';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { DataStack } from '../lib/stacks/data-stack';

describe('DataStack', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App();
    const testEnv = { account: '123456789012', region: 'us-east-1' };

    // Create a mock KMS key in a separate stack
    const keyStack = new cdk.Stack(app, 'TestKeyStack', { env: testEnv });
    const key = new kms.Key(keyStack, 'TestKey');

    const stack = new DataStack(app, 'TestDataStack', {
      stage: 'test',
      encryptionKey: key,
      env: testEnv,
    });
    template = Template.fromStack(stack);
  });

  test('creates a DynamoDB table with correct key schema', () => {
    template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
      KeySchema: [
        {
          AttributeName: 'jobId',
          KeyType: 'HASH',
        },
      ],
    });
  });

  test('DynamoDB table has GSI for userId-createdAt', () => {
    template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
      GlobalSecondaryIndexes: Match.arrayWith([
        Match.objectLike({
          IndexName: 'userId-createdAt-index',
          KeySchema: [
            { AttributeName: 'userId', KeyType: 'HASH' },
            { AttributeName: 'createdAt', KeyType: 'RANGE' },
          ],
        }),
      ]),
    });
  });

  test('DynamoDB table uses on-demand billing', () => {
    template.hasResourceProperties('AWS::DynamoDB::GlobalTable', {
      BillingMode: 'PAY_PER_REQUEST',
    });
  });

  test('creates an SNS topic', () => {
    template.resourceCountIs('AWS::SNS::Topic', 1);
  });

  test('outputs table name and topic ARN', () => {
    template.hasOutput('JobsTableName', {});
    template.hasOutput('NotificationTopicArn', {});
  });
});
