import express from "express";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

// Public: read settings (used by Header/Footer/TopBar/Contact)
router.get("/", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT * FROM site_settings WHERE id = 1 LIMIT 1");
    res.json(rows[0] || {});
  } catch (err) {
    console.error("Error fetching settings:", err);
    res.status(500).json({ error: "Failed to load settings" });
  }
});

// Admin: update (single row, id is always 1)
router.put("/", requireAuth, async (req, res) => {
  const {
    hospital_name,
    founding_year,
    phone_primary,
    phone_secondary,
    email,
    address,
    operating_hours,
    tagline,
    facebook_url,
    youtube_url,
    linkedin_url,
  } = req.body || {};

  // Social links are rendered as <a href>. Only absolute https URLs are
  // accepted, so they can never carry javascript: or data:.
  const socialUrl = (value) => {
    if (value == null || value === "") return "";
    return typeof value === "string" && /^https:\/\/[^\s"'<>]+$/.test(value.trim()) && value.length <= 500
      ? value.trim()
      : null;
  };

  const social = {
    facebook_url: socialUrl(facebook_url),
    youtube_url: socialUrl(youtube_url),
    linkedin_url: socialUrl(linkedin_url),
  };

  const badField = Object.entries(social).find(([, v]) => v === null);
  if (badField) {
    return res.status(400).json({
      error: `${badField[0].replace("_url", "")} link must be a full https:// URL, or left empty.`,
    });
  }

  try {
    await pool.query(
      `UPDATE site_settings SET
        hospital_name = ?, founding_year = ?, phone_primary = ?, phone_secondary = ?,
        email = ?, address = ?, operating_hours = ?, tagline = ?,
        facebook_url = ?, youtube_url = ?, linkedin_url = ?
       WHERE id = 1`,
      [hospital_name, founding_year, phone_primary, phone_secondary, email, address,
       operating_hours, tagline, social.facebook_url, social.youtube_url, social.linkedin_url]
    );
    const [rows] = await pool.query("SELECT * FROM site_settings WHERE id = 1 LIMIT 1");
    res.json(rows[0]);
  } catch (err) {
    console.error("Error updating settings:", err);
    res.status(500).json({ error: "Failed to save settings" });
  }
});

export default router;
