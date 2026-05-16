# FreshHub Food Ordering System

FreshHub is a simple food ordering project built with HTML, Tailwind CSS, AngularJS, jQuery, Express, and MongoDB. It has separate pages for the menu, user login/signup, checkout, order tracking, and admin order management.

## Features

- Simple multi-page food ordering UI with Tailwind CSS
- AngularJS menu filtering, cart state, user auth, checkout, and order tracking
- jQuery interactions for mobile navigation and modal behavior
- Express REST API for menu and orders
- MongoDB storage through Mongoose models
- Admin login for recent orders, sales summary, status updates, and adding/editing/deleting menu items
- Automatic sample menu seeding when MongoDB is empty

## Project Structure

```text
food-ordering-system/
  data/sampleMenu.js
  data/menuSamples.json
  models/MenuItem.js
  models/Order.js
  models/User.js
  public/app.js
  public/admin.html
  public/admin-login.html
  public/checkout.html
  public/index.html
  public/login.html
  public/signup.html
  public/styles.css
  public/track.html
  seed.js
  server.js
  package.json
  .env.example
```

## Setup

```powershell
npm install
Copy-Item .env.example .env
npm run seed
npm run dev
```

Open `http://localhost:3000`.

MongoDB is required. If MongoDB is not connected, the server will not start.

## Pages

- `/` - menu page
- `/login` - user login page
- `/signup` - user signup page
- `/checkout` - cart and checkout page
- `/track` - order tracking page
- `/admin-login` - admin login page
- `/admin` - admin dashboard and add menu item form

## Admin Login

Admin credentials are stored in `.env`.

```env
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin123
ADMIN_TOKEN_SECRET=change-this-secret
USER_TOKEN_SECRET=change-this-user-secret
```

Open `/admin-login`, login, then use `/admin` to update orders or add, edit, and delete menu items.

## Sample Menu Data

- `data/sampleMenu.js` is used by the seed script and automatic first-run seeding.
- `data/menuSamples.json` contains extra menu item examples you can copy into the admin form.

## MongoDB Setup

You have two easy choices.

### Option 1: Local MongoDB

1. Install MongoDB Community Server from `https://www.mongodb.com/try/download/community`.
2. Start the MongoDB service on your computer.
3. Create `.env` from `.env.example`.
4. Keep this value:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/food_ordering_system
```

5. Run:

```powershell
npm run seed
npm run dev
```

### Option 2: MongoDB Atlas

1. Create a free cluster at `https://www.mongodb.com/atlas`.
2. Create a database user and password.
3. Allow your IP address in Network Access.
4. Copy your connection string.
5. Put it in `.env` like this:

```env
MONGODB_URI=mongodb+srv://USERNAME:PASSWORD@cluster-url/food_ordering_system
```

After MongoDB is connected, `/api/health` should show `mode: "mongodb"`.

## API Routes

| Method | Route | Description |
| --- | --- | --- |
| GET | `/api/health` | Shows server and database mode |
| GET | `/api/menu` | Lists menu items |
| GET | `/api/menu?category=Pizza&search=cheese` | Filters menu items |
| POST | `/api/admin/login` | Logs in the admin |
| POST | `/api/menu` | Adds a menu item, admin only |
| PUT | `/api/menu/:slug` | Edits a menu item, admin only |
| DELETE | `/api/menu/:slug` | Deletes a menu item, admin only |
| POST | `/api/users/signup` | Creates a user account |
| POST | `/api/users/login` | Logs in a user |
| POST | `/api/orders` | Creates an order |
| GET | `/api/orders` | Lists recent orders, admin only |
| GET | `/api/orders/:orderNumber` | Looks up an order |
| PATCH | `/api/orders/:orderNumber/status` | Updates an order status, admin only |
| GET | `/api/admin/summary` | Shows menu count, order count, active orders, and revenue, admin only |

## Example Order Payload

```json
{
  "customer": {
    "name": "Aarav Sharma",
    "email": "aarav@example.com",
    "phone": "9876543210",
    "address": "42 Park Street, Bengaluru",
    "notes": "Please call on arrival."
  },
  "paymentMethod": "UPI",
  "items": [
    {
      "slug": "butter-chicken-bowl",
      "quantity": 2
    }
  ]
}
```

## Useful Commands

```bash
npm start
npm run dev
npm run seed
```
