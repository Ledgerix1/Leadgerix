import { nowStamp } from "../data/constants";

const databaseName = "ledgerix-local-v1";
const storeName = "app-state";
const localStateVersion = 2;
const demoLoginId = "admin";
const demoPassword = "Ledgerix123!";
const demoLeadgerixAdminLoginId = "leadgerix-admin";
const demoLeadgerixAdminPassword = "LeadgerixOwner123!";
const legacyPlatformAdminLoginId = "platform-admin";

function id() {
  return crypto.randomUUID();
}

function passwordDigest(password, salt) {
  const passwordBytes = new TextEncoder().encode(password);
  const saltBytes = new TextEncoder().encode(salt);
  return crypto.subtle.importKey("raw", passwordBytes, "PBKDF2", false, ["deriveBits"])
    .then((key) => crypto.subtle.deriveBits({
      name: "PBKDF2",
      salt: saltBytes,
      iterations: 120000,
      hash: "SHA-256",
    }, key, 256))
    .then((buffer) =>
    [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
  );
}

async function makeUser(name, loginId, password, role = "MANAGER", isLeadgerixAdmin = false) {
  const salt = crypto.randomUUID();
  return {
    id: id(),
    name,
    loginId,
    passwordSalt: salt,
    passwordHash: await passwordDigest(password, salt),
    role,
    isLeadgerixAdmin,
    status: "ACTIVE",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

async function initialState() {
  const users = [
    await makeUser("Local Organisation Manager", demoLoginId, demoPassword),
    await makeUser("Leadgerix Admin", demoLeadgerixAdminLoginId, demoLeadgerixAdminPassword, "ADMIN", true),
  ];
  const locations = ["STORE-A1", "STORE-B2", "WORKSHOP", "WAREHOUSE"];
  const parts = Array.from({ length: 1000 }, (_, index) => {
    const sequence = String(index + 1).padStart(5, "0");
    return {
      id: id(),
      partNumber: `SP-${sequence}`,
      description: `Spare part ${sequence}`,
      price: ((index * 17) % 9500 + 100) / 10,
    };
  });
  const records = Array.from({ length: 48 }, (_, index) => {
    const part = parts[(index * 19) % parts.length];
    const qty = (index % 12) + 1;
    const price = Number(part.price);
    const location = locations[index % locations.length];
    const date = new Date(Date.now() - index * 45 * 60 * 1000);
    return {
      id: id(),
      part: part.partNumber,
      description: part.description,
      location,
      qty,
      price,
      value: qty * price,
      remarks: index % 11 === 0 ? "Check packaging" : "",
      user: users[0].name,
      time: `${String(date.getDate()).padStart(2, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${date.getFullYear()} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`,
    };
  });
  return { users, parts, records, sessionUserId: null, localStateVersion };
}

let databasePromise;
let seedPromise;
function openDatabase() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open the local Leadgerix database."));
    });
  }
  return databasePromise;
}

async function accessState(update) {
  if (!seedPromise) seedPromise = initialState();
  const seed = await seedPromise;
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    const request = store.get("state");
    let result;
    request.onsuccess = () => {
      try {
        const state = request.result || structuredClone(seed);
        state.users ||= [];
        const refreshOwnerCredentials = Number(state.localStateVersion || 0) < localStateVersion;
        const seededLeadgerixAdmin = seed.users.find((user) => user.isLeadgerixAdmin);
        state.users = state.users.map((user) => {
          if (user.isLeadgerixAdmin || user.role === "PLATFORM_ADMIN" ||
            user.loginId?.toLowerCase() === legacyPlatformAdminLoginId ||
            user.loginId?.toLowerCase() === demoLeadgerixAdminLoginId) {
            return {
              ...user,
              loginId: demoLeadgerixAdminLoginId,
              role: "ADMIN",
              isLeadgerixAdmin: true,
              ...(refreshOwnerCredentials && seededLeadgerixAdmin ? {
                passwordSalt: seededLeadgerixAdmin.passwordSalt,
                passwordHash: seededLeadgerixAdmin.passwordHash,
              } : {}),
            };
          }
          if (user.role === "ADMIN") return { ...user, role: "MANAGER", isLeadgerixAdmin: false };
          return user;
        });
        if (!state.users.some((user) => user.isLeadgerixAdmin)) {
          const localLeadgerixAdmin = seed.users.find((user) => user.isLeadgerixAdmin);
          if (localLeadgerixAdmin) state.users.push(structuredClone(localLeadgerixAdmin));
        }
        state.localStateVersion = localStateVersion;
        result = update(state);
        store.put(state, "state");
      } catch (error) {
        transaction.abort();
        reject(error);
      }
    };
    request.onerror = () => reject(request.error || new Error("Could not read local Leadgerix data."));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error("Could not update local Leadgerix data."));
    transaction.onabort = () => reject(transaction.error || new Error("Local Leadgerix data update was cancelled."));
  });
}

