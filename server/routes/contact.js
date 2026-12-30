import express from "express";
import { contactLimiter } from "../middleware/rateLimit.js";
import { getTransporter, headerSafe, displayName, field, EMAIL_RE } from "../lib/mailer.js";

const router = express.Router();

const LIMITS = { name: 100, email: 254, phone: 30, message: 5000 };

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
      // Validated above and stripped of anything header-significant. A
      // submitted address is still untrusted: staff replying to it are
      // replying to whoever filled in the form.
      replyTo: `"${displayName(name)}" <${email}>`,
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
