import { rateLimit } from "express-rate-limit";

const json = (message) => (req, res) => res.status(429).json({ error: message });

/**
 * Blanket limit for the whole API. Generous - it exists to stop scripted abuse,
 * not to get in the way of normal browsing of the public pages.
 */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: json("Too many requests. Please slow down and try again shortly."),
});

/**
 * Admin login. Each attempt costs a bcrypt comparison at cost 12 (~250ms of
 * CPU), so an unthrottled endpoint is both a password-guessing oracle and a
 * cheap way to saturate the server.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: json("Too many login attempts. Please try again in 15 minutes."),
});

/**
 * Public contact form. Unthrottled, it is a free spam relay through the
 * hospital's own SMTP mailbox, which damages the domain's mail reputation.
 */
export const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: json("Too many messages sent from this address. Please try again later."),
});

/**
 * Public careers form. Each submission carries a file and sends mail through
 * the hospital's own mailbox, so it is throttled harder than the contact form.
 */
export const careersLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 3,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: json("Too many applications sent from this address. Please try again later."),
});
