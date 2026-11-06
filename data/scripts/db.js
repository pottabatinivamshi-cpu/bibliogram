const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });
const { MongoClient } = require("mongodb");

const uri = process.env.BOOKS_MONGO_URI || "mongodb://127.0.0.1:27017";
const dbName = process.env.BOOKS_DB || "bibliogram_books";

async function connectBooksDb() {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);
  console.log(`Books DB: ${dbName}`);
  return { client, db };
}

module.exports = { connectBooksDb };
