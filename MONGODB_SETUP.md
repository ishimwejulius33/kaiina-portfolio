# MongoDB setup

The API reads the private cluster URI from `MONGO_URL` in the project-root `.env` file. The Vite app only calls the API; the URI is never exposed to the browser. `MONGO-URL` and `MONGO_DB` are also accepted for existing deployments.

1. Set `MONGO_URL` in `.env`. Do not copy the real URI into a `VITE_` variable.
2. Add `ADMIN_PASSWORD` to `.env` and set it to the admin password. Keep `.env` private; it is ignored by Git.
3. Install dependencies with `npm install`.
4. Run `npm run seed` once to add the starter portfolio entries and WhatsApp/phone links. Existing collections with content are left unchanged.
5. Run `npm run dev`. This starts the API and Vite together; use the local Vite URL it prints.
6. Open the corner Admin button and sign in with `ADMIN_PASSWORD`. Work and footer contact changes are stored in MongoDB. Work images selected from the device are stored in MongoDB GridFS; supported formats are JPEG, PNG, WebP, and GIF, up to 4 MB each.

For a Vercel deployment, import the project with the repository root as the project root and add `MONGO_URL` and `ADMIN_PASSWORD` under Project Settings → Environment Variables for the environments you deploy. Vercel routes `/api/*` through the shared `api/index.js` function using `vercel.json`; the portfolio and API share the same origin. Work image uploads are persisted in the same MongoDB cluster using GridFS. Confirm that your MongoDB provider's network access list permits connections from the deployment.

For other production servers, build with `npm run build`, set `MONGO_URL` and `ADMIN_PASSWORD` on the server, then run `npm start` with `NODE_ENV=production`. Serve the app and API from the same origin over HTTPS so the admin session cookie remains secure.
