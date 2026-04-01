import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import { Construct } from 'constructs';

export interface ObservabilityStackProps extends cdk.StackProps {
  readonly stage: string;
  readonly processorFunction: lambda.IFunction;
  readonly api: apigateway.IRestApi;
  readonly deadLetterQueue: sqs.IQueue;
  readonly notificationTopic: sns.ITopic;
}

export class ObservabilityStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: ObservabilityStackProps) {
    super(scope, id, props);

    const alarmAction = new cloudwatchActions.SnsAction(props.notificationTopic);

    // DLQ messages alarm
    const dlqAlarm = new cloudwatch.Alarm(this, 'DLQMessagesAlarm', {
      alarmName: `${props.stage}-event-feedback-dlq-messages`,
      alarmDescription: 'Messages in the dead letter queue indicate processing failures',
      metric: props.deadLetterQueue.metricApproximateNumberOfMessagesVisible({
        period: cdk.Duration.minutes(1),
        statistic: 'Sum',
      }),
      threshold: 0,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    dlqAlarm.addAlarmAction(alarmAction);

    // Processor Lambda errors alarm
    const processorErrorAlarm = new cloudwatch.Alarm(
      this,
      'ProcessorErrorAlarm',
      {
        alarmName: `${props.stage}-event-feedback-processor-errors`,
        alarmDescription: 'Processing Lambda error rate exceeds threshold',
        metric: props.processorFunction.metricErrors({
          period: cdk.Duration.minutes(5),
          statistic: 'Sum',
        }),
        threshold: 5,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        evaluationPeriods: 1,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      }
    );
    processorErrorAlarm.addAlarmAction(alarmAction);

    // Processor Lambda duration alarm (p99)
    const processorDurationAlarm = new cloudwatch.Alarm(
      this,
      'ProcessorDurationAlarm',
      {
        alarmName: `${props.stage}-event-feedback-processor-duration`,
        alarmDescription: 'Processing Lambda p99 duration exceeds 10 minutes',
        metric: props.processorFunction.metricDuration({
          period: cdk.Duration.minutes(5),
          statistic: 'p99',
        }),
        threshold: 600000, // 10 minutes in ms
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        evaluationPeriods: 1,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      }
    );
    processorDurationAlarm.addAlarmAction(alarmAction);

    // API Gateway 5xx errors alarm
    const api5xxAlarm = new cloudwatch.Alarm(this, 'Api5xxAlarm', {
      alarmName: `${props.stage}-event-feedback-api-5xx`,
      alarmDescription: 'API Gateway 5xx error count exceeds threshold',
      metric: new cloudwatch.Metric({
        namespace: 'AWS/ApiGateway',
        metricName: '5XXError',
        dimensionsMap: {
          ApiName: `${props.stage}-event-feedback-api`,
        },
        period: cdk.Duration.minutes(5),
        statistic: 'Sum',
      }),
      threshold: 10,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    api5xxAlarm.addAlarmAction(alarmAction);
  }
}
