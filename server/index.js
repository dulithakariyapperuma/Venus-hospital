import "dotenv/config";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

import authRoutes from "./routes/auth.js";
import newsRoutes from "./routes/news.js";
import servicesRoutes from "./routes/services.js";
import settingsRoutes from "./routes/settings.js";
import mediaRoutes, { UPLOADS_DIR } from "./routes/media.js";
import contactRoutes from "./routes/contact.js";
import careersRoutes from "./routes/careers.js";
import { apiLimiter } from "./middleware/rateLimit.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

const PORT = process.env.PORT || 3000;
const isProd = process.env.NODE_ENV === "production";

// Behind Hostinger's TLS-terminating proxy. A fixed hop count rather than
// `true`, so req.ip cannot be spoofed by a forged X-Forwarded-For chain
// (which would otherwise let a client slip past the rate limiters below).
app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));
app.disable("x-powered-by");

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        // Vite emits a small inline bootstrap, and Tailwind ships inline styles.
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'"],
        frameSrc: ["'self'", "https://www.google.com"], // embedded map
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(isProd ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    crossOriginEmbedderPolicy: false,
    // Only meaningful once HTTPS is actually serving; harmless before that.
    hsts: isProd ? { maxAge: 31536000, includeSubDomains: true, preload: false } : false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  })
);

app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

// Uploaded media. Only sniffed real images ever land here (see routes/media.js),
// but serve them defensively anyway: never sniff the type, never execute.
app.use(
  "/uploads",
  express.static(UPLOADS_DIR, {
    index: false,
    dotfiles: "deny",
    setHeaders: (res) => {
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.setHeader("Cache-Control", "public, max-age=86400");
    },
  })
);

// Blanket limiter for the API. Login and contact add stricter ones of their own.
app.use("/api", apiLimiter);

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/news", newsRoutes);
app.use("/api/services", servicesRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/media", mediaRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/careers", careersRoutes);

// Unknown API routes answer with JSON, not Express's default HTML 404 page,
// so API clients always get a parseable body.
app.use("/api", (req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Serve the built frontend (npm run build outputs to /dist)
const distDir = path.join(__dirname, "..", "dist");
app.use(express.static(distDir));

// SPA fallback: anything not matched above (and not /api or /uploads) returns index.html
app.get(/^(?!\/api|\/uploads).*/, (req, res) => {
  const indexPath = path.join(distDir, "index.html");
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(404).send(
      "Frontend build not found. Please run 'npm run build' and ensure the 'dist' directory is present in your deployment."
    );
  }
});

// Central error handler (e.g. multer file-size errors).
// Internal failure details are logged, never returned to the client.
app.use((err, req, res, next) => {
  console.error(err);

  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File is too large (max 8MB)" });
  }
  if (err?.code?.startsWith?.("LIMIT_")) {
    return res.status(400).json({ error: "Invalid upload" });
  }

  const status = err.status || 500;
  const message = status < 500 && err.expose ? err.message : "Internal server error";
  res.status(status).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`Venus Hospital server listening on port ${PORT}`);
});
