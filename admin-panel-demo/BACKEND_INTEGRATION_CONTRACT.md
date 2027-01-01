# OOPS COIN Admin Panel — Backend Integration Contract

This document defines the trusted-server boundary for the existing admin UI. It is a contract for the backend implementation, not a claim that these endpoints already exist.

## Security invariants
- Every privileged request must verify Firebase ID token and an active `admins/{uid}` marker on the server.
- Never trust a role, balance, amount, UTR, user ID, task state, or daily total supplied only by the browser.
- Do not allow browser clients to write wallet balances, payment statuses, admin markers, or audit records directly.
- All money-changing operations must be idempotent and transactional.
- Every sensitive admin action requires a non-empty reason and explicit confirmation in the UI; the server must record actor, target, action, reason, timestamp, and before/after values.
- Keep audit records append-only. Do not expose service-account credentials in this static site.

## Implemented preview endpoints
- `GET /.netlify/functions/admin-users`: verifies a Firebase ID token and active admin marker on the server, then returns up to 1,000 Firebase Authentication accounts with limited identity/metadata fields. This is an account directory only; it does not imply Firestore profiles, wallet balances, payment records, or restrictions are connected.
- `POST /.netlify/functions/admin-user-action`: accepts `uid`, `action` (`ban` or `unban`), `reason`, and `confirm: true`; verifies the active admin server-side, blocks self-action and changes to another active admin, updates Firebase Authentication `disabled` state, and records the actor/target/reason/before-after state in `adminAuditLogs`. A ban remains in effect until an admin manually unbans the account; automatic timed expiry is not implemented. This action does not yet stop app features that do not require Firebase Authentication.

## Suggested callable/server endpoints
| Endpoint | Required inputs | Server-side behavior |
|---|---|---|
| `adminListUsers` | page cursor, search | Return only necessary user fields; enforce admin authorization. |
| `adminGetUser` | userId | Return profile, wallet summary, payment summary, and restrictions. |
| `adminSetUserRestriction` | userId, restriction, enabled, reason, requestId | Update only the selected restriction and append audit entry. |
| `adminAdjustCoins` | userId, direction, amount, reason, requestId | Validate positive integer amount; write immutable ledger entry and update balance atomically. |
| `adminReviewDeposit` | depositId, decision, reason, requestId | Verify pending state, reject duplicate UTR/credit, credit once only on verified success. |
| `adminReviewWithdrawal` | withdrawalId, decision, reason, requestId | Keep manual payout workflow; mark Success only after payout is actually sent. |
| `adminSetTaskState` | taskKey or ALL, enabled, reason, requestId | Change one task only or all task keys; append audit record. |
| `adminSaveOffer` | offer fields, reason, requestId | Validate dates, links, category and publish state. |
| `adminPublishHomeLayout` | layout payload, reason, requestId | Validate and publish approved layout version. |
| `adminSendNotification` | audience, title, body, schedule | Validate audience and record delivery outcome. |
| `adminGetReports` | date range, grouping | Return server-derived aggregates, not browser-calculated balances. |
| `adminListAuditLogs` | cursor, filters | Read-only paginated audit log. |

## Wallet and payment rules
- Daily withdrawal ceiling: ₹350 per user, calculated on the server using the agreed India business-day boundary.
- Reject an amount greater than the user's remaining daily allowance.
- Use transaction/ledger-based idempotency keys to prevent duplicate credits and duplicate payouts.
- Deposit UTR must be unique after normalization; only a successful verified deposit may create one credit ledger entry.
- Withdrawal statuses are exactly Pending, Success, Failed. No Processing status.
- A Failed withdrawal must not consume the user's paid-out total; define and test reservation/release behavior before launch.
- Agent package purchases: ₹100/30 agents, ₹150/50 agents, ₹199/70 agents. Verify payment server-side before granting.
- Never collect LinkedIn passwords, Gmail passwords, session cookies, or other account credentials for the LinkedIn Rent & Earn feature.

## UI integration expectations
- Replace demo arrays and hard-coded dashboard figures with paginated server responses.
- Show loading, empty, success, and actionable error states.
- Disable submit buttons while requests are pending; pass a unique requestId for retries.
- Refresh affected views after successful server responses.
- Keep the current pre-production warning until all required endpoints, rules, and tests are deployed and independently verified.

## Release gate
Do not merge or deploy a production release until authentication/authorization, duplicate-payment handling, ₹350 daily cap, audit immutability, task emergency controls, and rollback behavior have automated tests.
