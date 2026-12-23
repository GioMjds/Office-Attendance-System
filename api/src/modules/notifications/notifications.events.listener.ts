import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { PrismaService } from '../../database/prisma.service.js';
import type { IncompleteDayPayload } from '../attendance/attendance.events.js';
import type {
  CorrectionApprovedPayload,
  CorrectionCancelledPayload,
  CorrectionRejectedPayload,
  CorrectionRequestedPayload,
} from '../corrections/corrections.events.js';
import type {
  LeaveApprovedPayload,
  LeaveCancelledPayload,
  LeaveRejectedPayload,
  LeaveRequestedPayload,
} from '../leave/leave.events.js';
import { NotificationsService } from './notifications.service.js';
import type { NotificationType } from './notifications.types.js';

@Injectable()
export class NotificationsEventsListener {
  private readonly logger = new Logger(NotificationsEventsListener.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly prisma: PrismaService,
  ) {}

  @OnEvent('leave.requested')
  async onLeaveRequested(payload: LeaveRequestedPayload): Promise<void> {
    await this.quiet('leave.requested', () =>
      this.notifyDecider(
        'leave.requested',
        payload.requestId,
        payload.employeeId,
        payload.managerId,
      ),
    );
  }

  @OnEvent('correction.requested')
  async onCorrectionRequested(
    payload: CorrectionRequestedPayload,
  ): Promise<void> {
    await this.quiet('correction.requested', () =>
      this.notifyDecider(
        'correction.requested',
        payload.requestId,
        payload.employeeId,
        payload.managerId,
      ),
    );
  }

  @OnEvent('leave.approved')
  async onLeaveApproved(payload: LeaveApprovedPayload): Promise<void> {
    await this.quiet('leave.approved', () =>
      this.notifyRequester(
        'leave.approved',
        payload.requestId,
        payload.employeeId,
      ),
    );
  }

  @OnEvent('leave.rejected')
  async onLeaveRejected(payload: LeaveRejectedPayload): Promise<void> {
    await this.quiet('leave.rejected', () =>
      this.notifyRequester(
        'leave.rejected',
        payload.requestId,
        payload.employeeId,
      ),
    );
  }

  @OnEvent('leave.cancelled')
  async onLeaveCancelled(payload: LeaveCancelledPayload): Promise<void> {
    await this.quiet('leave.cancelled', () =>
      this.notifyRequester(
        'leave.cancelled',
        payload.requestId,
        payload.employeeId,
      ),
    );
  }

  @OnEvent('correction.approved')
  async onCorrectionApproved(
    payload: CorrectionApprovedPayload,
  ): Promise<void> {
    await this.quiet('correction.approved', () =>
      this.notifyRequester(
        'correction.approved',
        payload.requestId,
        payload.employeeId,
      ),
    );
  }

  @OnEvent('correction.rejected')
  async onCorrectionRejected(
    payload: CorrectionRejectedPayload,
  ): Promise<void> {
    await this.quiet('correction.rejected', () =>
      this.notifyRequester(
        'correction.rejected',
        payload.requestId,
        payload.employeeId,
      ),
    );
  }

  @OnEvent('correction.cancelled')
  async onCorrectionCancelled(
    payload: CorrectionCancelledPayload,
  ): Promise<void> {
    await this.quiet('correction.cancelled', () =>
      this.notifyRequester(
        'correction.cancelled',
        payload.requestId,
        payload.employeeId,
      ),
    );
  }

  @OnEvent('attendance.incomplete')
  async onIncompleteDay(payload: IncompleteDayPayload): Promise<void> {
    await this.quiet('attendance.incomplete', async () => {
      await this.notifications.createForRecipient({
        recipientId: payload.employeeId,
        type: 'attendance.incomplete',
        payload: { workDate: payload.workDate },
        deliveryKey: `attendance.incomplete:${payload.employeeId}:${payload.workDate}`,
      });
    });
  }

  private async notifyDecider(
    type: NotificationType,
    requestId: string,
    requesterId: string,
    managerId: string | null,
  ): Promise<void> {
    const recipients = managerId ? [managerId] : await this.hrRecipientIds();
    for (const recipientId of recipients) {
      if (recipientId === requesterId) continue;
      await this.notifications.createForRecipient({
        recipientId,
        type,
        payload: { requestId },
        deliveryKey: `${type}:${recipientId}:${requestId}`,
      });
    }
  }

  private async notifyRequester(
    type: NotificationType,
    requestId: string,
    employeeId: string,
  ): Promise<void> {
    await this.notifications.createForRecipient({
      recipientId: employeeId,
      type,
      payload: { requestId },
      deliveryKey: `${type}:${employeeId}:${requestId}`,
    });
  }

  /** No manager → every active HR/super admin. Small table: filter in JS. */
  private async hrRecipientIds(): Promise<string[]> {
    const employees = await this.prisma.db.orm.public.Employee.all();
    return employees
      .filter(
        (e) =>
          e.status === 'active' &&
          (e.role === 'hr' || e.role === 'super_admin'),
      )
      .map((e) => e.id);
  }

  /** Swallow + log: a notification failure must never surface to the emitter. */
  private async quiet(event: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      this.logger.error(
        `Notification listener failed for ${event}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