export const localDatabaseEnabled = import.meta.env.VITE_LOCAL_DB === "true";
export const localDemoCredentials = Object.freeze([
  Object.freeze({ label: "Organisation manager", loginId: demoLoginId, password: demoPassword }),
  Object.freeze({ label: "Leadgerix Admin", loginId: demoLeadgerixAdminLoginId, password: demoLeadgerixAdminPassword }),
]);

export async function getLocalSession() {
  return accessState((state) => {
    const user = state.users.find((item) => item.id === state.sessionUserId && item.status === "ACTIVE");
    return user ? { access_token: "local-development-session", user: { id: user.id, email: `${user.loginId}@ledgerix.local` } } : null;
  });
}

export async function loginLocal(loginId, password) {
  const candidate = await accessState((state) => {
    const user = state.users.find((item) => item.loginId.toLowerCase() === loginId.trim().toLowerCase() && item.status === "ACTIVE");
    return user ? { id: user.id, salt: user.passwordSalt, hash: user.passwordHash } : null;
  });
  if (!candidate || await passwordDigest(password, candidate.salt) !== candidate.hash) {
    throw new Error("Invalid login ID or password.");
  }
  return accessState((state) => {
    const user = state.users.find((item) => item.id === candidate.id && item.status === "ACTIVE");
    if (!user) throw new Error("Invalid login ID or password.");
    state.sessionUserId = user.id;
    return publicUser(user);
  });
}

export function logoutLocal() {
  return accessState((state) => { state.sessionUserId = null; });
}

function requireUser(state) {
  const user = state.users.find((item) => item.id === state.sessionUserId && item.status === "ACTIVE");
  if (!user) throw new Error("Your session has expired. Please sign in again.");
  return user;
}

function publicUser(user) {
  const { passwordHash: _hash, passwordSalt: _salt, ...safeUser } = user;
  return safeUser;
}

function notFound() {
  throw new Error("Local development API endpoint not found.");
}

