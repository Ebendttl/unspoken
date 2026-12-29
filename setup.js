// What a person has agreed to, and their own Presage key. Stored in the app's data folder.
const fs = require('node:fs');
const path = require('node:path');

// Raise this when what they agree to changes, and everyone is asked again.
const CONSENT = 2;

class Setup {
  /** `vault` is Electron's safeStorage, which locks the key to this person's account on this computer. */
  constructor(dir, vault, env = process.env) {
    this.consentFile = path.join(dir, `consent-${CONSENT}`);
    this.keyFile = path.join(dir, 'presage-key');
    this.vault = vault;
    this.env = env;
  }

  get consented() {
    return fs.existsSync(this.consentFile);
  }

  consent() {
    this.write(this.consentFile, new Date().toISOString());
  }

  /** The saved key, or the one in .env when running from source. '' if there is none, or it can't be unlocked. */
  get key() {
    try {
      return this.vault.decryptString(fs.readFileSync(this.keyFile));
    } catch {
      return this.env.PRESAGE_API_KEY || '';
    }
  }

  saveKey(text) {
    const key = String(text ?? '').trim();
    if (!key) throw new Error('Paste your Presage key first.');
    if (/\s/.test(key) || key.length > 500) throw new Error('That doesn\'t look like a key. Copy it again from Presage, with nothing before or after it.');
    if (!this.vault.isEncryptionAvailable()) throw new Error('This computer can\'t lock the key away safely, so it wasn\'t saved. Put it in .env as PRESAGE_API_KEY instead.');
    this.write(this.keyFile, this.vault.encryptString(key));
  }

  write(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data, { mode: 0o600 });
  }
}

module.exports = { Setup };
