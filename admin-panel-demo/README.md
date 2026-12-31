# OOPS COIN Admin Panel

A mobile-friendly admin panel prototype with Firebase Authentication sign-in and Firestore admin-allowlist verification.

## Admin sign-in
- Uses Firebase Email/Password Authentication.
- Keeps the session persistent in the browser.
- Checks `admins/{Firebase Auth UID}` on every restored or new session.
- Grants panel access only when the document exists and contains `role: "admin"` and `active: true`.
- Includes logout and password-reset email.
- Admin marker documents are never created or edited by this browser client.

## Required Firebase setup
1. Use Firebase project `oops-coin` and the registered web app `OOPS COIN Admin Panel`.
2. Enable Email/Password in Authentication.
3. Create the admin marker in Firebase Console at `admins/{exact Firebase Auth UID}` with `role` as String `admin` and `active` as Boolean `true`.
4. Deploy the reviewed root `firestore.rules` using Firebase CLI after confirming the rules target the correct project.

The browser client uses the public Firebase web configuration. Do not put service-account credentials, private keys, or privileged server secrets in this repository.

## Firestore rules foundation
The root `firestore.rules` allows an authenticated user to read only their own admin marker. Client writes to admin markers are blocked. All other Firestore reads/writes are denied until collection-specific rules are deliberately added.

From the repository root, after review and Firebase CLI login:
```bash
firebase use oops-coin
firebase deploy --only firestore:rules
```

## Backend integration contract
See [BACKEND_INTEGRATION_CONTRACT.md](./BACKEND_INTEGRATION_CONTRACT.md) for the proposed trusted-server endpoints, wallet/payment invariants, audit requirements, and release gates. These are implementation requirements, not deployed functions.

## Not production-ready yet
The following controls remain demo-only and do not change real accounts or money:
- User bans, withdrawal locks, task locks and coin adjustments
- Deposit verification and withdrawal payouts
- Offers, home layout publishing and notifications
- Reports and audit history

These require trusted server-side functions, server-enforced authorization, an immutable wallet ledger, idempotent payment handling, audit logging, and server-side ₹350 per-user-per-day withdrawal cap. Do not enable client writes to wallet balances or admin controls.

## Included UI
Dashboard, user management, deposits/withdrawals, offers, home layout, global and per-task emergency controls, notifications, reports, coin-adjustment preview, agent packages, LinkedIn Rent & Earn tier configuration, course-offer configuration, emergency centre, settings, and activity logs. Existing business actions remain demo-only until backend functions are added.

Frontend and production acceptance checks: see [FRONTEND_QA_CHECKLIST.md](./FRONTEND_QA_CHECKLIST.md).
