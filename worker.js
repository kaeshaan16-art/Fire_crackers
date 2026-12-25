const json = (data, status = 200) => Response.json(data, { status });
const clean = (s, n) => String(s || '').trim().slice(0, n);
const hex = bytes => [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, '0')).join('');
const random = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const hash = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

async function handle(b, db) {
  if (b.action === 'create') {
    const name = clean(b.name, 40);
    const unlockAt = Number(b.unlockAt);
    if (!name || !(unlockAt >= Date.UTC(2026,11,31,10) && unlockAt <= Date.UTC(2027,0,1,12)))
      return json({ error: 'Enter your name.' }, 400);
    await db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS boards (id TEXT PRIMARY KEY, name TEXT, unlockAt INTEGER, code TEXT)'),
      db.prepare('CREATE TABLE IF NOT EXISTS wishes (board TEXT, text TEXT)'),
      db.prepare('CREATE INDEX IF NOT EXISTS by_board ON wishes (board)')
    ]);
    const id = random(6), code = random(5).toUpperCase();
    await db.prepare('INSERT INTO boards VALUES (?,?,?,?)').bind(id, name, unlockAt, await hash(code)).run();
    return json({ id, code });
  }

  const id = clean(b.id, 20);
  const board = await db.prepare('SELECT * FROM boards WHERE id = ?').bind(id).first();
  if (!board) return json({ error: 'This sky does not exist. Check the link.' }, 404);
  const count = async () => (await db.prepare('SELECT COUNT(*) AS n FROM wishes WHERE board = ?').bind(id).first()).n;

  if (b.action === 'send') {
    const text = clean(b.text, 240);
    if (!text) return json({ error: 'Write a wish first.' }, 400);
    if (await count() >= 200) return json({ error: 'This sky is full.' }, 400);
    await db.prepare('INSERT INTO wishes VALUES (?,?)').bind(id, text).run();
  }

  if (b.action === 'open') {
    if (await hash(clean(b.code, 20).toUpperCase()) !== board.code) return json({ error: 'That code is not right.' }, 403);
    if (Date.now() < board.unlockAt) return json({ error: 'Your code is correct. Come back on New Year’s Day.' }, 403);
    const { results } = await db.prepare('SELECT text FROM wishes WHERE board = ? ORDER BY rowid').bind(id).all();
    return json({ wishes: results.map(r => r.text) });
  }

  return json({ name: board.name, unlockAt: board.unlockAt, count: await count() });
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/api/wishes' || request.method !== 'POST')
      return json({ error: 'Not found.' }, 404);
    try {
      return await handle(await request.json(), env.DB);
    } catch (e) {
      console.error(e);
      return json({ error: 'The server could not reach the database.' }, 500);
    }
  }
};
