import express from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import pool from "../db.js";
import { signToken, requireAuth, COOKIE_NAME } from "../middleware/auth.js";
import { loginLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

const isProd = process.env.NODE_ENV === "production";

const cookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: "lax",
  maxAge: 12 * 60 * 60 * 1000, // 12h, matches JWT expiry
  path: "/",
};

// A bcrypt hash of a random value nobody can supply, at the same cost factor
// the real hashes use. Compared against when the email does not exist, so a
// bad email costs the same time as a bad password and the response time stops
// revealing which accounts are real.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(32).toString("hex"), 12);

router.post("/login", loginLimiter, async (req, res) => {
  const { email, password } = req.body || {};

  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    return res.status(400).json({ error: "Email and password are required" });
  }

  if (email.length > 320 || password.length > 200) {
    return res.status(400).json({ error: "Invalid email or password" });
  }

  try {
    const [rows] = await pool.query(
      "SELECT id, email, password_hash FROM users WHERE email = ? LIMIT 1",
      [email]
    );
    const user = rows[0];

    const match = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);

    if (!user || !match) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const token = signToken({ id: user.id, email: user.email });
    res.cookie(COOKIE_NAME, token, cookieOptions);
    res.json({ id: user.id, email: user.email });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Login failed" });
  }
});

router.post("/logout", (req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: undefined });
  res.json({ success: true });
});

router.get("/me", requireAuth, (req, res) => {
  res.json({ id: req.user.id, email: req.user.email });
});

export default router;
