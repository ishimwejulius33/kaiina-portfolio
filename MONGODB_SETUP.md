# MongoDB setup

The Express API reads the private cluster URI from `MONGO-URL` in the project-root `.env` file. The Vite app only calls the API; the URI is never exposed to the browser.

1. Keep the existing `MONGO-URL` setting in `.env`. Do not rename or copy the real URI into a `VITE_` variable.
2. Add `ADMIN_PASSWORD` to `.env` and set it to the admin password. Keep `.env` private; it is ignored by Git.
3. Install dependencies with `npm install`.
4. Run `npm run seed` once to add the starter portfolio entries and WhatsApp/phone links. Existing collections with content are left unchanged.
5. Run `npm run dev`. This starts the API and Vite together; use the local Vite URL it prints.
6. Open the corner Admin button and sign in with `ADMIN_PASSWORD`. Work and footer contact changes are stored in MongoDB.

For production, build with `npm run build`, set `MONGO-URL`, `ADMIN_PASSWORD`, and `PORT` on the server, then run `npm start` with `NODE_ENV=production`. Serve the app and API from the same origin over HTTPS so the admin session cookie remains secure.
