---
name: maintenance-restore-checklist
description: Plan maintenance windows, backups and disaster-recovery drills.
---

# Maintenance and disaster recovery

Use this checklist for teams responsible for scheduled maintenance, backups, or recovering a service.

1. Define the maintenance window, affected services, expected downtime, decision owner, and user communications. Document the latest time to start recovery and the checks that end the window.
2. Record the backup scope, location, retention, and recovery point and recovery time objectives. Check that the necessary dependencies and access are available to the authorized restore operator.
3. Rehearse a restore in an isolated environment. Verify data integrity and service behavior, measure the recovered data age and elapsed time, and record the drill results against the recovery objectives.
4. For production maintenance or recovery, use a `live: true` card with the applicable `orders`. Confirm the window and go or stop criteria before starting. Record the outcome and recovery details in the live-action log with `task:log live` from the main project folder.
5. Record the end-of-window checks and follow-ups, including any differences from the rehearsed plan.
