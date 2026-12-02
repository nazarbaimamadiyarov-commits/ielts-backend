const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const path = require("path");

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || "admin123";
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex");

const store = require("./store");
const uid = (p) => p + crypto.randomBytes(5).toString("hex");

// ---------- parol va token ----------
function hashPw(pw, salt = crypto.randomBytes(16).toString("hex")) {
  return salt + ":" + crypto.scryptSync(pw, salt, 32).toString("hex");
}
function checkPw(pw, stored) {
  const [salt, h] = stored.split(":");
  const a = Buffer.from(h, "hex"), b = crypto.scryptSync(pw, salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const b64 = (s) => Buffer.from(s).toString("base64url");
function sign(payload) {
  const body = b64(JSON.stringify({ ...payload, exp: Date.now() + 7 * 864e5 }));
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(body).digest("base64url");
  return body + "." + sig;
}
function verify(token) {
  const [body, sig] = (token || "").split(".");
  if (!body || !sig) return null;
  const good = crypto.createHmac("sha256", JWT_SECRET).update(body).digest("base64url");
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  const p = JSON.parse(Buffer.from(body, "base64url").toString());
  return p.exp > Date.now() ? p : null;
}

// async xatolarni ushlash
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- middleware ----------
const admin = (req, res, next) =>
  req.get("X-API-Key") === ADMIN_KEY ? next() : res.status(401).json({ error: "Admin kalit noto'g'ri yoki yo'q (X-API-Key)" });
const auth = h(async (req, res, next) => {
  const t = (req.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const p = verify(t);
  const user = p && (await store.userById(p.id));
  if (!user) return res.status(401).json({ error: "Token yaroqsiz yoki yo'q (Authorization: Bearer)" });
  req.user = user; next();
});
const pub = (u) => ({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt });
const hideAnswers = (t) => ({ ...t, questions: t.questions.map(({ answer, ...q }) => q) });

// ---------- ilova ----------
const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

// Endpointlar ro'yxati (sinov oynasi shu yerdan o'qiydi). lock = ADMIN_KEY kerak
const ENDPOINTS = [
  { method: "GET", url: "/api/health", title: "Server holati" },
  { method: "POST", url: "/api/auth/register", title: "Ro'yxatdan o'tish", body: { name: "Ali", email: "ali@mail.com", password: "123456" } },
  { method: "POST", url: "/api/auth/login", title: "Kirish", body: { email: "ali@mail.com", password: "123456" } },
  { method: "GET", url: "/api/auth/me", title: "Mening profilim", user: true },
  { method: "GET", url: "/api/tests", title: "Testlar ro'yxati" },
  { method: "GET", url: "/api/tests/t1", title: "Bitta test" },
  { method: "POST", url: "/api/tests/t1/submit", title: "Javob yuborish", user: true, body: { answers: { q1: 1, q2: 1, q3: 2 } } },
  { method: "GET", url: "/api/results/me", title: "Mening natijalarim", user: true },
  { method: "POST", url: "/api/tests", title: "Test qo'shish", lock: true, body: { title: "Listening 1", section: "listening", duration: 30, questions: [{ text: "2 + 2 = ?", options: ["3", "4", "5"], answer: 1 }] } },
  { method: "PUT", url: "/api/tests/t1", title: "Testni yangilash", lock: true, body: { title: "Yangi nom" } },
  { method: "DELETE", url: "/api/tests/t1", title: "Testni o'chirish", lock: true },
  { method: "GET", url: "/api/users", title: "Foydalanuvchilar", lock: true },
  { method: "GET", url: "/api/results", title: "Barcha natijalar", lock: true }
];
app.get("/api/endpoints", (_, res) => res.json(ENDPOINTS));
app.get("/api/health", (_, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Auth
app.post("/api/auth/register", h(async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password || password.length < 6)
    return res.status(400).json({ error: "name, email va kamida 6 belgili password kerak" });
  const mail = email.toLowerCase();
  if (await store.userByEmail(mail)) return res.status(409).json({ error: "Bu email band" });
  const user = await store.createUser({ id: uid("u"), name, email: mail, password: hashPw(password) });
  res.status(201).json({ user: pub(user), token: sign({ id: user.id }) });
}));
app.post("/api/auth/login", h(async (req, res) => {
  const { email, password } = req.body || {};
  const user = await store.userByEmail((email || "").toLowerCase());
  if (!user || !checkPw(password || "", user.password)) return res.status(401).json({ error: "Email yoki parol xato" });
  res.json({ user: pub(user), token: sign({ id: user.id }) });
}));
app.get("/api/auth/me", auth, (req, res) => res.json(pub(req.user)));

// Testlar
const cleanQuestions = (qs) => qs.map((q) => ({ id: q.id || uid("q"), text: q.text, options: q.options || [], answer: q.answer }));
app.get("/api/tests", h(async (req, res) => {
  const { section } = req.query;
  const list = (await store.listTests()).filter((t) => !section || t.section === section)
    .map((t) => ({ id: t.id, title: t.title, section: t.section, duration: t.duration, questions: t.questions.length }));
  res.json(list);
}));
app.get("/api/tests/:id", h(async (req, res) => {
  const t = await store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: "Test topilmadi" });
  res.json(req.get("X-API-Key") === ADMIN_KEY ? t : hideAnswers(t));
}));
app.post("/api/tests", admin, h(async (req, res) => {
  const { title, section, duration, questions } = req.body || {};
  if (!title || !Array.isArray(questions) || !questions.length)
    return res.status(400).json({ error: "title va questions[] kerak" });
  const t = await store.createTest({ id: uid("t"), title, section: section || "reading", duration: duration || 30, questions: cleanQuestions(questions) });
  res.status(201).json(t);
}));
const updateTest = h(async (req, res) => {
  const t = await store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: "Test topilmadi" });
  const { title, section, duration, questions } = req.body || {};
  if (title !== undefined) t.title = title;
  if (section !== undefined) t.section = section;
  if (duration !== undefined) t.duration = duration;
  if (Array.isArray(questions)) t.questions = cleanQuestions(questions);
  res.json(await store.saveTest(t));
});
app.put("/api/tests/:id", admin, updateTest);
app.patch("/api/tests/:id", admin, updateTest);
app.delete("/api/tests/:id", admin, h(async (req, res) => {
  if (!(await store.deleteTest(req.params.id))) return res.status(404).json({ error: "Test topilmadi" });
  res.json({ deleted: req.params.id });
}));

