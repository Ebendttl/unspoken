// The assistants allowed to read the user's state, each with its own token so
// any one can be revoked without touching the others. Stored in the app's data folder.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

class Assistants {
  constructor(dir) {
    this.file = path.join(dir, 'assistants.json');
    this.list = [];
    if (fs.existsSync(this.file)) {
      this.list = this.load();
    } else {
      // Earlier versions kept a single token; keep it working as "Claude Code".
      const legacy = path.join(dir, 'token');
      if (fs.existsSync(legacy)) this.list.push(this.make('Claude Code', fs.readFileSync(legacy, 'utf8').trim()));
      this.save();
    }
  }

  /** The saved list. A damaged file is set aside, so the app still starts and nothing is lost. */
  load() {
    try {
      const list = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(list)) return list;
    } catch {
      // Fall through.
    }
    fs.renameSync(this.file, `${this.file}.damaged-${Date.now()}`);
    return [];
  }

  make(name, token = crypto.randomBytes(24).toString('base64url')) {
    return { id: crypto.randomUUID(), name, token, createdAt: new Date().toISOString(), lastReadAt: null };
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    // Written beside the real file and swapped in, so a crash can't leave it half written.
    const next = `${this.file}.next`;
    fs.writeFileSync(next, JSON.stringify(this.list, null, 2), { mode: 0o600 });
    fs.renameSync(next, this.file);
  }

  /** Name of the assistant that owns this token, or null. Also records when it last read. */
  authorize(token) {
    const found = this.list.find((a) => a.token === token);
    if (!found) return null;
    const previous = found.lastReadAt;
    found.lastReadAt = new Date().toISOString();
    // Assistants can ask every few seconds; saving once a minute is enough for "last asked".
    if (!previous || Date.now() - (this.savedReadAt || 0) > 60_000) {
      this.savedReadAt = Date.now();
      this.save();
    }
    return found.name;
  }

  /** The existing entry with this name, or a new one. */
  ensure(name) {
    let found = this.list.find((a) => a.name === name);
    if (!found) {
      found = this.make(name);
      this.list.push(found);
      this.save();
    }
    return found;
  }

  add(name) {
    const entry = this.make(name);
    this.list.push(entry);
    this.save();
    return entry;
  }

  revoke(id) {
    this.list = this.list.filter((a) => a.id !== id);
    this.save();
  }

  /** For the window: names and dates, never the tokens themselves. */
  summary() {
    return this.list.map(({ id, name, createdAt, lastReadAt }) => ({ id, name, createdAt, lastReadAt }));
  }
}

module.exports = { Assistants };
