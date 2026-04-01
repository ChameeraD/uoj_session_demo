import * as cdk from 'aws-cdk-lib';

export interface EnvironmentConfig {
  readonly stage: string;
  readonly awsEnv: cdk.Environment;
  readonly removalPolicy: cdk.RemovalPolicy;
  readonly logRetentionDays: number;
}

export function getEnvironmentConfig(app: cdk.App): EnvironmentConfig {
  const envName = app.node.tryGetContext('env') ?? 'dev';
  const environments = app.node.tryGetContext('environments');

  if (!environments || !environments[envName]) {
    throw new Error(
      `Environment "${envName}" not found in cdk.json context. Available: ${
        environments ? Object.keys(environments).join(', ') : 'none'
      }`
    );
  }

  const envConfig = environments[envName];

  return {
    stage: envConfig.stage ?? envName,
    awsEnv: {
      account: envConfig.account ?? process.env.CDK_DEFAULT_ACCOUNT,
      region: envConfig.region ?? process.env.CDK_DEFAULT_REGION,
    },
    removalPolicy:
      envName === 'prod' ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    logRetentionDays: envConfig.logRetentionDays ?? 7,
  };
}
