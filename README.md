# PixelMart API

Express 5 + TypeScript API for the PixelMart client. MongoDB stores marketplace records, ImgBB hosts product/profile images, and GridFS stores private product files. Stripe confirms payments.

## Requirements

- Node.js 20 or newer
- MongoDB Atlas or a MongoDB replica set (transactions are used for seller approval and payment fulfillment)
- Stripe account
- Google OAuth credentials if Google sign-in is enabled

## Setup

1. Install dependencies with `npm install`.
2. Set the required environment variables in the local `.env` file:

   | Variable | Purpose |
   | --- | --- |
   | `PORT` | API port; defaults to `5000` |
   | `NODE_ENV` | `development`, `test`, or `production` |
   | `CLIENT_URL` | Exact browser origin allowed by CORS and checkout return URL |
   | `BETTER_AUTH_URL` | Public origin of this API, for example `http://localhost:5000` |
   | `BETTER_AUTH_SECRET` | Better Auth signing and encryption secret (at least 32 characters) |
   | `MONGODB_URI` | MongoDB connection string |
   | `IMGBB_API_KEY` | Private ImgBB API key used by the server for uploaded images |
   | `BETTER_AUTH_JWKS_URL` | This API's Better Auth JWKS endpoint, normally `http://localhost:5000/api/auth/jwks` |
   | `GOOGLE_CLIENT_ID` | Optional Google OAuth client ID |
   | `GOOGLE_CLIENT_SECRET` | Optional Google OAuth client secret; required with the client ID |
   | `STRIPE_SECRET_KEY` | Stripe secret API key |
   | `STRIPE_WEBHOOK_SECRET` | Optional Stripe webhook signing secret |
   | `GIMINI_SECRET_KEY` | Google AI Studio Gemini API key |
   | `GEMINI_MODEL` | Optional Gemini model name; defaults to `gemini-3.5-flash-lite` |

   `.env` is ignored by Git. Do not commit credentials; use the hosting platform's secret manager in production.
3. Start the API with `npm run dev`, or build and start it with `npm run build` and `npm start`. Startup connects to MongoDB and prepares indexes before the API listens; the console reports a successful connection or exits with a clear initialization error.
4. Run `npm run seed` to create the original PixelMart Studio catalog and categories. It uploads category artwork to ImgBB and is safe to rerun. It does not create users, orders, or reviews. Seeded listings are visible in the catalog but are not purchasable until a seller uploads their digital files.
5. Promote a registered user to admin with `npm run make-admin -- user@example.com`.

The client should set `NEXT_PUBLIC_API_URL` to the API origin, for example `http://localhost:5000` in local development. CORS allows the configured `CLIENT_URL` and `http://localhost:3000` while in development. When Google sign-in is enabled, register `${BETTER_AUTH_URL}/api/auth/callback/google` as an authorized Google OAuth redirect URL.

## Authentication

The API hosts Better Auth at `/api/auth`, sharing its MongoDB `users` collection with marketplace data. Email/password auth is enabled, Google auth is enabled when both Google credentials are configured, and new accounts receive the `buyer` role. The JWT plugin exposes `/api/auth/token` and `/api/auth/jwks`. The client sends the issued JWT as a bearer token; the API verifies it against `BETTER_AUTH_JWKS_URL`, then reloads the account from MongoDB for its current role and status. Blocked accounts are denied even if their JWT is still valid.

## Payments and downloads

Checkout requests are built from the buyer's server-side cart and current approved product prices. The order remains pending until the buyer returns from Stripe Checkout and the API verifies the saved Checkout Session directly with Stripe. This return verification does not require a webhook. The buyer's session and order ownership are checked, and the Stripe session metadata, currency, and amount must match before the order is marked paid.

An optional signed webhook can also confirm payments if `STRIPE_WEBHOOK_SECRET` is configured. The endpoint is:

```text
/api/payments/webhook
```

For local webhook testing, run:

```text
stripe listen --forward-to localhost:5000/api/payments/webhook
```

Copy the printed signing secret into `STRIPE_WEBHOOK_SECRET`. Without a webhook, delayed payment methods may remain pending until the buyer returns and the API verifies the session. Product thumbnails and profile images are uploaded to ImgBB by the API; keep `IMGBB_API_KEY` server-side and never expose it as a `NEXT_PUBLIC_*` variable. Private product files are stored in MongoDB GridFS and streamed only to authenticated buyers with a paid order. Legacy images already stored in GridFS remain available through the file route.

## Collections

The API uses these top-level collections: `users`, `categories`, `products`, `sellerApplications`, `orders`, `reviews`, and `editorialReviews`. Cart and wishlist IDs, Pixel Points, and admin coupon definitions are embedded in user documents. Indexes are created when the database is first used.

The current platform commission is 10% of seller-attributed paid sales. Pixel Points are awarded once per verified order at one point per whole USD paid.

## API overview

- Health/readiness: `GET /health` (API liveness), `GET /ready` (MongoDB connection check; returns 503 when unavailable)
- Public catalog: `GET /api/products`, `GET /api/products/:id`, `GET /api/categories`, `GET /api/stats`, `GET /api/asset-of-day`
- Cart and wishlist: `/api/cart`, `/api/wishlist`
- Seller application/profile: `/api/seller/apply`, `/api/seller/profile`
- Orders and downloads: `/api/orders`, `/api/products/:id/download`
- Reviews: `/api/reviews`, `/api/admin/reviews`
- Studio editorial notes: `GET /api/reviews?source=editorial`
- Admin: `/api/admin/users`, `/api/admin/products`, `/api/admin/sellers`, `/api/admin/orders`, `/api/admin/payments`, `/api/admin/coupons`
- Dashboards: `/api/dashboard/buyer`, `/api/dashboard/seller`, `/api/dashboard/admin`
- AI chat and product suggestions: `POST /api/ai/chat`
- AI product recommendations: `POST /api/ai/recommendations`

Success responses use `{ "success": true, "data": ... }`; errors use `{ "success": false, "error": "...", "message": "..." }`. `/health` is a liveness endpoint and does not require a database connection. `/ready` pings MongoDB so the API's database readiness can be checked directly.
