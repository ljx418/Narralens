import {readFileSync,writeFileSync} from 'node:fs';
// Diagnostic-only patch of a scratch copy under /tmp. The product tree, the original
// root and the shared roots are not touched.
//
// Why: src/host/materialize/materialize-service.ts hashes the comparison with
// canonicalJson(), which refuses a non-integer number, and the recorded comparison's
// generation_audit.total_cost_usd is 0.0123 (a number the frozen comparison contract
// allows). Both call sites are replaced with one local helper that sorts keys and
// serialises numbers through JSON.stringify, so the pair stays consistent.
const path='/tmp/nl011-roundd-diag/repo/src/host/materialize/materialize-service.ts';
let source=readFileSync(path,'utf8');
const helper=`
/** DIAGNOSTIC COPY ONLY: canonical form that tolerates fractional numbers. */
function canonicalComparison(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return \`[\${value.map(canonicalComparison).join(",")}]\`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a],[b]) => (a < b ? -1 : a > b ? 1 : 0));
    return \`{\${entries.map(([key,item]) => \`\${JSON.stringify(key)}:\${canonicalComparison(item)}\`).join(",")}}\`;
  }
  if (typeof value === "number") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return JSON.stringify(value);
  throw new Error(\`CANONICAL_UNSUPPORTED_TYPE:\${typeof value}\`);
}
`;
const before=`        comparisonSha256: canonicalJson(input.comparison),`;
const after=`        comparisonSha256: canonicalComparison(input.comparison),`;
const before2=`    if (pinned !== "" && canonicalJson(current) !== pinned) {`;
const after2=`    if (pinned !== "" && canonicalComparison(current) !== pinned) {`;
if(!source.includes(before)||!source.includes(before2))throw new Error('call sites not found');
source=source.replace(before,after).replace(before2,after2);
source=source.replace('export class MaterializeService {',helper+'\nexport class MaterializeService {');
writeFileSync(path,source);
console.log('patched',path);
