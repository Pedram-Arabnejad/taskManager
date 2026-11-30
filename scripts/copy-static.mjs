import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';

// `tsc` only emits JavaScript, so documents the server reads at runtime are
// copied into the build output here.
const copies = [
  ['src/presentation/http/openapi/openapi.yaml', 'dist/presentation/http/openapi/openapi.yaml'],
];

for (const [from, to] of copies) {
  mkdirSync(path.dirname(to), { recursive: true });
  cpSync(from, to);
}
