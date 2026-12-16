import { assertTestDatabaseUrl, testDatabaseName } from './test-database.js';

describe('test-database helpers', () => {
  it('extracts the database name from a connection URL', () => {
    expect(
      testDatabaseName('postgresql://oas:oas@localhost:5433/oas_test'),
    ).toBe('oas_test');
  });

  it('accepts a *_test database', () => {
    expect(
      assertTestDatabaseUrl('postgresql://oas:oas@localhost:5433/oas_test'),
    ).toBe('oas_test');
  });

  it('refuses a non-test database', () => {
    expect(() =>
      assertTestDatabaseUrl('postgresql://oas:oas@localhost:5432/oas'),
    ).toThrow(/must end in "_test"/);
  });
});
