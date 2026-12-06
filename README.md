**Live demo:** https://workout-planner-navy-five.vercel.app
# Personal Workout Planner
Web app for creating workout routines, and logging completed sessions.
Stack: HTML/JS, Firebase Auth (email/password), Cloud Firestore (Spark plan).

## Features
- Sign up / sign in / sign out with validation
- Routines: create, read, update, delete; filter by day; live updates
- Sessions: log completed sets, history sorted by date (limit 20), delete
- Admin-managed exercise library (admin role seeded manually in console)

## Run locally
1. Create a Firebase project (Spark), enable Email/Password Auth and Firestore.
2. Copy your web config into firebase-config.js.
3. Publish firestore.rules in the Firestore Rules tab.
4. Serve the folder (VS Code Live Server or `python -m http.server 8000`).

## Test accounts (dummy)
- user: test2@example.com / Test1234 password
- admin: test1@example.com / Test1234 password

## Security
See firestore.rules. Private data is owner-only; exerciseLibrary is admin-write;
admins collection is not writable from clients.
