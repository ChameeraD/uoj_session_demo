#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { getEnvironmentConfig } from '../lib/config/environments';
import { AuthStack } from '../lib/stacks/auth-stack';
import { StorageStack } from '../lib/stacks/storage-stack';
import { DataStack } from '../lib/stacks/data-stack';
import { ComputeStack } from '../lib/stacks/compute-stack';
import { ApiStack } from '../lib/stacks/api-stack';
import { ObservabilityStack } from '../lib/stacks/observability-stack';

const app = new cdk.App();
const config = getEnvironmentConfig(app);
const { stage, awsEnv } = config;

const tags = {
  Project: 'event-feedback-platform',
  Environment: stage,
  ManagedBy: 'cdk',
};

// --- Auth Stack ---
const authStack = new AuthStack(app, `${stage}-AuthStack`, {
  env: awsEnv,
  stage,
  tags,
});

// --- Storage Stack ---
const storageStack = new StorageStack(app, `${stage}-StorageStack`, {
  env: awsEnv,
  stage,
  tags,
});

// --- Data Stack (depends on Storage for KMS key) ---
const dataStack = new DataStack(app, `${stage}-DataStack`, {
  env: awsEnv,
  stage,
  encryptionKey: storageStack.encryptionKey,
  tags,
});

// --- Compute Stack (depends on Auth, Storage, Data) ---
const computeStack = new ComputeStack(app, `${stage}-ComputeStack`, {
  env: awsEnv,
  stage,
  uploadBucket: storageStack.uploadBucket,
  processingQueue: storageStack.processingQueue,
  jobsTable: dataStack.jobsTable,
  notificationTopic: dataStack.notificationTopic,
  encryptionKey: storageStack.encryptionKey,
  logRetentionDays: config.logRetentionDays,
  tags,
});

// --- API Stack (depends on Auth, Compute) ---
const apiStack = new ApiStack(app, `${stage}-ApiStack`, {
  env: awsEnv,
  stage,
  userPool: authStack.userPool,
  initiateUploadFn: computeStack.initiateUploadFunction,
  getJobFn: computeStack.getJobFunction,
  getResultFn: computeStack.getResultFunction,
  tags,
});

// --- Observability Stack (depends on Compute, API, Storage, Data) ---
new ObservabilityStack(app, `${stage}-ObservabilityStack`, {
  env: awsEnv,
  stage,
  processorFunction: computeStack.processorFunction,
  api: apiStack.api,
  deadLetterQueue: storageStack.deadLetterQueue,
  notificationTopic: dataStack.notificationTopic,
  tags,
});

app.synth();
