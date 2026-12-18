import { createsManagerCycle } from './manager-cycle.js';

describe('createsManagerCycle', () => {
  it('is false for an empty ancestor chain', () => {
    expect(createsManagerCycle('emp-1', [])).toBe(false);
  });

  it('is false when the employee is not in the chain', () => {
    expect(createsManagerCycle('emp-1', ['mgr-1', 'hr-1'])).toBe(false);
  });

  it('is true when the candidate chain loops back to the employee', () => {
    // emp-1 wants mgr-1 as manager; mgr-1's chain is mgr-1 -> boss -> emp-1.
    expect(createsManagerCycle('emp-1', ['mgr-1', 'boss-1', 'emp-1'])).toBe(
      true,
    );
  });

  it('is true for direct self-assignment (candidate is the employee)', () => {
    expect(createsManagerCycle('emp-1', ['emp-1'])).toBe(true);
  });

  it('fails closed on a pre-existing loop in the data (duplicate ids)', () => {
    expect(createsManagerCycle('emp-1', ['mgr-1', 'boss-1', 'mgr-1'])).toBe(
      true,
    );
  });

  it('is false for a deep chain that never reaches the employee', () => {
    expect(createsManagerCycle('emp-1', ['a', 'b', 'c', 'd', 'e'])).toBe(false);
  });
});
