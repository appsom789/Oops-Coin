# OOPS COIN Admin Panel Demo

This is a static, interactive UI prototype only. It uses sample data and browser-local state. It is not connected to Firebase or any production service.

## Open
Open `index.html` in a browser, or deploy this folder as a separate static site after reviewing the demo.

## Included
- Large single-column action cards with icon actions above statistics
- Existing OOPS COIN blue/green/purple theme and app logo embedded from the current app
- Users list and sample user profile controls
- Deposit and withdrawal review mockups
- Offers with image upload preview and campaign categories
- Home banner/content placement preview
- Stop All Tasks plus independent Stop/Start controls per task section
- Confirmation, reason prompt and local demo audit log
- Notifications, history, reports, export placeholder and activity logs

## Firestore security foundation
The repository root now contains:
- `firestore.rules`: deny-by-default rules; a signed-in user can only read their own `admins/{uid}` marker. Client-side create/update/delete of admin markers is blocked.
- `firebase.json`: points Firebase CLI to that rules file.

**Do not deploy these rules yet if the Admin Panel or Android app already depends on reading/writing other Firestore collections.** They intentionally deny all application data except the user's own admin marker. Collection-specific rules and trusted backend endpoints must be designed and tested before production.

To deploy only after review, from the repository root with Firebase CLI authenticated to the correct project:
```bash
firebase use oops-coin
firebase deploy --only firestore:rules
```

The admin marker must be created by the project owner in Firebase Console or a trusted server. For the admin account, document path must be `admins/{Firebase Authentication UID}` with `role: "admin"` (string) and `active: true` (boolean). Never let clients create or edit this document.

## Safety
No real account, wallet, deposit, withdrawal, notification, task or Firebase changes occur in the current UI demo. Privileged money operations must be enforced by trusted server-side code (for example callable Cloud Functions), with server-side daily limits, idempotency, immutable transaction ledger and audit logging. Never trust browser-only checks for balances or payouts.
