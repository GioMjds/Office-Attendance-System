import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { ClockService } from '../../common/time/clock.service.js';
import { isUniqueViolation } from '../../common/utils/unique-violation.js';

export interface GrantYearlyResult {
  year: number;
  granted: number;
  skipped: number;
}

@Injectable()
export class YearlyGrantService {
  private readonly logger = new Logger(YearlyGrantService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ClockService,
  ) {}

  async grantYearlyAllowances(year?: number): Promise<GrantYearlyResult> {
    const grantYear = year ?? this.clock.now().getFullYear();
    const employees = await this.prisma.db.orm.public.Employee.where({
      status: 'active',
    }).all();
    const allTypes = await this.prisma.db.orm.public.LeaveType.where({
      active: true,
    }).all();
    const types = allTypes.filter((t) => t.annualAllowance > 0);

    let granted = 0;
    let skipped = 0;
    for (const employee of employees) {
      for (const leaveType of types) {
        const existing = await this.prisma.db.orm.public.LeaveLedger.where({
          employeeId: employee.id,
          leaveTypeId: leaveType.id,
          reason: 'accrual',
          grantYear,
        }).first();
        if (existing) {
          skipped++;
          continue;
        }
        try {
          await this.prisma.db.orm.public.LeaveLedger.create({
            employeeId: employee.id,
            leaveTypeId: leaveType.id,
            deltaDays: leaveType.annualAllowance,
            reason: 'accrual',
            grantYear,
            requestId: null,
            note: null,
          });
          granted++;
        } catch (err) {
          if (isUniqueViolation(err)) {
            skipped++;
            continue;
          }
          throw err;
        }
      }
    }
    this.logger.log(
      `Yearly grant ${grantYear}: granted=${granted} skipped=${skipped}.`,
    );
    return { year: grantYear, granted, skipped };
  }
}