export async function requestLocalApi(path, { method = "GET", body } = {}) {
  const userCreate = path === "/users" && method === "POST";
  const userUpdate = path.match(/^\/users\/([^/?]+)$/) && method === "PATCH" && body?.password;
  const generatedSalt = userCreate || userUpdate ? crypto.randomUUID() : null;
  const generatedHash = generatedSalt
    ? await passwordDigest(body.password, generatedSalt)
    : null;
  return accessState((state) => {
    const user = requireUser(state);
    const requestPath = path.split("?")[0];
    if (path === "/me" && method === "GET") return { user: {
      ...publicUser(user),
      phoneNumber: user.phoneNumber || null,
      address: user.address || null,
      designation: user.designation || null,
      profilePictureUrl: user.profilePictureUrl || null,
      email: null,
      emailNote: "A personal email address is not stored for this account. Your username is used to sign in.",
      isLeadgerixAdmin: Boolean(user.isLeadgerixAdmin),
      canChangeLoginId: !user.isLeadgerixAdmin && !user.isPrimaryManager,
      organisation: user.isLeadgerixAdmin ? null : { id: "local-organisation", name: "Local demo organisation", slug: "ledgerix" },
    } };
    if (path === "/me" && method === "PATCH") {
      const allowed = new Set(["name", "loginId", "phoneNumber", "address", "designation"]);
      if (!body || Object.keys(body).length === 0 || Object.keys(body).some((key) => !allowed.has(key))) throw new Error("Only permitted personal profile fields can be changed here.");
      if (body.name !== undefined && (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120)) throw new Error("Enter a name between 1 and 120 characters.");
      if (body.loginId !== undefined) {
        const loginId = typeof body.loginId === "string" ? body.loginId.trim().toLowerCase() : "";
        if (user.isLeadgerixAdmin || user.isPrimaryManager) throw new Error("This username must be changed through its account administration workflow.");
        if (!/^[a-z0-9._-]{3,60}$/.test(loginId)) throw new Error("Use 3–60 lowercase letters, numbers, dots, underscores, or dashes.");
        if (state.users.some((item) => item.id !== user.id && item.loginId.toLowerCase() === loginId)) throw new Error("That username is already used in this organisation.");
        user.loginId = loginId;
      }
      for (const [field, max] of [["phoneNumber", 40], ["address", 1000], ["designation", 120]]) {
        if (body[field] !== undefined && body[field] !== null && (typeof body[field] !== "string" || body[field].trim().length > max)) throw new Error(`Check the ${field} field and try again.`);
      }
      for (const [field, value] of Object.entries(body)) user[field] = field === "name" ? value.trim() : typeof value === "string" ? value.trim() || null : null;
      user.updatedAt = new Date().toISOString();
      return { user: {
        ...publicUser(user), phoneNumber: user.phoneNumber || null, address: user.address || null,
        designation: user.designation || null, profilePictureUrl: user.profilePictureUrl || null,
        email: null, emailNote: "A personal email address is not stored for this account. Your username is used to sign in.",
        isLeadgerixAdmin: Boolean(user.isLeadgerixAdmin),
        canChangeLoginId: !user.isLeadgerixAdmin && !user.isPrimaryManager,
        organisation: user.isLeadgerixAdmin ? null : { id: "local-organisation", name: "Local demo organisation", slug: "ledgerix" },
      } };
    }
    if (path === "/me/profile-picture" && method === "POST") {
      if (!new Set(["image/png", "image/jpeg", "image/webp"]).has(body?.contentType) ||
        typeof body?.dataUrl !== "string" || body.dataUrl.length > 3_000_000 || !body.dataUrl.startsWith(`data:${body.contentType};base64,`)) {
        throw new Error("Choose a PNG, JPEG, or WebP image no larger than 2 MiB.");
      }
      user.profilePictureUrl = body.dataUrl;
      user.updatedAt = new Date().toISOString();
      return { profilePictureUrl: user.profilePictureUrl };
    }
    if (path === "/me/profile-picture" && method === "DELETE") {
      user.profilePictureUrl = null;
      user.updatedAt = new Date().toISOString();
      return { profilePictureUrl: null };
    }
    if (path === "/inventory" && method === "GET") return { parts: state.parts, records: state.records };
    if (requestPath === "/public-requests") {
      if (!user.isLeadgerixAdmin) throw new Error("Leadgerix Admin access is required.");
      if (method === "GET") return { requests: [] };
    }
    if (/^\/public-requests\//.test(requestPath)) {
      if (!user.isLeadgerixAdmin) throw new Error("Leadgerix Admin access is required.");
      throw new Error("No public request is stored in this local demo.");
    }
    if (path === "/parts" && method === "POST") {
      const partNumber = body.partNumber.trim().toUpperCase();
      if (state.parts.some((part) => part.partNumber === partNumber)) throw new Error("Part number already exists.");
      state.parts.push({ id: id(), ...body, partNumber, price: Number(body.price) });
      return { part: state.parts.at(-1) };
    }
    if (path === "/parts/import" && method === "POST") {
      const known = new Set(state.parts.map((part) => part.partNumber.toUpperCase()));
      for (const item of body.parts) {
        const partNumber = item.partNumber.trim().toUpperCase();
        if (!known.has(partNumber)) {
          state.parts.push({ id: id(), ...item, partNumber, price: Number(item.price || 0) });
          known.add(partNumber);
        }
      }
      return { imported: true };
    }
    const partMatch = path.match(/^\/parts\/([^/]+)$/);
    if (partMatch) {
      const index = state.parts.findIndex((part) => part.id === decodeURIComponent(partMatch[1]));
      if (index < 0) throw new Error("Part not found.");
      if (method === "PATCH") {
        state.parts[index] = { ...state.parts[index], ...body, ...(body.price === undefined ? {} : { price: Number(body.price) }) };
        return { part: state.parts[index] };
      }
      if (method === "DELETE") {
        const [part] = state.parts.splice(index, 1);
        return { part };
      }
    }
    if (path === "/records" && method === "POST") {
      const part = state.parts.find((item) => item.partNumber.toUpperCase() === body.part.toUpperCase());
      const price = Number(part?.price || 0);
      const record = {
        id: id(), ...body, part: body.part.toUpperCase(), location: body.location.toUpperCase(),
        description: part?.description || "PART NOT IN MASTER", price, qty: Number(body.qty),
        value: price * Number(body.qty), user: user.name, time: nowStamp(),
      };
      state.records.unshift(record);
      return { record };
    }
    const recordMatch = path.match(/^\/records\/([^/]+)$/);
    if (recordMatch) {
      const index = state.records.findIndex((record) => record.id === decodeURIComponent(recordMatch[1]));
      if (index < 0) throw new Error("Counting entry not found.");
      if (method === "PATCH") {
        const current = state.records[index];
        const next = { ...current, ...body };
        if (body.qty !== undefined) {
          next.qty = Number(body.qty);
          next.value = next.qty * Number(next.price || 0);
        }
        if (body.location !== undefined) next.location = body.location.toUpperCase();
        state.records[index] = next;
        return { record: next };
      }
      if (method === "DELETE") {
        const [record] = state.records.splice(index, 1);
        return { record };
      }
    }
    if (path === "/backup/restore" && method === "POST") {
      if (user.role !== "MANAGER") throw new Error("Only an organisation manager can restore a backup.");
      state.parts = body.parts.map((part) => ({ ...part, id: part.id || id(), price: Number(part.price || 0) }));
      state.records = body.records.map((record) => ({ ...record, id: record.id || id(), qty: Number(record.qty || 0), price: Number(record.price || 0), value: Number(record.value ?? Number(record.qty || 0) * Number(record.price || 0)) }));
      return { restored: true };
    }
    if (path.startsWith("/users") && user.role !== "MANAGER") throw new Error("You are not authorized to manage users.");
    if ((path === "/users" || path.startsWith("/users?")) && method === "GET") {
      const filters = new URLSearchParams(path.split("?")[1] || "");
      const search = (filters.get("search") || "").toLowerCase();
      const users = state.users.filter((item) =>
        (!search || `${item.name} ${item.loginId}`.toLowerCase().includes(search)) &&
        (!filters.get("role") || item.role === filters.get("role")) &&
        (!filters.get("status") || item.status === filters.get("status")),
      );
      return { users: users.map(publicUser) };
    }
    if (path === "/users" && method === "POST") {
      if (state.users.some((item) => item.loginId.toLowerCase() === body.loginId.toLowerCase())) throw new Error("Login ID already exists.");
      const newUser = {
        id: id(), name: body.name.trim(), loginId: body.loginId.trim(), role: body.role,
        status: body.status || "ACTIVE", passwordSalt: generatedSalt, passwordHash: generatedHash,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      state.users.push(newUser);
      return { user: publicUser(newUser) };
    }
    const userMatch = path.match(/^\/users\/([^/?]+)$/);
    if (userMatch) {
      const target = state.users.find((item) => item.id === decodeURIComponent(userMatch[1]));
      if (!target) throw new Error("User not found.");
      if (method === "PATCH") {
        Object.assign(target, Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined)));
        if (body.password) {
          target.passwordSalt = generatedSalt;
          target.passwordHash = generatedHash;
        }
        target.updatedAt = new Date().toISOString();
        return { user: publicUser(target) };
      }
      if (method === "DELETE") {
        if (target.id === user.id) throw new Error("You cannot deactivate your own account.");
        target.status = "INACTIVE";
        target.updatedAt = new Date().toISOString();
        return { user: publicUser(target) };
      }
    }
    return notFound();
  });
}
