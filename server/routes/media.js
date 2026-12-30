import express from "express";
import multer from "multer";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { requireAuth } from "../middleware/auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOADS_DIR = path.join(__dirname, "..", "uploads");

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Image types we accept. The stored extension comes from THIS table, and the
// type is decided by inspecting the file's magic bytes - never from the
// client-supplied filename or Content-Type, both of which the uploader
// controls freely on a multipart request.
//
// SVG is deliberately not accepted: it is an XML document that can carry
// <script>, so serving one from our own origin is a stored-XSS primitive.
const IMAGE_TYPES = [
  {
    ext: ".png",
    test: (b) =>
      b.length > 8 &&
      b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  },
  {
    ext: ".jpg",
    test: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  },
  {
    ext: ".gif",
    test: (b) =>
      b.length > 6 &&
      b.toString("ascii", 0, 4) === "GIF8" &&
      ["7a", "9a"].includes(b.toString("ascii", 4, 6)),
  },
  {
    ext: ".webp",
    test: (b) =>
      b.length > 12 &&
      b.toString("ascii", 0, 4) === "RIFF" &&
      b.toString("ascii", 8, 12) === "WEBP",
  },
];

function detectImageType(buffer) {
  return IMAGE_TYPES.find((t) => t.test(buffer)) || null;
}

// Buffered in memory (capped at 8MB) so the bytes can be inspected before
// anything is written into a directory that is served over HTTP.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
});

const router = express.Router();

function publicUrlFor(req, filename) {
  return `${req.protocol}://${req.get("host")}/uploads/${filename}`;
}

// Admin: list uploaded files
router.get("/", requireAuth, async (req, res) => {
  try {
    const names = (await fsp.readdir(UPLOADS_DIR)).filter((name) => !name.startsWith("."));
    const files = await Promise.all(
      names.map(async (name) => {
        const stat = await fsp.stat(path.join(UPLOADS_DIR, name));
        return { name, url: publicUrlFor(req, name), size: stat.size, uploadedAt: stat.mtime };
      })
    );
    files.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
    res.json(files);
  } catch (err) {
    console.error("Error listing media:", err);
    res.status(500).json({ error: "Failed to list files" });
  }
});

// Admin: upload
router.post("/", requireAuth, upload.single("file"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  const type = detectImageType(req.file.buffer);
  if (!type) {
    return res.status(400).json({ error: "Only PNG, JPEG, GIF and WebP images are allowed" });
  }

  // Random name + extension from the sniffed type: nothing the client sent is
  // used to build the path.
  const filename = `${crypto.randomBytes(16).toString("hex")}${type.ext}`;

  try {
    await fsp.writeFile(path.join(UPLOADS_DIR, filename), req.file.buffer, { flag: "wx" });
    res.status(201).json({ name: filename, url: publicUrlFor(req, filename) });
  } catch (err) {
    console.error("Error saving upload:", err);
    res.status(500).json({ error: "Failed to save file" });
  }
});

// Admin: delete
router.delete("/:filename", requireAuth, async (req, res) => {
  const filename = path.basename(req.params.filename); // strips any path traversal
  const filePath = path.join(UPLOADS_DIR, filename);

  if (path.dirname(filePath) !== UPLOADS_DIR) {
    return res.status(400).json({ error: "Invalid filename" });
  }

  try {
    await fsp.unlink(filePath);
    res.json({ success: true });
  } catch (err) {
    if (err.code === "ENOENT") {
      return res.status(404).json({ error: "File not found" });
    }
    console.error("Error deleting media:", err);
    res.status(500).json({ error: "Failed to delete file" });
  }
});

export default router;
