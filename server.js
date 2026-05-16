const path = require("path");
const crypto = require("crypto");
const cors = require("cors");
const dotenv = require("dotenv");
const express = require("express");
const mongoose = require("mongoose");
const morgan = require("morgan");

const MenuItem = require("./models/MenuItem");
const Order = require("./models/Order");
const User = require("./models/User");
const sampleMenuItems = require("./data/sampleMenu");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/food_ordering_system";
const ORDER_STATUSES = ["Kitchen received", "Preparing", "Out for delivery", "Delivered"];
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || "freshhub-local-secret";
const USER_TOKEN_SECRET = process.env.USER_TOKEN_SECRET || "freshhub-user-secret";

let databaseConnected = false;

app.use(cors());
app.use(express.json());
app.use(morgan("dev"));
app.use(express.static(path.join(__dirname, "public")));

mongoose.set("strictQuery", true);

async function connectDatabase() {
  await mongoose.connect(MONGODB_URI, {
    serverSelectionTimeoutMS: 10000
  });

  databaseConnected = true;
  await seedMenuIfEmpty();
  console.log("MongoDB connected");
}

mongoose.connection.on("disconnected", () => {
  databaseConnected = false;
});

mongoose.connection.on("connected", () => {
  databaseConnected = true;
});

async function seedMenuIfEmpty() {
  const totalItems = await MenuItem.countDocuments();

  if (totalItems === 0) {
    await MenuItem.insertMany(sampleMenuItems);
    console.log("Sample menu items added to MongoDB");
  }
}

function getMode() {
  return databaseConnected ? "mongodb" : "disconnected";
}

function roundCurrency(value) {
  return Math.round(value * 100) / 100;
}

