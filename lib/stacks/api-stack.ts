import * as cdk from 'aws-cdk-lib';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface ApiStackProps extends cdk.StackProps {
  readonly stage: string;
  readonly userPool: cognito.IUserPool;
  readonly initiateUploadFn: lambda.IFunction;
  readonly getJobFn: lambda.IFunction;
  readonly getResultFn: lambda.IFunction;
}

export class ApiStack extends cdk.Stack {
  public readonly api: apigateway.RestApi;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);

    const isProd = props.stage === 'prod';

    // Access log group for API Gateway
    const accessLogGroup = new logs.LogGroup(this, 'ApiAccessLogs', {
      logGroupName: `/aws/apigateway/${props.stage}-event-feedback-api`,
      retention: isProd
        ? logs.RetentionDays.THREE_MONTHS
        : logs.RetentionDays.ONE_WEEK,
      removalPolicy: isProd
        ? cdk.RemovalPolicy.RETAIN
        : cdk.RemovalPolicy.DESTROY,
    });

    this.api = new apigateway.RestApi(this, 'EventFeedbackApi', {
      restApiName: `${props.stage}-event-feedback-api`,
      description: 'AI-powered event feedback platform API',
      deployOptions: {
        stageName: props.stage,
        accessLogDestination: new apigateway.LogGroupLogDestination(accessLogGroup),
        accessLogFormat: apigateway.AccessLogFormat.jsonWithStandardFields(),
        throttlingRateLimit: isProd ? 1000 : 100,
        throttlingBurstLimit: isProd ? 2000 : 200,
        tracingEnabled: true,
        metricsEnabled: true,
      },
      defaultCorsPreflightOptions: {
        allowOrigins: apigateway.Cors.ALL_ORIGINS,
        allowMethods: apigateway.Cors.ALL_METHODS,
        allowHeaders: [
          'Content-Type',
          'Authorization',
          'X-Amz-Date',
          'X-Api-Key',
        ],
      },
    });

    // Cognito authorizer
    const authorizer = new apigateway.CognitoUserPoolsAuthorizer(
      this,
      'CognitoAuthorizer',
      {
        cognitoUserPools: [props.userPool as cognito.UserPool],
        resultsCacheTtl: cdk.Duration.seconds(300),
      }
    );

    const authMethodOptions: apigateway.MethodOptions = {
      authorizer,
      authorizationType: apigateway.AuthorizationType.COGNITO,
    };

    // POST /uploads/initiate
    const uploads = this.api.root.addResource('uploads');
    const initiate = uploads.addResource('initiate');
    initiate.addMethod(
      'POST',
      new apigateway.LambdaIntegration(props.initiateUploadFn),
      authMethodOptions
    );

    // GET /jobs/{jobId}
    const jobs = this.api.root.addResource('jobs');
    const jobById = jobs.addResource('{jobId}');
    jobById.addMethod(
      'GET',
      new apigateway.LambdaIntegration(props.getJobFn),
      authMethodOptions
    );

    // GET /jobs/{jobId}/result
    const result = jobById.addResource('result');
    result.addMethod(
      'GET',
      new apigateway.LambdaIntegration(props.getResultFn),
      authMethodOptions
    );

    new cdk.CfnOutput(this, 'ApiUrl', {
      value: this.api.url,
      description: 'API Gateway URL',
    });
  }
}
