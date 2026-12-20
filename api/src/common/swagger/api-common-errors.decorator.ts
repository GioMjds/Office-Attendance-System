import { applyDecorators } from '@nestjs/common';
import { ApiResponse } from '@nestjs/swagger';

/**
 * Documents the standard error envelope (`{ statusCode, code, message,
 * details? }`, produced by AllExceptionsFilter) for the given statuses.
 * Applied at controller level so every operation inherits the responses;
 * resource-specific stable codes (e.g. EMPLOYEE_NOT_FOUND) are catalogued
 * in the OpenAPI description in main.ts.
 */
export type ApiErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429;

const ERROR_EXAMPLES: Record<
  ApiErrorStatus,
  { code: string; message: string; description: string }
> = {
  400: {
    code: 'BAD_REQUEST',
    message: 'Validation failed: ...',
    description: 'Request failed schema validation.',
  },
  401: {
    code: 'UNAUTHORIZED',
    message: 'Invalid access token.',
    description: 'Missing, expired, or invalid access token.',
  },
  403: {
    code: 'PERMISSION_DENIED',
    message: 'You do not have permission to perform this action.',
    description: 'The actor role lacks the required permission.',
  },
  404: {
    code: 'NOT_FOUND',
    message: 'Employee not found.',
    description:
      'Resource not found — scoped reads also use 404 to hide out-of-scope records.',
  },
  409: {
    code: 'CONFLICT',
    message: 'You already have an open clock-in.',
    description: 'State conflict (stable code in the body identifies the rule).',
  },
  422: {
    code: 'UNPROCESSABLE_ENTITY',
    message: 'Insufficient leave balance.',
    description: 'Well-formed request violating a business rule.',
  },
  429: {
    code: 'TOO_MANY_REQUESTS',
    message: 'ThrottlerException: Too Many Requests',
    description: 'Rate limit exceeded (per IP per route).',
  },
};

export function ApiCommonErrors(...statuses: ApiErrorStatus[]) {
  return applyDecorators(
    ...statuses.map((status) => {
      const example = ERROR_EXAMPLES[status];
      return ApiResponse({
        status,
        description: example.description,
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                statusCode: { type: 'number', example: status },
                code: { type: 'string', example: example.code },
                message: { type: 'string', example: example.message },
                details: { type: 'object' },
              },
            },
          },
        },
      });
    }),
  );
}
