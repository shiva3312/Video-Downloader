import fs from 'node:fs';
import path from 'node:path';

function findFiles(dir, matchName, results = []) {
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findFiles(fullPath, matchName, results);
    } else if (entry.name.startsWith('normalize-string-or-regex') && entry.name.endsWith('.mjs')) {
      results.push(fullPath);
    }
  }
  return results;
}

const nodeModulesDir = path.resolve(process.cwd(), 'node_modules');
const targetFiles = findFiles(nodeModulesDir, 'normalize-string-or-regex');

for (const file of targetFiles) {
  try {
    let content = fs.readFileSync(file, 'utf8');
    if (content.includes('args[2].moduleType')) {
      continue; // already patched
    }

    const needle = 'async function invokeBuiltinHook(key, ...args) {\n\ttry {\n\t\treturn await this.native[key](...args);';
    const replacement = `async function invokeBuiltinHook(key, ...args) {
\tif (key === "transform") {
\t\tconst id = typeof args[1] === "string" ? args[1] : typeof args[0] === "string" ? args[0] : "";
\t\tconst modType = id.endsWith(".tsx") ? "tsx" : id.endsWith(".ts") ? "ts" : id.endsWith(".jsx") ? "jsx" : "js";
\t\tif (!args[2] || typeof args[2] !== "object") {
\t\t\targs[2] = { moduleType: modType };
\t\t} else if (!args[2].moduleType) {
\t\t\targs[2] = { ...args[2], moduleType: modType };
\t\t}
\t}
\ttry {
\t\treturn await this.native[key](...args);`;

    if (content.includes(needle)) {
      content = content.replace(needle, replacement);
      fs.writeFileSync(file, content, 'utf8');
      console.log(`[PatchRolldown] Successfully patched: ${file}`);
    }
  } catch (err) {
    console.warn(`[PatchRolldown] Error patching ${file}:`, err);
  }
}
