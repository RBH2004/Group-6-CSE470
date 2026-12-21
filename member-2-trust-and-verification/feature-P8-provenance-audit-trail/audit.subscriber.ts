import { type EntitySubscriberInterface, EventSubscriber } from 'typeorm';
import { AuditLog } from '../entities/governance.entities.js';

/**
 * P8: blocks UPDATE and DELETE of audit rows at the ORM level, including
 * repository.update()/delete() and query-builder updates (which skip entity listeners).
 * Registered in database.config.ts.
 */
@EventSubscriber()
export class AuditLogSubscriber implements EntitySubscriberInterface<AuditLog> {
  listenTo() {
    return AuditLog;
  }

  beforeUpdate(): void {
    throw new Error('Audit log entries cannot be changed.');
  }

  beforeRemove(): void {
    throw new Error('Audit log entries cannot be deleted.');
  }

  beforeSoftRemove(): void {
    throw new Error('Audit log entries cannot be deleted.');
  }
}
