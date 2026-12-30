import nodemailer from "nodemailer";

/**
 * Build the SMTP transport from discrete environment variables.
 *
 * Deliberately NOT a single connection URL: a URL can select the sendmail
 * transport and run a local command (GHSA-7pv9-32cg-2c45). Never change this
 * to `createTransport(process.env.SMTP_URL)`.
 *
 * @returns {import("nodemailer").Transporter|null} null when SMTP is unconfigured.
 */
export function getTransporter() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD } = process.env;

  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD) {
    return null;
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: Number(SMTP_PORT) === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
  });
}

/**
 * Strip CR/LF and other control characters before a value reaches a mail
 * header, so a crafted submission cannot inject headers or split the message.
 */
export function headerSafe(value) {
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  return String(value).replace(/[\r\n\t\u0000-\u001f\u007f]/g, " ").trim();
}

/**
 * Deliberately strict, and deliberately not a "clever" RFC 5322 regex: this
 * value ends up in a mail header, so anything exotic is rejected rather than
 * parsed. No whitespace, comments, angle brackets or control characters.
 */
export const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/;

/** Trim a string field and reject it if empty or over `max` characters. */
export function field(value, max) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

/** Quote a display name safely for use in a `"Name" <addr>` mail header. */
export function displayName(name) {
  return headerSafe(name).replace(/"/g, "");
}