function generateOrderNumber() {
  return `FH-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
}

function slugify(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function createSignedToken(payload, secret) {
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
}

function verifySignedToken(token, secret) {
  if (!token || !token.includes(".")) {
    return null;
  }

  const [encodedPayload, signature] = token.split(".");
  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");

  if (signature.length !== expectedSignature.length) {
    return null;
  }

  const signaturesMatch = crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature));

  if (!signaturesMatch) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    return payload.exp > Date.now() ? payload : null;
  } catch (error) {
    return null;
  }
}

function createAdminToken() {
  return createSignedToken(
    {
      sub: ADMIN_USERNAME,
      role: "admin",
      exp: Date.now() + 24 * 60 * 60 * 1000
    },
    ADMIN_TOKEN_SECRET
  );
}

function verifyAdminToken(token) {
  const payload = verifySignedToken(token, ADMIN_TOKEN_SECRET);
  return Boolean(payload && payload.sub === ADMIN_USERNAME && payload.role === "admin");
}

function createUserToken(user) {
  return createSignedToken(
    {
      sub: String(user._id),
      role: "user",
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000
    },
    USER_TOKEN_SECRET
  );
}

function verifyUserToken(token) {
  const payload = verifySignedToken(token, USER_TOKEN_SECRET);
  return payload && payload.role === "user" ? payload : null;
}

function requireAdmin(request, response, next) {
  const authHeader = request.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";

  if (!verifyAdminToken(token)) {
    return response.status(401).json({
      message: "Admin login required."
    });
  }

  next();
}

async function optionalUser(request, response, next) {
  const authHeader = request.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const payload = verifyUserToken(token);

  if (payload) {
    request.user = await User.findById(payload.sub).select("-passwordHash -passwordSalt").lean();
  }

  next();
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const passwordHash = crypto.pbkdf2Sync(password, salt, 120000, 64, "sha512").toString("hex");
  return {
    passwordHash,
    passwordSalt: salt
  };
}

function verifyPassword(password, user) {
  const { passwordHash } = hashPassword(password, user.passwordSalt);
  return crypto.timingSafeEqual(Buffer.from(passwordHash), Buffer.from(user.passwordHash));
}

function formatUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    address: user.address || ""
  };
}

async function getMenuItems(category, search) {
  const query = {};

  if (category && category !== "All") {
    query.category = category;
  }

  if (search) {
    const searchRegex = new RegExp(search, "i");
    query.$or = [
      { name: searchRegex },
      { description: searchRegex },
      { tags: searchRegex }
    ];
  }

  return MenuItem.find(query).sort({ isPopular: -1, category: 1, name: 1 }).lean();
}

async function getMenuItemsBySlug(slugs) {
  return MenuItem.find({ slug: { $in: slugs } }).lean();
}

function buildOrder(inputItems, menuItems, customer, paymentMethod) {
  const menuBySlug = new Map(menuItems.map((item) => [item.slug, item]));
  const items = inputItems
    .map((item) => {
      const menuItem = menuBySlug.get(item.slug);

      if (!menuItem) {
        return null;
      }

      return {
        slug: menuItem.slug,
        name: menuItem.name,
        price: menuItem.price,
        quantity: item.quantity,
        image: menuItem.image
      };
    })
    .filter(Boolean);

  const subtotal = roundCurrency(items.reduce((sum, item) => sum + item.price * item.quantity, 0));
  const deliveryFee = subtotal >= 799 ? 0 : 49;
  const tax = roundCurrency(subtotal * 0.05);
  const total = roundCurrency(subtotal + deliveryFee + tax);

  return {
    orderNumber: generateOrderNumber(),
    customer,
    items,
    paymentMethod,
    subtotal,
    deliveryFee,
    tax,
    total,
    status: "Kitchen received"
  };
}

async function listOrders(limit = 20) {
  return Order.find().sort({ createdAt: -1 }).limit(limit).lean();
}

async function getAdminSummary() {
  const [stats] = await Order.aggregate([
    {
      $group: {
        _id: null,
        orders: { $sum: 1 },
        revenue: { $sum: "$total" },
        activeOrders: {
          $sum: {
            $cond: [{ $ne: ["$status", "Delivered"] }, 1, 0]
          }
        }
      }
    }
  ]);
  const menuItems = await MenuItem.countDocuments();

  return {
    menuItems,
    orders: stats?.orders || 0,
    activeOrders: stats?.activeOrders || 0,
    revenue: roundCurrency(stats?.revenue || 0)
  };
}

function sanitizeOrderItems(items) {
  if (!Array.isArray(items)) {
    return [];
  }

  return items
    .map((item) => ({
      slug: String(item.slug || "").trim().toLowerCase(),
      quantity: Math.min(Math.max(Number.parseInt(item.quantity, 10) || 0, 0), 20)
    }))
    .filter((item) => item.slug && item.quantity > 0);
}

function sanitizeMenuItem(body) {
  const name = String(body.name || "").trim();
  const category = String(body.category || "").trim();
  const description = String(body.description || "").trim();
  const price = Number(body.price);
  const image = String(body.image || "").trim();
  const tags = String(body.tags || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

  return {
    slug: slugify(body.slug || name),
    name,
    category,
    description,
    price,
    image,
    rating: Number(body.rating) || 4.5,
    prepTime: String(body.prepTime || "20 min").trim(),
    spicyLevel: body.spicyLevel || "Mild",
    tags,
    isPopular: Boolean(body.isPopular)
  };
}

function sanitizeUser(body) {
  return {
    name: String(body.name || "").trim(),
    email: String(body.email || "").trim().toLowerCase(),
    phone: String(body.phone || "").trim(),
    address: String(body.address || "").trim(),
    password: String(body.password || "")
  };
}

app.get("/api/health", (request, response) => {
  response.json({
    status: databaseConnected ? "ok" : "error",
    mode: getMode(),
    message: databaseConnected
      ? "Connected to MongoDB"
      : "MongoDB is not connected."
  });
});

app.post("/api/admin/login", (request, response) => {
  const username = String(request.body.username || "").trim();
  const password = String(request.body.password || "");

  if (username !== ADMIN_USERNAME || password !== ADMIN_PASSWORD) {
    return response.status(401).json({
      message: "Invalid admin username or password."
    });
  }

  response.json({
    token: createAdminToken(),
    username: ADMIN_USERNAME
  });
});

app.post("/api/users/signup", async (request, response, next) => {
  try {
    const userInput = sanitizeUser(request.body);

    if (!userInput.name || !userInput.email || !userInput.phone || !userInput.password) {
      return response.status(400).json({
        message: "Name, email, phone, and password are required."
      });
    }

    if (userInput.password.length < 6) {
      return response.status(400).json({
        message: "Password must be at least 6 characters."
      });
    }

    const passwordData = hashPassword(userInput.password);
    const user = await User.create({
      name: userInput.name,
      email: userInput.email,
      phone: userInput.phone,
      address: userInput.address,
      passwordHash: passwordData.passwordHash,
      passwordSalt: passwordData.passwordSalt
    });

    response.status(201).json({
      token: createUserToken(user),
      user: formatUser(user)
    });
  } catch (error) {
    if (error.code === 11000) {
      return response.status(409).json({
        message: "An account with this email already exists."
      });
    }

    next(error);
  }
});

app.post("/api/users/login", async (request, response, next) => {
  try {
    const email = String(request.body.email || "").trim().toLowerCase();
    const password = String(request.body.password || "");

    const user = await User.findOne({ email });

    if (!user || !verifyPassword(password, user)) {
      return response.status(401).json({
        message: "Invalid email or password."
      });
    }

    response.json({
      token: createUserToken(user),
      user: formatUser(user)
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/menu", async (request, response, next) => {
  try {
    const menu = await getMenuItems(request.query.category, request.query.search);
    const categories = [...new Set(menu.map((item) => item.category))].sort();

    response.json({
      mode: getMode(),
      categories,
      menu
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/menu", requireAdmin, async (request, response, next) => {
  try {
    const menuItem = sanitizeMenuItem(request.body);

    if (!menuItem.name || !menuItem.category || !menuItem.description || !menuItem.image || !menuItem.price) {
      return response.status(400).json({
        message: "Name, category, description, price, and image are required."
      });
    }

    if (menuItem.price <= 0) {
      return response.status(400).json({
        message: "Price must be greater than zero."
      });
    }

    const createdItem = await MenuItem.create(menuItem);

    response.status(201).json({
      mode: getMode(),
      item: createdItem.toObject()
    });
  } catch (error) {
    if (error.code === 11000) {
      return response.status(409).json({
        message: "A menu item with this name already exists."
      });
    }

    next(error);
  }
});

app.put("/api/menu/:slug", requireAdmin, async (request, response, next) => {
  try {
    const menuItem = sanitizeMenuItem(request.body);

    if (!menuItem.name || !menuItem.category || !menuItem.description || !menuItem.image || !menuItem.price) {
      return response.status(400).json({
        message: "Name, category, description, price, and image are required."
      });
    }

    if (menuItem.price <= 0) {
      return response.status(400).json({
        message: "Price must be greater than zero."
      });
    }

    const updatedItem = await MenuItem.findOneAndUpdate(
      { slug: request.params.slug },
      menuItem,
      {
        new: true,
        runValidators: true
      }
    ).lean();

    if (!updatedItem) {
      return response.status(404).json({
        message: "Menu item not found."
      });
    }

    response.json({
      mode: getMode(),
      item: updatedItem
    });
  } catch (error) {
    if (error.code === 11000) {
      return response.status(409).json({
        message: "A menu item with this name already exists."
      });
    }

    next(error);
  }
});

app.delete("/api/menu/:slug", requireAdmin, async (request, response, next) => {
  try {
    const deletedItem = await MenuItem.findOneAndDelete({ slug: request.params.slug }).lean();

    if (!deletedItem) {
      return response.status(404).json({
        message: "Menu item not found."
      });
    }

    response.json({
      mode: getMode(),
      item: deletedItem
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/orders", optionalUser, async (request, response, next) => {
  try {
    const cleanedItems = sanitizeOrderItems(request.body.items);
    const customer = {
      name: String(request.body.customer?.name || "").trim(),
      email: String(request.body.customer?.email || "").trim().toLowerCase(),
      phone: String(request.body.customer?.phone || "").trim(),
      address: String(request.body.customer?.address || "").trim(),
      notes: String(request.body.customer?.notes || "").trim()
    };
    const paymentMethod = request.body.paymentMethod || "Cash on Delivery";

    if (!customer.name || !customer.phone || !customer.address) {
      return response.status(400).json({
        message: "Please add your name, phone number, and delivery address."
      });
    }

    if (cleanedItems.length === 0) {
      return response.status(400).json({
        message: "Your cart is empty."
      });
    }

    const menuItems = await getMenuItemsBySlug(cleanedItems.map((item) => item.slug));
    const orderData = buildOrder(cleanedItems, menuItems, customer, paymentMethod);

    if (request.user) {
      orderData.user = request.user._id;
    }

    if (orderData.items.length === 0) {
      return response.status(400).json({
        message: "None of the selected menu items are available right now."
      });
    }

    const savedOrder = await Order.create(orderData);

    response.status(201).json({
      mode: getMode(),
      order: savedOrder.toObject()
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/orders", requireAdmin, async (request, response, next) => {
  try {
    const limit = Math.min(Number.parseInt(request.query.limit, 10) || 20, 100);
    const orders = await listOrders(limit);

    response.json({
      mode: getMode(),
      orders
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/orders/:orderNumber", async (request, response, next) => {
  try {
    const { orderNumber } = request.params;

    const order = await Order.findOne({ orderNumber }).lean();

    if (!order) {
      return response.status(404).json({ message: "Order not found." });
    }

    response.json({
      mode: getMode(),
      order
    });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/orders/:orderNumber/status", requireAdmin, async (request, response, next) => {
  try {
    const { orderNumber } = request.params;
    const { status } = request.body;

    if (!ORDER_STATUSES.includes(status)) {
      return response.status(400).json({
        message: "Invalid order status."
      });
    }

    const order = await Order.findOneAndUpdate(
      { orderNumber },
      { status },
      {
        new: true,
        runValidators: true
      }
    ).lean();

    if (!order) {
      return response.status(404).json({ message: "Order not found." });
    }

    response.json({
      mode: getMode(),
      order
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/summary", requireAdmin, async (request, response, next) => {
  try {
    response.json({
      mode: getMode(),
      summary: await getAdminSummary()
    });
  } catch (error) {
    next(error);
  }
});

app.get("/checkout", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "checkout.html"));
});

app.get("/track", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "track.html"));
});

app.get("/admin", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "admin.html"));
});

app.get("/admin-login", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "admin-login.html"));
});

app.get("/login", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "login.html"));
});

app.get("/signup", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "signup.html"));
});

app.get("*", (request, response) => {
  response.sendFile(path.join(__dirname, "public", "index.html"));
});

app.use((error, request, response, next) => {
  console.error(error);
  response.status(500).json({
    message: "Something went wrong. Please try again.",
    detail: process.env.NODE_ENV === "production" ? undefined : error.message
  });
});

connectDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Food ordering app running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("MongoDB connection failed. App server was not started.");
    console.error(error.message);
    process.exit(1);
  });
