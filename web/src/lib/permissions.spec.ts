import { describe, expect, it } from 'vitest';
import { hasAnyPermission, hasPermission } from './permissions';

describe('permissions', () => {
  it('mirrors the API role map for the main roles', () => {
    expect(hasPermission('employee', 'attendance:punch')).toBe(true);
    expect(hasPermission('employee', 'employees:manage')).toBe(false);
    expect(hasPermission('manager', 'leave:approve')).toBe(true);
    expect(hasPermission('manager', 'employees:manage')).toBe(false);
    expect(hasPermission('hr', 'employees:manage')).toBe(true);
    expect(hasPermission('hr', 'audit:read')).toBe(true);
  });

  it('mirrors the API correction grants', () => {
    expect(hasPermission('employee', 'correction:request')).toBe(true);
    expect(hasPermission('employee', 'correction:read')).toBe(true);
    expect(hasPermission('employee', 'correction:cancel')).toBe(true);
    expect(hasPermission('employee', 'correction:approve')).toBe(false);
    expect(hasPermission('manager', 'correction:approve')).toBe(true);
    expect(hasPermission('hr', 'correction:request')).toBe(true);
    expect(hasPermission('hr', 'correction:read')).toBe(true);
    expect(hasPermission('hr', 'correction:approve')).toBe(true);
    expect(hasPermission('hr', 'correction:cancel')).toBe(true);
    expect(hasPermission('payroll', 'correction:read')).toBe(false);
  });

  it('keeps payroll read-only', () => {
    expect(hasPermission('payroll', 'period:export')).toBe(true);
    expect(hasPermission('payroll', 'attendance:punch')).toBe(false);
    expect(hasPermission('payroll', 'employees:manage')).toBe(false);
  });

  it('denies everything without a role', () => {
    expect(hasPermission(undefined, 'attendance:read')).toBe(false);
    expect(hasAnyPermission(undefined, ['attendance:read'])).toBe(false);
  });

  it('hasAnyPermission is OR semantics', () => {
    expect(
      hasAnyPermission('employee', ['employees:manage', 'attendance:read']),
    ).toBe(true);
    expect(
      hasAnyPermission('employee', ['employees:manage', 'audit:read']),
    ).toBe(false);
  });
});
