# Oops-Coin
OOPS COIN Android App


## Notifications preview
- Admins publish validated in-app notifications through the trusted Netlify function.
- Broadcast messages use `audience: all`; direct messages are bound to one Firebase Auth UID.
- Authenticated app users read their own inbox through `app-notifications`; admin history is audit logged.
- This is an in-app inbox, not Android push delivery. Firebase Cloud Messaging (FCM) setup is a separate future step.
- Preview only: do not merge or deploy to production until the end-to-end Android and Admin tests pass.
