import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { ApiStack } from '../lib/stacks/api-stack';

describe('ApiStack', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App();

    const depStack = new cdk.Stack(app, 'TestDepStack');
    const userPool = new cognito.UserPool(depStack, 'UserPool');
    const fn = new lambda.Function(depStack, 'TestFn', {
      runtime: lambda.Runtime.NODEJS_22_X,
      handler: 'index.handler',
      code: lambda.Code.fromInline('exports.handler = async () => ({})'),
    });

    const stack = new ApiStack(app, 'TestApiStack', {
      stage: 'test',
      userPool,
      initiateUploadFn: fn,
      getJobFn: fn,
      getResultFn: fn,
    });
    template = Template.fromStack(stack);
  });

  test('creates a REST API', () => {
    template.resourceCountIs('AWS::ApiGateway::RestApi', 1);
  });

  test('REST API has correct name', () => {
    template.hasResourceProperties('AWS::ApiGateway::RestApi', {
      Name: 'test-event-feedback-api',
    });
  });

  test('creates a Cognito authorizer', () => {
    template.resourceCountIs('AWS::ApiGateway::Authorizer', 1);
    template.hasResourceProperties('AWS::ApiGateway::Authorizer', {
      Type: 'COGNITO_USER_POOLS',
    });
  });

  test('creates API methods with Cognito authorization', () => {
    template.hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'POST',
      AuthorizationType: 'COGNITO_USER_POOLS',
    });

    template.hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'GET',
      AuthorizationType: 'COGNITO_USER_POOLS',
    });
  });

  test('creates correct resource paths', () => {
    // /uploads
    template.hasResourceProperties('AWS::ApiGateway::Resource', {
      PathPart: 'uploads',
    });

    // /uploads/initiate
    template.hasResourceProperties('AWS::ApiGateway::Resource', {
      PathPart: 'initiate',
    });

    // /jobs
    template.hasResourceProperties('AWS::ApiGateway::Resource', {
      PathPart: 'jobs',
    });

    // /jobs/{jobId}
    template.hasResourceProperties('AWS::ApiGateway::Resource', {
      PathPart: '{jobId}',
    });

    // /jobs/{jobId}/result
    template.hasResourceProperties('AWS::ApiGateway::Resource', {
      PathPart: 'result',
    });
  });

  test('outputs API URL', () => {
    template.hasOutput('ApiUrl', {});
  });
});
