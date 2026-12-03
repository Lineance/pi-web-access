/**
 * JavaScript-shell detection for the providers that read the URL themselves.
 *
 * A shell is a page whose server response is an empty application mount point:
 * the words the model needs do not exist in the body and never will, no matter
 * which local renderer runs. Detection turns that fact into chain behaviour —
 * the marking provider reports the signal and the chain advances to a reader
 * that renders JavaScript — while a prerendered framework page with real text
 * stays exactly where it is.
 *
 * The bias is deliberately toward false negatives. A flagged static page burns
 * a cloud-provider round trip; an unflagged shell costs one fast local attempt
 * before the chain advances anyway (and the last attempt still returns it).
 * Every signal therefore requires content poverty: a page with real text is
 * never a shell, whatever mounts it uses.
 */

/** Below this much text a page carries no content even if it has markup. */
export const JS_SHELL_TEXT_CHARS = 200;

/** Inline-script share above which markup is considered script-dominant. */
const SCRIPT_SHARE = 0.3;

export interface ShellSignal {
  /** True when the page is a JavaScript shell worth advancing past. */
  readonly needsJs: boolean;
  /** Short factual reason for `needsJs`; empty when it is false. */
  readonly reason: string;
}

/** Framework-owned markers: they do not occur outside their framework. */
const FRAMEWORK_MARKERS: readonly RegExp[] = [
  /__NEXT_DATA__/i,
  /id\s*=\s*["']?__next["']?/i,
  /data-reactroot/i,
  /__NUXT__/i,
  /id\s*=\s*["']?__nuxt["']?/i,
  /__sveltekit_/i,
  /data-v-app/i,
  /ng-version\s*=/i,
];

/** Mount points any stack may use; only trusted alongside a script tag. */
const GENERIC_MOUNT = /id\s*=\s*(?:"(?:root|app)"|'(?:root|app)'|(?:root|app)(?=[\s>/]))/i;

const NOSCRIPT_GATE = /<noscript\b[^>]*>([\s\S]*?)<\/noscript\s*>/i;

const NOSCRIPT_JAVASCRIPT_PHRASING =
  /enable\s+(?:and\s+load\s+)?javascript|启用\s*(?:javascript|js)|javascript\s+(?:is\s+)?(?:disabled|required)|需要\s*(?:启用\s*)?javascript/i;

const BOT_CHALLENGE =
  /jschl[_-]|cf-chl|challenge-platform|just\s+a\s+moment|verify\s+you\s+are\s+a\s+human/i;

const SCRIPT_BLOCK = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi;
const STRIPPED_BLOCKS =
  /<(?:style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/(?:style|noscript|template|svg)\s*>/gi;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;
const ANY_TAG = /<[^>]*>/g;

/**
 * Decide whether an HTML body is a JavaScript shell.
 *
 * `extractedText` is what a renderer produced from the body; when absent, a
 * crude tag-free estimate of the body stands in — script and style bytes never
 * count as text on either path.
 */
export function detectJsShell(html: string, extractedText: string | undefined): ShellSignal {
  const text = extractedText ?? crudeText(html);
  if (text.trim().length >= JS_SHELL_TEXT_CHARS) return { needsJs: false, reason: "" };
  if (html.length === 0) return { needsJs: false, reason: "" };

  if (BOT_CHALLENGE.test(html)) return { needsJs: true, reason: "bot challenge page" };
  if (hasNoscriptGate(html)) return { needsJs: true, reason: "noscript javascript gate" };
  if (FRAMEWORK_MARKERS.some((marker) => marker.test(html))) {
    return { needsJs: true, reason: "framework marker" };
  }
  const hasScript = /<script\b/i.test(html);
  if (GENERIC_MOUNT.test(html) && hasScript) {
    return { needsJs: true, reason: "generic mount point with scripts" };
  }
  if (hasScript && scriptShare(html) > SCRIPT_SHARE) {
    return { needsJs: true, reason: "script-dominant markup" };
  }
  return { needsJs: false, reason: "" };
}

/** Tag-free text estimate; script, style and template bytes never count. */
function crudeText(html: string): string {
  return html
    .replace(HTML_COMMENT, " ")
    .replace(SCRIPT_BLOCK, " ")
    .replace(STRIPPED_BLOCKS, " ")
    .replace(ANY_TAG, " ")
    .replace(/\s+/g, " ");
}

function hasNoscriptGate(html: string): boolean {
  const block = NOSCRIPT_GATE.exec(html);
  return block !== null && NOSCRIPT_JAVASCRIPT_PHRASING.test(block[1] ?? "");
}

/** Share of the body that is inline script source. */
function scriptShare(html: string): number {
  let scriptBytes = 0;
  for (const match of html.matchAll(SCRIPT_BLOCK)) scriptBytes += (match[1] ?? "").length;
  return html.length === 0 ? 0 : scriptBytes / html.length;
}
