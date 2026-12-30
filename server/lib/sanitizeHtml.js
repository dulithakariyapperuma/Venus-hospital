import sanitize from "sanitize-html";

// The news editor is documented as "HTML support", and NewsArticle.jsx renders
// the result with dangerouslySetInnerHTML. That means article HTML runs in the
// origin of the live site, so it is filtered down to a presentational subset:
// no <script>, no event handlers, no <iframe>/<object>, no javascript: URLs.
const OPTIONS = {
  allowedTags: [
    "p", "br", "hr",
    "h2", "h3", "h4", "h5", "h6",
    "ul", "ol", "li",
    "strong", "b", "em", "i", "u", "s",
    "blockquote", "figure", "figcaption",
    "a", "img",
    "table", "thead", "tbody", "tr", "th", "td",
    "span", "div",
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height", "loading"],
    "*": ["class"],
  },
  // Blocks javascript:, data: and other script-bearing URL schemes.
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowedSchemesAppliedToAttributes: ["href", "src"],
  allowProtocolRelative: false,
  // Any external link opened in a new tab cannot reach back via window.opener.
  transformTags: {
    a: sanitize.simpleTransform("a", { rel: "noopener noreferrer" }),
  },
  disallowedTagsMode: "discard",
};

/**
 * Filter untrusted/author-supplied HTML down to a safe presentational subset.
 * Applied both when content is written and when it is read, so rows that were
 * stored before this filter existed are neutralised on the way out too.
 */
export function sanitizeArticleHtml(html) {
  if (typeof html !== "string" || html === "") return html ?? "";
  return sanitize(html, OPTIONS);
}

/** Strip all markup - for fields that should never carry HTML at all. */
export function stripHtml(value) {
  if (typeof value !== "string" || value === "") return value ?? "";
  return sanitize(value, { allowedTags: [], allowedAttributes: {} });
}
