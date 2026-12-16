// Sync domains/*.json to Cloudflare DNS for mh-apo.com
// Needs GitHub secrets: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID
const fs = require('fs');
const path = require('path');
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const ZONE = process.env.CLOUDFLARE_ZONE_ID;
const ROOT = 'mh-apo.com';
const ALLOWED = ['CNAME', 'A', 'AAAA', 'TXT', 'MX'];
const RESERVED = ['www', 'mail', 'ftp', 'admin', 'api', 'dns', 'ns1', 'ns2', 'mx', 'smtp', 'pop', 'imap', 'cpanel', 'webmail', 'blog', 'shop', 'support', 'help', 'login', 'account', 'billing', 'dev', 'test', 'staging'];
async function cf(method, url, body) {
  const r = await fetch('https://api.cloudflare.com/client/v4' + url, {
    method,
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json();
  if (!j.success) throw new Error(method + ' ' + url + ' ' + JSON.stringify(j.errors));
  return j.result;
}
function validate(name, data) {
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name)) throw new Error(name + ': bad name');
  if (RESERVED.includes(name)) throw new Error(name + ': reserved name');
  if (!data.owner || !data.owner.username) throw new Error(name + ': owner.username missing');
  const types = Object.keys(data.records || {});
  if (!types.length) throw new Error(name + ': no records');
  for (const t of types) if (!ALLOWED.includes(t)) throw new Error(name + ': record type not allowed ' + t);
}
async function main() {
  if (!TOKEN || !ZONE) { console.log('Secrets missing, skipping DNS sync.'); return; }
  const dir = path.join(__dirname, '..', 'domains');
  const wanted = [];
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.json'))) {
    const name = f.replace(/\.json$/, '').toLowerCase();
    const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    validate(name, data);
    for (const [type, value] of Object.entries(data.records)) {
      const values = Array.isArray(value) ? value : [value];
      for (const v of values) wanted.push({ type, name: name + '.' + ROOT, content: String(v), ttl: 1, proxied: type === 'CNAME' || type === 'A' || type === 'AAAA', priority: type === 'MX' ? 10 : undefined });
    }
  }
  const existing = await cf('GET', '/zones/' + ZONE + '/dns_records?per_page=500');
  const managed = existing.filter(r => r.comment === 'mh-apo-domains');
  const key = r => [r.type, r.name, r.content].join('|');
  const wantedKeys = new Set(wanted.map(key));
  for (const r of managed) if (!wantedKeys.has(key(r))) { await cf('DELETE', '/zones/' + ZONE + '/dns_records/' + r.id); console.log('deleted', key(r)); }
  const existingKeys = new Set(existing.map(key));
  for (const w of wanted) {
    if (existingKeys.has(key(w))) { console.log('exists', key(w)); continue; }
    await cf('POST', '/zones/' + ZONE + '/dns_records', { ...w, comment: 'mh-apo-domains' });
    console.log('created', key(w));
  }
  console.log('Done. Total wanted records:', wanted.length);
}
main().catch(e => { console.error(e.message); process.exit(1); });
