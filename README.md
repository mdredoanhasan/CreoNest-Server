# PixelMart (Server)

The backend API for PixelMart, a multi-vendor digital product marketplace. It handles authentication, products, carts, orders, payments, reviews, file delivery and role-based dashboards.

## Links

| Resource | URL |
|---|---|
| Live API | https://pixelmart-server-orcin.vercel.app |
| Live site | https://pixelmart-iota.vercel.app |
| Server repository | https://github.com/mdredoanhasan/PixelMart-Server |
| Client repository | https://github.com/mdredoanhasan/PixelMart |

## Key Features

- Better Auth with the MongoDB adapter, Google login and JWT
- Role-based access for Buyer, Seller and Admin
- Server-side product search, filtering, sorting and pagination
- MongoDB storage for cart, wishlist, orders, reviews and seller applications
- Seller and admin dashboard data, including coupons
- Product and profile image uploads
- Secure digital product downloads
- Stripe payments

## Tech Stack and NPM Packages

| Package | Purpose |
|---|---|
| express | REST API |
| mongodb | Database |
| better-auth | Authentication and sessions |
| stripe | Payments |
| cors | Allow the client origin |
| dotenv | Environment variables |

## Roles

| Role | Access |
|---|---|
| Buyer | Browse, purchase, download and review (default role) |
| Seller | Manage own products and view own sales |
| Admin | Manage users, sellers, products, orders and reviews |

## Getting Started

### Prerequisites
- Node.js (LTS) and npm
- A MongoDB database
- Stripe and Google OAuth credentials

### Installation

```bash
git clone https://github.com/mdredoanhasan/PixelMart-Server.git
cd PixelMart-Server
npm install
```

### Environment Variables

Create `.env` in the project root:

```env
PORT=5000
CLIENT_URL=http://localhost:3000
MONGODB_URI=
BETTER_AUTH_URL=http://localhost:5000
BETTER_AUTH_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
STRIPE_SECRET_KEY=
IMGBB_API_KEY=
```

### Run

```bash
npm run dev
```

## Security

- Secrets are kept in environment variables.
- Protected routes check the authenticated user's role and resource ownership on the server.
- CORS is limited to the client origin, with credentials.

## Deployment

The API is deployed on Vercel. Add every environment variable in the project settings, use the production URLs for `CLIENT_URL` and `BETTER_AUTH_URL`, and register the production callback URL in Google OAuth.
