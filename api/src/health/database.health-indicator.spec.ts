import { DatabaseHealthIndicator } from './database.health-indicator.js';
import type { PrismaService } from '../database/prisma.service.js';

function makePrisma(query: ReturnType<typeof vi.fn>): PrismaService {
  const db = {
    raw: {
      sql: () => ({
        returnsRow: () => ({
          build: () => ({ plan: true }),
        }),
      }),
    },
    query,
  };
  return { db } as unknown as PrismaService;
}

describe('DatabaseHealthIndicator', () => {
  it('reports up when the ping query succeeds', async () => {
    const query = vi.fn().mockResolvedValue([{ ok: 1 }]);
    const indicator = new DatabaseHealthIndicator(makePrisma(query));

    await expect(indicator.pingCheck('database')).resolves.toEqual({
      database: { status: 'up' },
    });
    expect(query).toHaveBeenCalledWith({ plan: true });
  });

  it('reports down (without throwing) when the ping query fails', async () => {
    const query = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const indicator = new DatabaseHealthIndicator(makePrisma(query));

    await expect(indicator.pingCheck('database')).resolves.toEqual({
      database: { status: 'down', message: 'Database unreachable' },
    });
  });
});
