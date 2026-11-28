import {readFileSync, statSync} from "node:fs";
import {join} from "node:path";

const artifact = "out";
const basePath = "/saas-analytics-dashboard/";
const origin = "https://pages.invalid";
const appRoutes = ["", "dashboard", "revenue", "customers", "delivery", "health", "settings", "guide"];

function requireFile(path) {
  if (!statSync(path, {throwIfNoEntry: false})?.isFile()) {
    throw new Error(`Missing required file: ${path}`);
  }
  return readFileSync(path);
}

function checkEntry(route) {
  const directory = route ? `${route}/` : "";
  const entry = join(artifact, directory, "index.html");
  const html = requireFile(entry).toString("utf8");
  if (!/<html[\s>]/i.test(html) || !/<title[\s>]/i.test(html)) {
    throw new Error(`Invalid HTML entry point: ${entry}`);
  }

  let hasNextScript = false;
  // Match attributes in generated tags, avoiding serialized data inside scripts.
  for (const tag of html.matchAll(/<(?:a|link|script|img)\s+[^>]*>/gi)) {
    for (const [, target] of tag[0].matchAll(/\s(?:href|src)=["']([^"']+)["']/gi)) {
      const url = new URL(target, origin + basePath + directory);
      if (url.origin !== origin) continue;
      if (!url.pathname.startsWith(basePath)) {
        throw new Error(`${entry} links outside the Pages base path: ${target}`);
      }
      const relative = decodeURIComponent(url.pathname.slice(basePath.length));
      const path = join(artifact, relative);
      const file = statSync(path, {throwIfNoEntry: false});
      const exists = file?.isDirectory()
          ? statSync(join(path, "index.html"), {throwIfNoEntry: false})?.isFile()
          : file?.isFile();
      if (!exists) throw new Error(`${entry} references a missing target: ${target}`);
      if (relative.startsWith("_next/") && relative.endsWith(".js")) hasNextScript = true;
    }
  }
  if (appRoutes.includes(route) && !hasNextScript) {
    throw new Error(`${entry} has no Next.js JavaScript asset under ${basePath}`);
  }
}

try {
  requireFile(join(artifact, ".nojekyll"));
  for (const route of [...appRoutes, "reference", "coverage"]) checkEntry(route);
  const summary = requireFile(join(artifact, "coverage", "coverage-summary.json"));
  const lines = JSON.parse(summary.toString("utf8")).total?.lines?.pct;
  if (!Number.isFinite(lines) || lines < 0 || lines > 100) {
    throw new Error("Coverage summary must contain a numeric total.lines.pct between 0 and 100.");
  }
  if (!summary.equals(requireFile(join("coverage", "coverage-summary.json")))) {
    throw new Error("Exported coverage summary differs from the current Vitest report.");
  }
  console.log(`Pages artifact verified at ${basePath} (line coverage: ${lines}%).`);
} catch (error) {
  console.error(`Pages artifact validation failed: ${error.message}`);
  process.exitCode = 1;
}
