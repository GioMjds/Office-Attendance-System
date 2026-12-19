import { ScopeService } from './scope.service.js';

describe('ScopeService.forActor', () => {
  const service = new ScopeService();

  it('gives HR an all scope', () => {
    expect(service.forActor({ employeeId: 'hr-1', role: 'hr' })).toEqual({
      kind: 'all',
      actorId: 'hr-1',
    });
  });

  it('gives a manager a team scope', () => {
    expect(service.forActor({ employeeId: 'mgr-1', role: 'manager' })).toEqual({
      kind: 'team',
      actorId: 'mgr-1',
    });
  });

  it('gives an employee a self scope', () => {
    expect(service.forActor({ employeeId: 'emp-1', role: 'employee' })).toEqual(
      { kind: 'self', actorId: 'emp-1' },
    );
  });

  it('gives payroll a self scope (locked-period restriction lives in periods)', () => {
    expect(service.forActor({ employeeId: 'pay-1', role: 'payroll' })).toEqual({
      kind: 'self',
      actorId: 'pay-1',
    });
  });

  it('gives super_admin an all scope', () => {
    expect(
      service.forActor({ employeeId: 'adm-1', role: 'super_admin' }),
    ).toEqual({
      kind: 'all',
      actorId: 'adm-1',
    });
  });

  it('fails closed to self for an unknown role', () => {
    const actor = { employeeId: 'x-1', role: 'superuser' } as never;
    expect(service.forActor(actor)).toEqual({
      kind: 'self',
      actorId: 'x-1',
    });
  });
});
