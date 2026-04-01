#!/bin/bash
set -e

REGION="ap-southeast-1"
CONTEXT="--context env=dev"

echo "=== Destroying all dev stacks ==="
npx cdk destroy --all $CONTEXT --force

echo ""
echo "=== Verifying no stacks remain ==="
aws cloudformation list-stacks \
  --region "$REGION" \
  --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE \
  --output table \
  --query "StackSummaries[?starts_with(StackName,'dev-')].{Name:StackName,Status:StackStatus}"

echo ""
echo "Done. All dev stacks destroyed."
