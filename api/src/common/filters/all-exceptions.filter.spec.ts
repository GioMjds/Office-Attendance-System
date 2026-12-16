import {
  BadRequestException,
  HttpStatus,
  NotFoundException,
  type ArgumentsHost,
} from '@nestjs/common';
import { DomainException } from '../errors/domain.exception.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function makeHost() {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status, json }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();

  it('maps a DomainException to the standard body with its stable code', () => {
    const { host, status, json } = makeHost();
    filter.catch(
      new DomainException(
        'LEAVE_OVERLAP',
        'Leave overlaps an existing request.',
        HttpStatus.CONFLICT,
        { conflictingRequestId: 'req-1' },
      ),
      host,
    );

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      code: 'LEAVE_OVERLAP',
      message: 'Leave overlaps an existing request.',
      details: { conflictingRequestId: 'req-1' },
    });
  });

  it('omits details when the exception carries none', () => {
    const { host, json } = makeHost();
    filter.catch(
      new DomainException(
        'PERMISSION_DENIED',
        'You do not have permission to perform this action.',
        HttpStatus.FORBIDDEN,
      ),
      host,
    );

    expect(json).toHaveBeenCalledWith({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform this action.',
    });
  });

  it('gives a plain HttpException a default code for its status', () => {
    const { host, status, json } = makeHost();
    filter.catch(new NotFoundException('Employee not found.'), host);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Employee not found.',
    });
  });

  it('joins array validation messages into one string', () => {
    const { host, json } = makeHost();
    filter.catch(
      new BadRequestException({
        message: ['page must be at least 1', 'limit is too large'],
      }),
      host,
    );

    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      code: 'BAD_REQUEST',
      message: 'page must be at least 1; limit is too large',
    });
  });

  it('maps an unknown error to a generic 500 without leaking details', () => {
    const { host, status, json } = makeHost();
    const secret = new Error('connection failed: password=hunter2');
    filter.catch(secret, host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Internal server error',
    });
    expect(JSON.stringify(json.mock.calls)).not.toContain('hunter2');
  });
});
