// Read-only: lists members of the refunds-* Okta groups so seed emails can be set in .env.
const issuer = process.env.OKTA_ISSUER?.replace(/\/+$/, '');
const token = process.env.OKTA_API_TOKEN;
if (!issuer || !token) {
  console.error('Set OKTA_ISSUER and OKTA_API_TOKEN to look up refunds- group members.');
  process.exit(1);
}

async function okta<T>(path: string): Promise<T> {
  const res = await fetch(`${issuer}${path}`, { headers: { Authorization: `SSWS ${token}`, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Okta API ${path} -> ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

const groups = await okta<{ id: string; profile: { name: string } }[]>(`/api/v1/groups?q=refunds-&limit=50`);
const wanted = ['refunds-agent', 'refunds-manager', 'refunds-compliance'];
for (const name of wanted) {
  const g = groups.find((x) => x.profile.name === name);
  if (!g) {
    console.log(`${name}: MISSING (create this group in Okta)`);
    continue;
  }
  const users = await okta<{ status: string; profile: { login: string; email: string } }[]>(`/api/v1/groups/${g.id}/users?limit=200`);
  const list = users.map((u) => `${u.profile.email.toLowerCase()} (${u.status})`);
  console.log(`${name}: ${list.length ? list.join(', ') : 'no members'}`);
}
const others = groups.filter((g) => !wanted.includes(g.profile.name)).map((g) => g.profile.name);
if (others.length) console.log(`other refunds- groups: ${others.join(', ')}`);
