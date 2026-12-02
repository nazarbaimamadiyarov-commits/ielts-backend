# IELTS Backend API

Node.js + Express + PostgreSQL. Bosh sahifada (`/`) API sinov oynasi bor.

## Lokal ishga tushirish
    npm install
    ADMIN_KEY=secret npm start
`DATABASE_URL` berilmasa, ma'lumotlar `data.json` faylida saqlanadi.
Berilsa, PostgreSQL ishlatiladi va jadvallar (users, tests, results) o'zi yaratiladi.

## Renderga joylash
1. Papkani GitHub'ga yuklang.
2. Render > New > PostgreSQL: baza yarating, "Internal Database URL" ni nusxalang.
3. Render > New > Web Service: repozitoriyani tanlang.
   Build: `npm install`, Start: `npm start`.
4. Environment: `DATABASE_URL`, `ADMIN_KEY`, `JWT_SECRET`.
