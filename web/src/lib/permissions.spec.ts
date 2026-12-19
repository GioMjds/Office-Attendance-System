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
