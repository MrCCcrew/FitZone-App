# FitZone R19 — 23 November Release Package

Base commit: `3772b9f`  
Build version: `0.1.0`

## Scope and SHA-256

| File | SHA-256 |
| --- | --- |
| `prisma/schema.prisma` | `9B05C1ED8D62360372B94F4F991F508328466D550FE41FE889EFDF190E811957` |
| `prisma/migrations/20261124010000_class_weekly_schedule_canonical/migration.sql` | `10888031FDE58535FEEC63B66A3514DC3BEF2F3BC757343D2C54F60629D43410` |
| `src/app/api/admin/classes/route.ts` | `B0995D942DB44BB7649E127E6D5DC1AED72ADC9E813202DDF3C59319514E4781` |
| `src/lib/schedule-maintenance.ts` | `692BCFCE893D45219D53D49FA17D2190D93C5B851A0195DD33106AF9F216C817` |
| `src/lib/payments/membership-booking-plan.ts` | `B56BC0471749D42D2CE477666196D4A05C5F7CD6C5FDAF8AC11814E4DD5CFC50` |
| `src/app/FitzoneApp.tsx` | `8B3F66167A716A3415F2B1B2D4601B1348D51B36A6B0C449E3FD97D7A7DBA000` |
| `src/app/coach-memory/page.tsx` | `FEC3BFE8C024E50D43919F0550E83F6FD2E3625217C6BBAD0C059AA3407F9659` |
| `src/components/LiveChatWidget.tsx` | `49C3001D5FD6EFCEB570B857BACC9DCF8620223DE0BE077FD49D574BE41E2BF8` |

## Production runbook (not executed)

1. Verify a fresh, restorable database backup by checksum and a restore drill on an isolated host.
2. Verify the target release directory hashes against this manifest and preserve the active B65 release directory.
3. Take a maintenance-window backup, then run `prisma migrate deploy` against production once only.
4. Start the new release alongside B65; verify health, schedule PATCH, and no duplicate bookings before traffic switch.
5. Roll back application traffic to the preserved B65 directory if health checks fail. The migration is additive only; rollback does not drop `weeklyDay` or `weeklyTime`.

## Backup evidence required before approval

`scripts/backup-db.sh` describes a 14-day gzip backup policy, but no backup artifact, checksum, restore log, or B65 runtime response was available in this workspace. Approval requires all four.

## Final-gate evidence (read-only)

- `src/lib/db.ts` has no local diff from Git: the temporary RC allow-list was removed while the original fail-closed test guards remain intact.
- The previously approved build record is `9HWZ2xsancfE50JwuSz8c`. No production-affecting source file changed after that result; the later additions are release/test evidence only, so a rebuild was not repeated.
- `http://127.0.0.1:3142` was unreachable from this workspace. No SSH target or host alias is documented in the repository, so B65 HTTP and remote backup evidence could not be independently read.
- Do not approve migration until an operator supplies: latest gzip path, SHA-256, successful `gzip -t`, isolated restore target, and restore-drill log. Never restore over an existing database.
