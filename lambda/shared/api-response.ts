import { APIGatewayProxyResult } from 'aws-lambda';

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  constructor(resource: string, id: string) {
    super(`${resource} not found: ${id}`);
    this.name = 'NotFoundError';
  }
}

export class ForbiddenError extends Error {
  constructor(message = 'Access denied') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export function success(body: Record<string, unknown>, statusCode = 200): APIGatewayProxyResult {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    },
    body: JSON.stringify(body),
  };
}

export function handleError(error: unknown): APIGatewayProxyResult {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  };

  if (error instanceof ValidationError) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ message: error.message }),
    };
  }

  if (error instanceof NotFoundError) {
    return {
      statusCode: 404,
      headers,
      body: JSON.stringify({ message: error.message }),
    };
  }

  if (error instanceof ForbiddenError) {
    return {
      statusCode: 403,
      headers,
      body: JSON.stringify({ message: error.message }),
    };
  }

  console.error('Unhandled error:', error);
  return {
    statusCode: 500,
    headers,
    body: JSON.stringify({ message: 'Internal server error' }),
  };
}
