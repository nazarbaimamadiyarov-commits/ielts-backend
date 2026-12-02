// Ma'lumotlar ombori: DATABASE_URL bo'lsa PostgreSQL, bo'lmasa data.json fayli
const fs = require("fs");
const path = require("path");

const SEED_TEST = {
  id: "t1", title: "Reading — Namuna test", section: "reading", duration: 20,
  questions: [
    { id: "q1", text: "Choose the correct word: She ___ to school every day.", options: ["go", "goes", "going", "gone"], answer: 1 },
    { id: "q2", text: "Synonym of 'rapid' is:", options: ["slow", "quick", "weak", "late"], answer: 1 },
    { id: "q3", text: "The capital of the UK is:", options: ["Paris", "Berlin", "London", "Rome"], answer: 2 }
  ]
};

// ---------------- PostgreSQL ----------------
function pgStore(url) {
  const { Pool } = require("pg");
  const useSsl = process.env.PGSSL === "true" || /\.render\.com/.test(url);
  const pool = new Pool({ connectionString: url, ssl: useSsl ? { rejectUnauthorized: false } : false });
  const user = (r) => r && { id: r.id, name: r.name, email: r.email, password: r.password, createdAt: r.created_at };
  const test = (r) => r && { id: r.id, title: r.title, section: r.section, duration: r.duration, questions: r.questions };
  const result = (r) => ({ id: r.id, userId: r.user_id, testId: r.test_id, testTitle: r.test_title, correct: r.correct, total: r.total, band: Number(r.band), createdAt: r.created_at });
  return {
    kind: "postgres",
    async init() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
          password TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
        CREATE TABLE IF NOT EXISTS tests (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, section TEXT NOT NULL,
          duration INT NOT NULL, questions JSONB NOT NULL);
        CREATE TABLE IF NOT EXISTS results (
          id TEXT PRIMARY KEY, user_id TEXT NOT NULL, test_id TEXT NOT NULL, test_title TEXT,
          correct INT, total INT, band NUMERIC, created_at TIMESTAMPTZ DEFAULT now());`);
      const { rows } = await pool.query("SELECT count(*)::int AS n FROM tests");
      if (rows[0].n === 0) await this.createTest(SEED_TEST);
    },
    async userByEmail(email) { return user((await pool.query("SELECT * FROM users WHERE email=$1", [email])).rows[0]); },
    async userById(id) { return user((await pool.query("SELECT * FROM users WHERE id=$1", [id])).rows[0]); },
    async createUser(u) {
      const r = await pool.query("INSERT INTO users(id,name,email,password) VALUES($1,$2,$3,$4) RETURNING *", [u.id, u.name, u.email, u.password]);
      return user(r.rows[0]);
    },
    async listUsers() { return (await pool.query("SELECT * FROM users ORDER BY created_at")).rows.map(user); },
    async listTests() { return (await pool.query("SELECT * FROM tests ORDER BY id")).rows.map(test); },
    async getTest(id) { return test((await pool.query("SELECT * FROM tests WHERE id=$1", [id])).rows[0]); },
    async createTest(t) {
      const r = await pool.query("INSERT INTO tests(id,title,section,duration,questions) VALUES($1,$2,$3,$4,$5) RETURNING *",
        [t.id, t.title, t.section, t.duration, JSON.stringify(t.questions)]);
      return test(r.rows[0]);
    },
    async saveTest(t) {
      const r = await pool.query("UPDATE tests SET title=$2, section=$3, duration=$4, questions=$5 WHERE id=$1 RETURNING *",
        [t.id, t.title, t.section, t.duration, JSON.stringify(t.questions)]);
      return test(r.rows[0]);
    },
    async deleteTest(id) { return (await pool.query("DELETE FROM tests WHERE id=$1", [id])).rowCount > 0; },
    async createResult(r) {
      const x = await pool.query("INSERT INTO results(id,user_id,test_id,test_title,correct,total,band) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
        [r.id, r.userId, r.testId, r.testTitle, r.correct, r.total, r.band]);
      return result(x.rows[0]);
    },
    async resultsByUser(uid) { return (await pool.query("SELECT * FROM results WHERE user_id=$1 ORDER BY created_at", [uid])).rows.map(result); },
    async allResults() { return (await pool.query("SELECT * FROM results ORDER BY created_at")).rows.map(result); }
  };
}

// ---------------- JSON fayl (lokal ishlash uchun) ----------------
function fileStore() {
  const file = path.join(process.env.DATA_DIR || __dirname, "data.json");
  let db;
  const save = () => fs.writeFileSync(file, JSON.stringify(db, null, 2));
  return {
    kind: "file",
    async init() {
      try { db = JSON.parse(fs.readFileSync(file, "utf8")); }
      catch { db = { users: [], results: [], tests: [SEED_TEST] }; save(); }
    },
    async userByEmail(email) { return db.users.find((u) => u.email === email) || null; },
    async userById(id) { return db.users.find((u) => u.id === id) || null; },
    async createUser(u) { const n = { ...u, createdAt: new Date().toISOString() }; db.users.push(n); save(); return n; },
    async listUsers() { return db.users; },
    async listTests() { return db.tests; },
    async getTest(id) { return db.tests.find((t) => t.id === id) || null; },
    async createTest(t) { db.tests.push(t); save(); return t; },
    async saveTest(t) { const i = db.tests.findIndex((x) => x.id === t.id); db.tests[i] = t; save(); return t; },
    async deleteTest(id) { const i = db.tests.findIndex((t) => t.id === id); if (i < 0) return false; db.tests.splice(i, 1); save(); return true; },
    async createResult(r) { const n = { ...r, createdAt: new Date().toISOString() }; db.results.push(n); save(); return n; },
    async resultsByUser(uid) { return db.results.filter((r) => r.userId === uid); },
    async allResults() { return db.results; }
  };
}

module.exports = process.env.DATABASE_URL ? pgStore(process.env.DATABASE_URL) : fileStore();
