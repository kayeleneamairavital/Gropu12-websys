const express = require("express");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;


const databaseFolder = path.join(__dirname, "Database");
fs.mkdirSync(databaseFolder, { recursive: true });
const db = new Database(path.join(databaseFolder, "biztrack.db"));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
    CREATE TABLE IF NOT EXISTS profile (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        name TEXT DEFAULT '',
        owner TEXT DEFAULT '',
        tagline TEXT DEFAULT ''
    );

    INSERT OR IGNORE INTO profile (id, name, owner, tagline)
    VALUES (1, '', '', '');

    CREATE TABLE IF NOT EXISTS revenue (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        category TEXT NOT NULL,
        amount REAL NOT NULL,
        description TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS expenses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        date TEXT NOT NULL,
        category TEXT NOT NULL,
        season TEXT DEFAULT '',
        amount REAL NOT NULL,
        description TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS fees (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        amount REAL NOT NULL,
        date TEXT NOT NULL,
        status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS supplies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        quantity INTEGER NOT NULL,
        minimum INTEGER NOT NULL,
        unit TEXT DEFAULT ''
    );
`);

function validAmount(value, allowZero = false) {
    return typeof value === "number" &&
        Number.isFinite(value) &&
        (allowZero ? value >= 0 : value > 0);
}

function validDate(value) {
    if (typeof value !== "string") return false;

    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

    if (!match) return false;

    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    const date = new Date(Date.UTC(year, month - 1, day));

    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}

function handleError(res, error) {
    console.error(error);
    res.status(500).json({ message: "A server error occurred." });
}

// Serve the existing project files from the main BizTrack folder.
// This matches the uploaded structure; a separate "public" folder is not required.
app.get("/", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/index.html", (req, res) => res.sendFile(path.join(__dirname, "index.html")));
app.get("/style.css", (req, res) => res.sendFile(path.join(__dirname, "style.css")));
app.get("/script.js", (req, res) => res.sendFile(path.join(__dirname, "script.js")));

app.get("/api/health", (req, res) => {
    res.json({ status: "BizTrack backend is running", database: "SQLite connected" });
});

app.get("/api/profile", (req, res) => {
    try {
        res.json(db.prepare("SELECT name, owner, tagline FROM profile WHERE id = 1").get());
    } catch (error) { handleError(res, error); }
});

app.put("/api/profile", (req, res) => {
    try {
        const { name, owner, tagline } = req.body;
        if (![name, owner, tagline].every(value => typeof value === "string")) {
            return res.status(400).json({ message: "Invalid profile information." });
        }
        db.prepare(`UPDATE profile SET name = ?, owner = ?, tagline = ? WHERE id = 1`)
            .run(name.trim(), owner.trim(), tagline.trim());
        res.json({ message: "Profile saved successfully." });
    } catch (error) { handleError(res, error); }
});

app.get("/api/revenue", (req, res) => {
    try {
        res.json(db.prepare("SELECT * FROM revenue ORDER BY date DESC, id DESC").all());
    } catch (error) { handleError(res, error); }
});

app.post("/api/revenue", (req, res) => {
    try {
        const { date, category, amount, desc, description } = req.body;
        if (!validDate(date) || typeof category !== "string" || !category.trim() || !validAmount(amount)) {
            return res.status(400).json({ message: "Invalid revenue information." });
        }
        const result = db.prepare(
            "INSERT INTO revenue (date, category, amount, description) VALUES (?, ?, ?, ?)"
        ).run(date, category.trim(), amount, String(desc ?? description ?? "").trim());
        res.status(201).json({ message: "Revenue added successfully.", id: Number(result.lastInsertRowid) });
    } catch (error) { handleError(res, error); }
});

app.delete("/api/revenue/:id", (req, res) => deleteRecord(res, "revenue", req.params.id));

app.get("/api/expenses", (req, res) => {
    try {
        res.json(db.prepare("SELECT * FROM expenses ORDER BY date DESC, id DESC").all());
    } catch (error) { handleError(res, error); }
});

app.post("/api/expenses", (req, res) => {
    try {
        const { date, category, season, amount, desc, description } = req.body;
        if (!validDate(date) || typeof category !== "string" || !category.trim() || !validAmount(amount)) {
            return res.status(400).json({ message: "Invalid expense information." });
        }
        const result = db.prepare(`
            INSERT INTO expenses (date, category, season, amount, description)
            VALUES (?, ?, ?, ?, ?)
        `).run(date, category.trim(), String(season || ""), amount,
            String(desc ?? description ?? "").trim());
        res.status(201).json({ message: "Expense added successfully.", id: Number(result.lastInsertRowid) });
    } catch (error) { handleError(res, error); }
});

app.delete("/api/expenses/:id", (req, res) => deleteRecord(res, "expenses", req.params.id));

app.get("/api/fees", (req, res) => {
    try {
        res.json(db.prepare("SELECT * FROM fees ORDER BY date ASC, id DESC").all());
    } catch (error) { handleError(res, error); }
});

app.post("/api/fees", (req, res) => {
    try {
        const { name, amount, date, status } = req.body;
        if (typeof name !== "string" || !name.trim() || !validAmount(amount, true) ||
            !validDate(date) || !["Paid", "Unpaid", "Pending"].includes(status)) {
            return res.status(400).json({ message: "Invalid fee information." });
        }
        const result = db.prepare(
            "INSERT INTO fees (name, amount, date, status) VALUES (?, ?, ?, ?)"
        ).run(name.trim(), amount, date, status);
        res.status(201).json({ message: "Fee added successfully.", id: Number(result.lastInsertRowid) });
    } catch (error) { handleError(res, error); }
});

app.delete("/api/fees/:id", (req, res) => deleteRecord(res, "fees", req.params.id));

app.get("/api/supplies", (req, res) => {
    try {
        res.json(db.prepare("SELECT * FROM supplies ORDER BY name ASC").all());
    } catch (error) { handleError(res, error); }
});

app.post("/api/supplies", (req, res) => {
    try {
        const { name, qty, min, unit } = req.body;
        if (typeof name !== "string" || !name.trim() ||
            !Number.isInteger(qty) || qty < 0 ||
            !Number.isInteger(min) || min < 0) {
            return res.status(400).json({ message: "Invalid supply information." });
        }

        db.prepare(`
            INSERT INTO supplies (name, quantity, minimum, unit)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(name) DO UPDATE SET
                quantity = excluded.quantity,
                minimum = excluded.minimum,
                unit = excluded.unit
        `).run(name.trim(), qty, min, String(unit || "").trim());

        const item = db.prepare("SELECT id FROM supplies WHERE name = ?").get(name.trim());
        res.status(201).json({ message: "Supply saved successfully.", id: item.id });
    } catch (error) { handleError(res, error); }
});

app.delete("/api/supplies/:id", (req, res) => deleteRecord(res, "supplies", req.params.id));

function deleteRecord(res, table, idValue) {
    try {
        const id = Number(idValue);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ message: "Invalid record ID." });
        }
        const result = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
        if (!result.changes) return res.status(404).json({ message: "Record not found." });
        res.json({ message: "Record deleted successfully." });
    } catch (error) { handleError(res, error); }
}

app.listen(PORT, () => {
    console.log(`BizTrack server running at http://localhost:${PORT}`);
    console.log(`SQLite database: ${path.join(databaseFolder, "biztrack.db")}`);
});
