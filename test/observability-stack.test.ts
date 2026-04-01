import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { ObservabilityStack } from '../lib/stacks/observability-stack';

describe('ObservabilityStack', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App();

    const depStack = new cdk.Stack(app, 'TestDepStack');
    const fn = new lambda.Function(depStack, 'ProcessorFn', {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline('exports.handler = async () => ({})'),
    });
    const dlq = new sqs.Queue(depStack, 'DLQ');
    const topic = new sns.Topic(depStack, 'Topic');
    const api = new apigateway.RestApi(depStack, 'Api');
    // REST API requires at least one method to pass validation
    api.root.addMethod('GET');

    const stack = new ObservabilityStack(app, 'TestObservabilityStack', {
      stage: 'test',
      processorFunction: fn,
      api,
      deadLetterQueue: dlq,
      notificationTopic: topic,
    });
    template = Template.fromStack(stack);
  });

  test('creates DLQ messages alarm', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'test-event-feedback-dlq-messages',
      ComparisonOperator: 'GreaterThanThreshold',
      Threshold: 0,
    });
  });

  test('creates processor error alarm', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'test-event-feedback-processor-errors',
      Threshold: 5,
    });
  });

  test('creates processor duration alarm', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'test-event-feedback-processor-duration',
      Threshold: 600000,
    });
  });

  test('creates API 5xx alarm', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'test-event-feedback-api-5xx',
      Threshold: 10,
    });
  });

  test('creates 4 alarms total', () => {
    template.resourceCountIs('AWS::CloudWatch::Alarm', 4);
  });

  test('all alarms have SNS action', () => {
    const alarms = template.findResources('AWS::CloudWatch::Alarm');
    for (const [, alarm] of Object.entries(alarms)) {
      expect((alarm as any).Properties.AlarmActions).toBeDefined();
      expect((alarm as any).Properties.AlarmActions.length).toBeGreaterThan(0);
    }
  });
});
