// Fails when src/api/schema.d.ts is not what openapi-typescript generates
// from src/api/openapi.json — i.e. someone regenerated the schema snapshot
// (backend/tests/test_openapi_snapshot.py) but not the types, or edited the
// generated file by hand. Fix with `npm run api:types`.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "api-types-"));
const fresh = join(dir, "schema.d.ts");
try {
  execFileSync(join(root, "node_modules", ".bin", "openapi-typescript"), ["src/api/openapi.json", "-o", fresh], {
    cwd: root,
    stdio: "ignore",
  });
  const committed = readFileSync(join(root, "src/api/schema.d.ts"), "utf8");
  if (readFileSync(fresh, "utf8") !== committed) {
    console.error("✗ src/api/schema.d.ts is out of date with src/api/openapi.json — run `npm run api:types`.");
    process.exit(1);
  }
  console.log("✓ API types match the committed OpenAPI schema");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
