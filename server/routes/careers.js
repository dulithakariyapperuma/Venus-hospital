import express from "express";
import multer from "multer";
import { careersLimiter } from "../middleware/rateLimit.js";
import { getTransporter, headerSafe, displayName, field, EMAIL_RE } from "../lib/mailer.js";

const router = express.Router();

const LIMITS = { fullName: 100, email: 254, mobile: 30, message: 3000, position: 120 };
const MAX_RESUME_BYTES = 5 * 1024 * 1024;

// Buffered in memory: the CV is forwarded as a mail attachment and never
// written to a directory that is served over HTTP.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RESUME_BYTES, files: 1 },
});

/** A real PDF starts with "%PDF-". Checked on the bytes, not the filename. */
function isPdf(buffer) {
  return buffer?.length > 5 && buffer.toString("ascii", 0, 5) === "%PDF-";
}

router.post("/", careersLimiter, upload.single("resume"), async (req, res) => {
  const body = req.body || {};

  const fullName = field(body.fullName, LIMITS.fullName);
  const email = field(body.email, LIMITS.email);
  const mobile = field(body.mobile, LIMITS.mobile);
  const position = field(body.position, LIMITS.position) || "Unspecified position";
  const message =
    body.message == null || body.message === "" ? "" : field(body.message, LIMITS.message);

  if (!fullName || !email || !mobile) {
    return res.status(400).json({ error: "Name, email and mobile number are required." });
  }
  if (message === null) {
    return res.status(400).json({ error: "Your cover letter is too long." });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: "Please enter a valid email address." });
  }
  if (!req.file) {
    return res.status(400).json({ error: "Please attach your CV as a PDF." });
  }
  if (!isPdf(req.file.buffer)) {
    return res.status(400).json({ error: "Your CV must be a PDF file." });
  }

  const transporter = getTransporter();

  if (!transporter) {
    // Never tell an applicant their application was received when it was not.
    console.warn("SMTP is not configured; a job application could not be delivered.");
    return res.status(503).json({
      error:
        "Applications cannot be submitted right now. Please email your CV to us directly, or try again later.",
    });
  }

  try {
    await transporter.sendMail({
      from: `"Venus Hospital Careers" <${process.env.SMTP_USER}>`,
      to: process.env.CAREERS_TO_EMAIL || process.env.CONTACT_TO_EMAIL || process.env.SMTP_USER,
      replyTo: `"${displayName(fullName)}" <${email}>`,
      subject: headerSafe(`Job application: ${position} - ${fullName}`).slice(0, 180),
      text: [
        `Position: ${position}`,
        `Name:     ${fullName}`,
        `Email:    ${email}`,
        `Mobile:   ${mobile}`,
        "",
        "Submitted through the website careers form. The sender's address is",
        "unverified - treat the attachment with care.",
        "",
        message || "(no cover letter provided)",
      ].join("\n"),
      attachments: [
        {
          // Our own filename, not the uploader's.
          filename: `CV-${displayName(fullName).replace(/[^\w\- ]/g, "").slice(0, 60) || "applicant"}.pdf`,
          content: req.file.buffer,
          contentType: "application/pdf",
        },
      ],
    });
    res.json({ success: true });
  } catch (err) {
    console.error("Error sending job application:", err);
    res.status(500).json({ error: "Failed to submit your application. Please try again." });
  }
});

export default router;
