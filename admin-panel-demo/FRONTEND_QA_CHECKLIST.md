# OOPS COIN Admin Panel — Frontend QA Checklist

Run these checks against the Netlify deploy preview after it finishes. This checklist does not replace backend/security tests.

## Authentication
- [ ] Sign in with the authorized Firebase Email/Password account.
- [ ] Confirm the matching `admins/{uid}` document has `role: "admin"` (String) and `active: true` (Boolean).
- [ ] Refresh the page and confirm the authorized session is restored.
- [ ] Sign out and confirm the login form returns.
- [ ] Sign in with a valid Firebase user without an active admin marker; confirm access is denied.
- [ ] Try password reset with the admin email.

## Navigation and responsive layout
- [ ] Open Dashboard, Users, Payments, Offers, Home Layout, Task Controls, Notifications, Reports, Coin Management, Campaigns, Emergency, Settings, and Activity Logs.
- [ ] Confirm each section opens and navigation does not reveal the login form.
- [ ] Test at a narrow Android mobile viewport and a desktop viewport.
- [ ] Confirm file image previews work for offer and home banner images.

## Demo-only interactions
- [ ] Search sample users and open/close a sample profile.
- [ ] Test task Stop/Start and Stop All/Restore All; confirm reason and confirmation prompts appear.
- [ ] Test coin adjustment preview with missing values, invalid amount, and valid values. Confirm it never claims to change a real balance.
- [ ] Confirm deposit, withdrawal, offers, notifications, and emergency payment controls clearly remain demo-only.

## Required backend acceptance tests before production
- [ ] Non-admin requests are rejected by every privileged endpoint.
- [ ] Duplicate UTR cannot create a second deposit credit.
- [ ] Replayed request IDs cannot duplicate coin adjustments or payment actions.
- [ ] ₹350 daily withdrawal cap is enforced server-side across concurrent requests and India date boundaries.
- [ ] Withdrawal Success requires confirmed payout; statuses remain Pending, Success, Failed.
- [ ] Ledger and audit records are append-only and transactionally consistent.
- [ ] Stop All changes every task category only; individual Stop changes only the selected category.
- [ ] Reasons, actor, target, timestamp, action, and before/after values are recorded.
- [ ] Rollback and restore procedures are tested.

## Release safety
Do not deploy production Firestore rules or expose this panel for real operations until the backend acceptance tests and collection-specific rules pass. The current Firestore foundation denies all application data except an authenticated user's own admin-marker read.
