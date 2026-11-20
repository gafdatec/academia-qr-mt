# B16 — Photo of a deleted student is removed (`apps/api`, `packages/shared`)

**Status: CLOSED (2026-11-19).** verify-b16 RESULT: PASS (53/53). Audit B16-B: RESULT: PASS (0 critical/high; 1 medium + 2 low accepted: one transaction per batch of 200, daily retry of permanent bucket errors, 200 per run). Origin: production test B14-E (the photo of a deleted student stayed in the bucket).

**Decision 30 (user, 19-nov-2026):** deleting a student removes the photo from the private bucket `student-photos` (Ley 29733, minimisation). Restoring the student (SYSTEM_ADMIN) brings it back **without** photo; staff upload it again. `WITHDRAWN` students that are not deleted keep their photo. No migration, no web changes.

**How**
- `modules/students/deleted-photo-purger.ts` — `DeletedPhotoPurger.purge(studentIds?, limit = 200)`: candidates = `deletedAt` set AND `photoPath` set (oldest deletion first). **Object first, reference after:** `storage.remove(keys)`; if the bucket throws → `warn` (count only, no keys/ids), nothing written, returns 0 (retried later). Then one transaction: `updateMany where { id, photoPath: <key deleted> }` → `photoPath = null` + one audit row per cleared student (actor `null` = system, `UPDATE student`, `before.photo = 'set'`, `after.photo = 'removed: student deleted'`). Database errors are thrown.
- `StudentLifecycleService.remove` calls `purge([id])` **after** the commit; the DELETE audit gets `after.photo = 'scheduled for removal'` when the student had a photo.
- `MaintenanceService.run()` (`POST /cron/maintenance`, Railway `cron-maintenance` 03:30 Lima) calls `purge()` → `MaintenanceRunResultDto.deletedStudentPhotosRemoved`. `NotificationsModule` imports `StudentsModule` (exports the purger; no cycle).

**Gotchas**
1. The update condition is the **key that was deleted**, not `deletedAt`: if the student was restored and a new photo uploaded meanwhile, the new one is kept; if restored without a new upload, the stale reference is cleared (the object is gone).
2. Removing a missing key is not an error (S3 answers 204, local driver uses `force`), so retries are safe. S3 deletes one key per request; a failure in the middle leaves the references, and the next run deletes again.
3. Objects with no reference at all (an upload whose commit failed) are out of scope: `upload` already deletes them on failure; a bucket listing would be needed otherwise.
4. Tests: `deleted-photo-purger.spec.ts` (unit, mocks) and `test/b16-photo-purge.e2e-spec.ts` (local storage: delete → file gone + audits, restore → `hasPhoto: false`, maintenance cleans a pre-B16 row and never touches live students). The e2e asserts `>= 1` because other e2e files may run maintenance in parallel.
