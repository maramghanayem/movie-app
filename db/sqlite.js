const sqlite3 = require('sqlite3').verbose();
const { open } = require('sqlite');
const path = require('path');

let db;

async function initSQLite() {
  db = await open({
    filename: path.join(__dirname, 'links.db'),
    driver: sqlite3.Database
  });

  // 1) Create the new 'links' table if it doesn't exist
  //    Note that we define 'avgRating' instead of 'rating'/'review'.
  await db.run(`
    CREATE TABLE IF NOT EXISTS links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      userEmail TEXT,
      movieId TEXT,
      linkName TEXT,
      url TEXT,
      description TEXT,
      isPublic INTEGER DEFAULT 0,
      clicks INTEGER DEFAULT 0,
      avgRating REAL DEFAULT 0
    )
  `);

  // 2) If your old DB has 'rating'/'review' columns, they're ignored.
  //    If you had an older 'links' table missing 'avgRating', we can try adding it:
  try {
    await db.run(`ALTER TABLE links ADD COLUMN avgRating REAL DEFAULT 0`);
    console.log("Added 'avgRating' column to existing 'links' table (if it was missing).");
  } catch (err) {
    // If the column already exists, or if SQLite complained, ignore/log:
    // For example: "Error: SQLITE_ERROR: duplicate column name: avgRating"
    console.log("Skipping adding 'avgRating' column. Possibly it already exists:", err.message);
  }

  // 3) Create a separate 'linkReviews' table to store each user's rating & review for a link
  //    We also set a UNIQUE constraint on (linkId, userEmail) so one user can't create multiple reviews for the same link.
  await db.run(`
    CREATE TABLE IF NOT EXISTS linkReviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      linkId INTEGER,
      userEmail TEXT,
      rating REAL,
      review TEXT,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME,
      UNIQUE(linkId, userEmail)
    )
  `);

  console.log("SQLite tables are ready: 'links' + 'linkReviews'.");
}

function getDB() {
  return db;
}

module.exports = {
  initSQLite,
  getDB
};
