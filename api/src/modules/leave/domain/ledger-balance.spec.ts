// api/src/modules/leave/domain/ledger-balance.spec.ts
import { sumLedgerEntries } from './ledger-balance.js';

describe('sumLedgerEntries', () => {
  it('empty ledger balances to 0', () => {
    expect(sumLedgerEntries([])).toBe(0);
  });

  it('grant minus approved request', () => {
    expect(sumLedgerEntries([{ deltaDays: 15 }, { deltaDays: -4 }])).toBe(11);
  });

  it('cancellation reversal restores the balance', () => {
    const afterApprove = [{ deltaDays: 15 }, { deltaDays: -4 }];
    expect(sumLedgerEntries([...afterApprove, { deltaDays: 4 }])).toBe(15);
  });
});