// Javob yuborish va natijalar
app.post("/api/tests/:id/submit", auth, h(async (req, res) => {
  const t = await store.getTest(req.params.id);
  if (!t) return res.status(404).json({ error: "Test topilmadi" });
  const answers = (req.body && req.body.answers) || {};
  const correct = t.questions.filter((q) => answers[q.id] === q.answer).length;
  const total = t.questions.length;
  const band = Math.round((correct / total) * 9 * 2) / 2;
  const r = await store.createResult({ id: uid("r"), userId: req.user.id, testId: t.id, testTitle: t.title, correct, total, band });
  res.status(201).json(r);
}));
app.get("/api/results/me", auth, h(async (req, res) => res.json(await store.resultsByUser(req.user.id))));
app.get("/api/results", admin, h(async (_, res) => res.json(await store.allResults())));
app.get("/api/users", admin, h(async (_, res) => res.json((await store.listUsers()).map(pub))));

app.use("/api", (_, res) => res.status(404).json({ error: "Endpoint topilmadi" }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Server xatosi" });
});

store.init().then(() => {
  app.listen(PORT, () => console.log("IELTS backend ishga tushdi: port " + PORT + " (ombor: " + store.kind + ")"));
}).catch((e) => { console.error("Omborni ishga tushirib bo'lmadi:", e.message); process.exit(1); });
