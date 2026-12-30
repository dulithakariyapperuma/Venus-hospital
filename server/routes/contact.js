import express from "express";
import nodemailer from "nodemailer";
import { contactLimiter } from "../middleware/rateLimit.js";

const router = express.Router();

const LIMITS = { name: 100, email: 254, phone: 30, message: 5000 };

// Deliberately strict, and deliberately not a "clever" RFC 5322 regex: this
// value ends up in a mail header, so anything exotic is rejected rather than
// parsed. No whitespace, no comments, no angle brackets, no control characters.
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/;

// Strip CR/LF (and other control characters) before any value reaches a mail
// header, so a crafted submission cannot inject extra headers or split the
// message. Nodemailer also folds headers, but this does not rely on that.
function headerSafe(value) {
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  return String(value).replace(/[\r\n\t\u0000-\u001f\u007f]/g, " ").trim();
}

function field(value, max) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

function getTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
    return null;
  }

  // Built from discrete variables on purpose. Never pass a single connection
  // URL to createTransport: a URL can select the sendmail transport and run a
  // local command (GHSA-7pv9-32cg-2c45).
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: Number(SMTP_PORT) === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });
}

router.post("/", contactLimiter, async (req, res) => {
  const body = req.body || {};

  const name = field(body.name, LIMITS.name);
  const email = field(body.email, LIMITS.email);
  const message = field(body.message, LIMITS.message);
  const phone = body.phone == null || body.phone === "" ? "" : field(body.phone, LIMITS.phone);

  if (!name || !email || !message) {
    return res.status(400).json({ error: "Name, email and message are required." });
  }

  if (phone === null) {
    return res.status(400).json({ error: "Please enter a valid phone number." });
  }

  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }

  const transporter = getTransporter();

  if (!transporter) {
    // Log that a message arrived, but not the sender's personal details.
    console.warn("SMTP is not configured; a contact message could not be delivered.");
    return res.status(503).json({
      error:
        "The contact form is temporarily unavailable. Please call us instead, or try again later.",
    });
  }

  try {
    await transporter.sendMail({
      from: `"Venus Hospital Website" <${process.env.SMTP_USER}>`,
      to: process.env.CONTACT_TO_EMAIL || process.env.SMTP_USER,
      // Validated above, and stripped of anything header-significant. A
      // submitted address is still untrusted: staff replying to it are
      // replying to whoever filled in the form.
      replyTo: `"${headerSafe(name).replace(/"/g, "")}" <${email}>`,
      subject: headerSafe(`New contact form message from ${name}`).slice(0, 180),
      text: [
        `Name:  ${name}`,
        `Email: ${email}`,
        `Phone: ${phone || "N/A"}`,
        "",
        "This message was submitted through the website contact form.",
        "The sender's address is unverified - treat links and attachments with care.",
        "",
        message,
      ].join("\n"),
    });
    res.json({ success: true, delivered: true });
  } catch (err) {
    console.error("Error sending contact email:", err);
    res.status(500).json({ error: "Failed to send message" });
  }
});

export default router;
