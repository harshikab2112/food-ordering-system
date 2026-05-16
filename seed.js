const dotenv = require("dotenv");
const mongoose = require("mongoose");

const MenuItem = require("./models/MenuItem");
const sampleMenuItems = require("./data/sampleMenu");

dotenv.config();

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/food_ordering_system";

async function seed() {
  try {
    await mongoose.connect(MONGODB_URI);
    await MenuItem.deleteMany({});
    await MenuItem.insertMany(sampleMenuItems);

    console.log(`Seeded ${sampleMenuItems.length} menu items.`);
  } catch (error) {
    console.error("Unable to seed menu items.");
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seed();
