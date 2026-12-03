const LOCAL_USERS_STORAGE_KEY = "store_ledger_local_users_v1";
const LOCAL_SESSION_STORAGE_KEY = "store_ledger_local_session_v1";

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function generateSalt() {
  if (globalThis.crypto?.getRandomValues) {
    const buf = new Uint8Array(16);
    globalThis.crypto.getRandomValues(buf);
    return bytesToHex(buf);
  }
  let fallback = "";
  for (let i = 0; i < 32; i += 1) {
    fallback += Math.floor(Math.random() * 16).toString(16);
  }
  return fallback;
}

// Pure-JS SHA-256 fallback when crypto.subtle is unavailable (e.g. non-HTTPS LAN preview)
function sha256FallbackHex(input) {
  const utf8 = unescape(encodeURIComponent(input));
  const msgLen = utf8.length;
  const words = [];
  for (let i = 0; i < msgLen; i += 1) {
    words[i >> 2] = (words[i >> 2] || 0) | ((utf8.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8));
  }
  words[msgLen >> 2] = (words[msgLen >> 2] || 0) | (0x80 << (24 - (msgLen % 4) * 8));
  const bitLen = msgLen * 8;
  const paddedLen = (((msgLen + 8) >> 6) + 1) * 16;
  words[paddedLen - 2] = Math.floor(bitLen / 0x100000000);
  words[paddedLen - 1] = bitLen >>> 0;

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  const w = new Array(64);

  for (let i = 0; i < paddedLen; i += 16) {
    for (let t = 0; t < 16; t += 1) {
      w[t] = words[i + t] || 0;
    }
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
      const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) | 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }

    H[0] = (H[0] + a) | 0;
    H[1] = (H[1] + b) | 0;
    H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0;
    H[5] = (H[5] + f) | 0;
    H[6] = (H[6] + g) | 0;
    H[7] = (H[7] + h) | 0;
  }

  return H.map((val) => (val >>> 0).toString(16).padStart(8, "0")).join("");
}

async function hashPasswordWithSalt(password, salt) {
  const payload = `${salt}:${password}`;
  if (globalThis.crypto?.subtle?.digest) {
    const encoded = new TextEncoder().encode(payload);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256FallbackHex(payload);
}

function constantTimeEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function readLocalUsers() {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalUsers(users) {
  localStorage.setItem(LOCAL_USERS_STORAGE_KEY, JSON.stringify(users));
}

export function normalizeAccountKey(rawAccount) {
  return String(rawAccount || "").trim().toLowerCase();
}

export function getRegisteredAccountCount() {
  return readLocalUsers().length;
}

export function getStoredSession() {
  try {
    const raw = localStorage.getItem(LOCAL_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session || typeof session.accountKey !== "string" || typeof session.accountName !== "string") {
      localStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
      return null;
    }
    const users = readLocalUsers();
    const matched = users.find((u) => u.accountKey === session.accountKey);
    if (!matched) {
      localStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
      return null;
    }
    return {
      accountKey: matched.accountKey,
      accountName: matched.displayAccount,
      loginAt: session.loginAt || "",
    };
  } catch {
    return null;
  }
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
  } catch {
    /* ignore storage errors */
  }
}

export async function registerLocalAccount({ account, password, confirmPassword }) {
  const displayAccount = String(account || "").trim();
  const accountKey = normalizeAccountKey(displayAccount);

  if (!displayAccount) {
    return { ok: false, error: "Please enter an account name or email" };
  }
  if (/\s/.test(displayAccount)) {
    return { ok: false, error: "Account name or email cannot contain spaces" };
  }
  if (displayAccount.length < 2 || displayAccount.length > 64) {
    return { ok: false, error: "Account must be between 2 and 64 characters" };
  }
  if (displayAccount.includes("@") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(displayAccount)) {
    return { ok: false, error: "Invalid email format — please check and try again" };
  }

  if (!password) {
    return { ok: false, error: "Please enter a password" };
  }
  if (/\s/.test(password)) {
    return { ok: false, error: "Password cannot contain spaces" };
  }
  if (password.length < 6 || password.length > 64) {
    return { ok: false, error: "Password must be between 6 and 64 characters" };
  }
  if (password !== confirmPassword) {
    return { ok: false, error: "Passwords do not match — please confirm again" };
  }

  const users = readLocalUsers();
  if (users.some((u) => u.accountKey === accountKey)) {
    return { ok: false, error: "This account/email is already registered — log in or use a different one" };
  }

  const salt = generateSalt();
  const passwordHash = await hashPasswordWithSalt(password, salt);

  const newUser = {
    id: `local_${Date.now()}_${salt.slice(0, 8)}`,
    accountKey,
    displayAccount,
    salt,
    passwordHash,
    createdAt: new Date().toISOString(),
  };

  writeLocalUsers([...users, newUser]);

  return {
    ok: true,
    accountName: displayAccount,
  };
}

export async function loginLocalAccount({ account, password }) {
  const displayAccount = String(account || "").trim();
  const accountKey = normalizeAccountKey(displayAccount);

  if (!displayAccount) {
    return { ok: false, error: "Please enter a registered account name or email" };
  }
  if (!password) {
    return { ok: false, error: "Please enter your password" };
  }

  const users = readLocalUsers();
  const matched = users.find((u) => u.accountKey === accountKey);
  if (!matched) {
    return { ok: false, error: "This account is not registered — switch to \"Register account\" to create one first" };
  }

  const candidateHash = await hashPasswordWithSalt(password, matched.salt);
  if (!constantTimeEquals(candidateHash, matched.passwordHash)) {
    return { ok: false, error: "Incorrect password — use the password set at registration" };
  }

  const session = {
    accountKey: matched.accountKey,
    accountName: matched.displayAccount,
    loginAt: new Date().toISOString(),
  };

  localStorage.setItem(LOCAL_SESSION_STORAGE_KEY, JSON.stringify(session));

  return {
    ok: true,
    session,
  };
}
