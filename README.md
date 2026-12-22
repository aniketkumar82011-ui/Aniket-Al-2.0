# ANIKET AI
**Build status: not compiled yet.**

## APK
- Android Studio: open this folder (use Gradle 8.9), Build > Generate APKs.
- Or push to GitHub (include the hidden .github folder), Actions > Build APK, download the artifact.

## Backend
Deploy backend/server.mjs on an HTTPS Node host: `node server.mjs`
Set GEMINI_API_KEY (from Google AI Studio) and APP_TOKEN (a long random password).
In the app, Settings: enter the https URL and the same token.

## Commands
open youtube · call 9876543210 · sms 9876543210 hello · whatsapp hello · email a@b.com hello
alarm 07:30 · reminder pay bill · emi 500000 10 60 (amount, yearly %, months)
Paste a YouTube link to summarise it. Search and video support depend on your Gemini model and quota.

## Not included yet
Firebase login and cloud memory (history is stored on the phone only), Gmail API (drafts only),
image generation/editing, loan tracker, user profile.
