# BFCTC Firestore Security Specification

## 1. Data Invariants

1. **Private Student Records (`/students/{studentId}`)**:
   - Contain PII (`contactNumber`, `photographURL`, `idCardURL`).
   - Only verified admins (`request.auth.token.email_verified == true` and either bootstrap admin email `kashyupkanha21@gmail.com` or existence in `/admins/{uid}`) may `get`, `list`, `update`, or `delete` student records.
   - Public registration may `create` a student record only with strict schema validation, server timestamps (`request.time`), `status == 'active'`, an approved course name from the 13-course allowlist, a valid `BFCTC-YYYY-NNNN` roll number, and an atomic write verifying both `/rollNumberCounters/{year}` (`getAfter`) and `/publicVerifications/{qrVerificationToken}` (`existsAfter`).
   - After creation, a one-time `idCardURL` attachment is permitted strictly when `existing().idCardURL == ''` and only `['idCardURL', 'updatedAt']` change, pointing to the project's Firebase Storage bucket.

2. **Public Verification Mirror (`/publicVerifications/{token}`)**:
   - Split non-PII collection readable only via single-document `get` using the unguessable QR token (`allow list: if false`).
   - Strictly forbids `contactNumber`, `photographURL`, and `idCardURL`.
   - Public creation must set `status == 'active'`; only verified admins can toggle `status` (`active` / `disabled`), edit name/course, or delete.

3. **Roll Number Counters (`/rollNumberCounters/{year}`)**:
   - Supports atomic strictly monotonic `+1` increments per year during registration transactions (`lastAllocatedNumber == existing().lastAllocatedNumber + 1`, or `1` on creation).
   - No listing, no decrements, no arbitrary jumps, no deletion.

4. **Admin Registry (`/admins/{uid}`)**:
   - Only readable by self (`request.auth.uid == uid`) or existing verified admins.
   - Only writable/deletable by verified admins; self-escalation is blocked.

## 2. The "Dirty Dozen" Attack Payloads (All Must Be Denied)

1. **Shadow Field Injection on Student Create**: Adding `isAdmin: true` or `bloodGroup: "O+"` to `/students/{id}`.
2. **Unauthorized Public Student List**: Unauthenticated or non-admin user issuing `list` on `/students`.
3. **Unauthorized Public Student Get (PII Leak)**: Non-admin issuing `get` on `/students/{studentId}`.
4. **Email Spoofing Attack**: Unverified account (`email_verified: false`) matching admin email attempting to read/delete `/students`.
5. **Counter Tampering / Roll Reset**: Setting `lastAllocatedNumber: 0` or skipping `+50` on `/rollNumberCounters/2026`.
6. **Public Verification PII Leak**: Including `contactNumber` or `photographURL` in `/publicVerifications/{token}`.
7. **Public Verification Enumeration**: Unauthenticated user issuing `list` on `/publicVerifications`.
8. **Status Spoofing on Create**: Creating a student record with `status: "disabled"` or arbitrary string `"approved_override"`.
9. **Timestamp Forgery**: Providing a past/future `createdAt` or `updatedAt` instead of `request.time`.
10. **Orphaned Student Create**: Creating `/students/{id}` without atomically creating `/publicVerifications/{token}` in the same transaction.
11. **Invalid Course Injection**: Submitting a course outside the exact 13 approved BFCTC courses.
12. **ID Poisoning**: Creating `/students/{1500-char-junk}` or using special characters violating `^[a-zA-Z0-9_\-]+$`.
