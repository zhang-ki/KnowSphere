import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EXPECTED_OPENAPI_LF_SHA256 =
  '040464b1c0b8ba635db667993354e528052c389047559e61fc89ea720d95f1d3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '..');
const openapiPath = path.resolve(frontendDir, '..', 'contracts', 'platform', 'openapi-v1.yaml');
const targetPath = path.resolve(frontendDir, 'src', 'api', 'generated', 'schema.d.ts');
const cliBinPath = path.resolve(frontendDir, 'node_modules', 'openapi-typescript', 'bin', 'cli.js');

function normalizeLf(content) {
  return content.replace(/\r\n/g, '\n');
}

function sha256Hex(content) {
  return crypto.createHash('sha256').update(Buffer.from(content, 'utf8')).digest('hex');
}

function verifyOpenApiHash() {
  if (!fs.existsSync(openapiPath)) {
    throw new Error(`OpenAPI contract not found: ${openapiPath}`);
  }
  const rawYaml = fs.readFileSync(openapiPath, 'utf8');
  const canonicalLfYaml = normalizeLf(rawYaml);
  const actualSha256 = sha256Hex(canonicalLfYaml);
  if (actualSha256 !== EXPECTED_OPENAPI_LF_SHA256) {
    throw new Error(
      `OpenAPI SHA-256 mismatch! Expected ${EXPECTED_OPENAPI_LF_SHA256}, got ${actualSha256}. Submit a Change Request before regenerating.`
    );
  }
  return actualSha256;
}

function runGeneratorToString() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'knowsphere-openapi-'));
  const tempOutput = path.join(tempDir, 'schema.d.ts');
  try {
    execFileSync(process.execPath, [cliBinPath, openapiPath, '-o', tempOutput], {
      cwd: frontendDir,
      stdio: 'pipe',
      encoding: 'utf8',
    });
    return normalizeLf(fs.readFileSync(tempOutput, 'utf8'));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

const mode = process.argv[2] ?? 'check';
const openapiSha256 = verifyOpenApiHash();
const generated = runGeneratorToString();
const generatedSha256 = sha256Hex(generated);

if (mode === 'generate') {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, generated, 'utf8');
  console.log(`Generated ${path.relative(frontendDir, targetPath)}`);
  console.log(`OpenAPI canonical LF SHA-256: ${openapiSha256}`);
  console.log(`Generated schema.d.ts LF SHA-256: ${generatedSha256}`);
} else if (mode === 'check') {
  if (!fs.existsSync(targetPath)) {
    throw new Error(
      `Missing generated schema file at ${targetPath}. Run "pnpm run openapi:gen" first.`
    );
  }
  const committed = normalizeLf(fs.readFileSync(targetPath, 'utf8'));
  if (committed !== generated) {
    throw new Error(
      `OpenAPI type drift detected in ${path.relative(frontendDir, targetPath)}. Run "pnpm run openapi:gen" and review diff.`
    );
  }
  console.log('OpenAPI contract & generated TypeScript schema are in sync.');
  console.log(`OpenAPI canonical LF SHA-256: ${openapiSha256}`);
  console.log(`schema.d.ts canonical LF SHA-256: ${generatedSha256}`);
} else {
  throw new Error(`Unknown mode "${mode}". Use "generate" or "check".`);
}
