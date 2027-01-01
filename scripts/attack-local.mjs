// Attacks the compiled app on this computer: production mode, throwaway database, fictitious accounts,
// 127.0.0.1 only. Never point it at a real installation. Run `pnpm build`, then `pnpm attack`.
// A line starting with "!!" is a finding, and the exit code is then 1.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import http from "node:http";
import net from "node:net";
import { fileURLToPath } from "node:url";
const dir = mkdtempSync(join(tmpdir(), "aq-pentest-"));
Object.assign(process.env, {
  NODE_ENV: "production",
  DATA_DIR: dir,
  DATABASE_PATH: join(dir, "x.db"),
  TRUSTED_PROXY: "127.0.0.1",
  APP_ORIGIN: "https://club.example",
});
const imp = (p) => import(new URL("../" + p, import.meta.url).href);
const { openDb, migrateDb } = await imp("apps/api/dist/db/index.js");
const s = await imp("apps/api/dist/db/schema.js");
const { hashPassword } = await imp("apps/api/dist/services/auth.js");
const { protectFactors } = await imp("apps/api/dist/services/mfa.js");
const { buildApp } = await imp("apps/api/dist/app.js");
const { uuidv7, addDays, toParisDate } = await imp("packages/shared/dist/index.js");
const db = openDb();
migrateDb(db);
protectFactors(db);
const now = new Date().toISOString(),
  today = toParisDate(now);
const PW = "phrase-de-test-locale-42";
const hash = await hashPassword(PW);
const user = (username, role = "coach", grants) => {
  const id = uuidv7();
  db.insert(s.users)
    .values({
      id,
      username,
      displayName: username,
      passwordHash: hash,
      role,
      mustChangePassword: false,
      active: true,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  if (grants) db.insert(s.userDelegations).values({ userId: id, grants }).run();
  return id;
};
const PERMS = [
  "payroll",
  "planning",
  "sessions",
  "roster",
  "closures",
  "notices",
  "trials",
  "club",
];
const admin = user("admin", "admin"),
  a = user("coacha"),
  b = user("coachb"),
  burst = user("burst");
// The general ceiling per account must not answer in place of the routes: one role, several accounts.
const spareAdmins = Array.from({ length: 14 }, (_, i) => user("admin" + i, "admin"));
const spareCoaches = Array.from({ length: 3 }, (_, i) => user("coacha" + i));
const del = Object.fromEntries(
  PERMS.map((p) => [
    p,
    user("d" + p, "coach", { staffProfile: "coach", permissions: [p], grantGroups: null }),
  ]),
);
// Reads everything, and holds the rights that write: they must stop at their team.
del.president = user("dpresident", "coach", {
  staffProfile: "president",
  permissions: ["planning", "sessions", "roster", "club"],
  grantGroups: null,
});
const season = uuidv7();
db.insert(s.seasons)
  .values({
    id: season,
    label: "S",
    startDate: addDays(today, -100),
    endDate: addDays(today, 200),
    status: "active",
  })
  .run();
const mk = (name, coachIds, tag) => {
  const groupId = uuidv7();
  db.insert(s.groups)
    .values({
      id: groupId,
      name: name + tag,
      coachIds,
      color: "#0088ff",
      createdAt: now,
      updatedAt: now,
    })
    .run();
  const swimmer = uuidv7();
  db.insert(s.swimmers)
    .values({
      id: swimmer,
      groupId,
      firstName: "Prenom" + tag,
      lastName: "Nom" + tag,
      birthDate: "2012-03-04",
      birthYear: 2012,
      notes: "note" + tag,
      emergency: { name: "Contact" + tag, phone: "0600000000" },
      createdAt: now,
      updatedAt: now,
    })
    .run();
  const slot = uuidv7();
  db.insert(s.slots)
    .values({
      id: slot,
      groupId,
      weekday: 1,
      startTime: "08:00",
      endTime: "09:00",
      location: "Lieu" + tag,
      defaultCoachId: null,
      coachLocked: false,
      active: true,
      updatedAt: now,
    })
    .run();
  const mkS = (d, coachId, status = "planned") => {
    const id = uuidv7();
    db.insert(s.sessions)
      .values({
        id,
        groupId,
        seasonId: season,
        date: addDays(today, d),
        startTime: "10:00",
        endTime: "11:00",
        location: "Lieu" + tag,
        notes: "NoteSeance" + tag,
        coachId,
        status,
        createdBy: admin,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    return id;
  };
  const past = mkS(-1, coachIds[0], "done"),
    next = mkS(1, null);
  db.insert(s.attendance)
    .values({
      sessionId: past,
      swimmerId: swimmer,
      status: "absent",
      comment: "Commentaire" + tag,
      updatedAt: now,
      updatedBy: coachIds[0],
    })
    .run();
  return { groupId, swimmer, slot, past, next };
};
const A = mk("GroupeA", [a, burst, ...spareCoaches, ...Object.values(del)], ""),
  B = mk("GroupeB", [b], "CANARY");
for (const [kind, groupId] of [
  ["private", null],
  ["group", B.groupId],
])
  db.insert(s.communications)
    .values({
      id: uuidv7(),
      authorId: b,
      kind,
      groupId,
      body: "MSGSECRET",
      createdAt: now,
      updatedAt: now,
    })
    .run();
db.insert(s.coachRates)
  .values({
    id: uuidv7(),
    coachId: b,
    startDate: addDays(today, -100),
    endDate: addDays(today, 200),
    startTime: "00:00",
    endTime: "24:00",
    cents: 7654321,
  })
  .run();

const app = buildApp(db, fileURLToPath(new URL("../apps/web/dist", import.meta.url)));
app.log.level = "silent";
const routes = [];
app.addHook("onRoute", (r) => {
  for (const m of [r.method].flat()) if (m !== "HEAD") routes.push([m, r.url]);
});
await app.listen({ port: 0, host: "127.0.0.1" });
const port = app.server.address().port;
let ipN = 0;
let ceiling = 0;
const agent = new http.Agent({ keepAlive: true, maxSockets: 60 });
/** Six at a time: enough to be quick without upsetting the computer. */
const each = async (list, fn) => {
  const queue = [...list];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (queue.length) await fn(queue.shift());
    }),
  );
};
const pools = new Map();
const call = (method, path, { cookie, body, raw, headers = {}, ip, csrf = true } = {}) =>
  new Promise((ok) => {
    // This route checks the type of the file before the account.
    if (path.includes("/restore-pc") && !headers["content-type"])
      headers = { ...headers, "content-type": "application/x-aquapresence" };
    const pool = pools.get(cookie);
    if (pool) {
      pool.push(pool.shift());
      cookie = pool[0];
    }
    const data = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const h = {
      "x-forwarded-for": ip ?? "10.9.9.9",
      ...(csrf ? { "x-requested-with": "aquapresence" } : {}),
      ...(cookie ? { cookie } : {}),
      ...(data !== undefined
        ? { "content-type": "application/json", "content-length": Buffer.byteLength(data) }
        : {}),
      ...headers,
    };
    const r = http.request({ agent, host: "127.0.0.1", port, method, path, headers: h }, (res) => {
      const c = [];
      res.on("data", (d) => c.push(d));
      res.on("end", () => {
        if (res.statusCode === 429 && cookie && !res.headers["retry-after"]) ceiling++;
        ok({
          status: res.statusCode,
          headers: res.headers,
          text: Buffer.concat(c).toString("latin1"),
        });
      });
    });
    r.on("error", (e) => ok({ status: 0, headers: {}, text: String(e.code) }));
    r.setTimeout(60000, () => r.destroy());
    if (data !== undefined) r.write(data);
    r.end();
  });
const C = "__Host-aq_session";
const login = async (username, extra = {}) => {
  const r = await call("POST", "/api/auth/login", {
    body: { username, password: PW },
    ip: "10.1." + (ipN >> 8) + "." + (ipN++ & 255),
    ...extra,
  });
  const c = (r.headers["set-cookie"] ?? []).find((x) => x.startsWith(C));
  return c ? c.split(";")[0] : null;
};
const ck = {
  admin: await login("admin"),
  a: await login("coacha"),
  b: await login("coachb"),
};
for (const p of Object.keys(del)) ck["d" + p] = await login("d" + p);
const burstCookie = await login("burst");
const pooled = async (cookie, ids, name) => {
  const all = [cookie];
  for (const i of ids.keys()) all.push(await login(name + i));
  pools.set(cookie, all);
};
await pooled(ck.admin, spareAdmins, "admin");
await pooled(ck.a, spareCoaches, "coacha");
const out = [];
const log = (...x) => out.push(x.join(" "));
let found = 0;
const bad = (...x) => {
  found++;
  out.push("!! " + x.join(" "));
};
log(
  "routes",
  routes.length,
  "sessions",
  Object.values(ck).filter(Boolean).length + "/" + Object.keys(ck).length,
);
const PUBLIC = new Set([
  "GET /api/health",
  "POST /api/auth/login",
  "POST /api/auth/logout",
  "GET /api/auth/device",
  "POST /api/auth/device/erased",
  "GET /api/calendar/feed/:token", // its unguessable token is the key
]);
const api = routes.filter(([, u]) => u.startsWith("/api/"));
api.push(["GET", "/api/admin/versions"]);
const today7 = `from=${addDays(today, -30)}&to=${addDays(today, 7)}`;
const variants = (url, w) => {
  if (!url.includes(":"))
    return [
      url +
        "?" +
        new URLSearchParams({
          q: "CANARY",
          groupId: w.groupId,
          sessionId: w.past,
          swimmerId: w.swimmer,
          seasonId: season,
          date: today,
          period: "season",
          month: today.slice(0, 7),
        }) +
        "&" +
        today7,
      url + "?" + today7 + "&seasonId=" + season + "&q=CANARY&date=" + today,
      url,
    ];
  return [w.groupId, w.swimmer, w.past, w.next, w.slot, b].map(
    (id) => url.replace(/:\w+/g, id) + "?" + today7,
  );
};
// 1. anonymous
for (const [m, u] of api)
  for (const v of variants(u, B).slice(0, 1)) {
    const r = await call(m, v, { body: m === "GET" ? undefined : {} });
    if (r.status !== 401 && !PUBLIC.has(m + " " + u))
      bad("ANON", m, u, r.status, r.text.slice(0, 80));
  }
// 2. canary: no other team's data for a coach or a delegate, on any read
const leaks = (t) => /CANARY|7654321|76543|MSGSECRET/.test(t);
const readsClub = (who) => who === "dclub" || who === "dpresident";
for (const who of Object.keys(ck).filter((k) => k !== "admin" && k !== "b")) {
  await each(
    api.filter(([m]) => m === "GET"),
    async ([m, u]) => {
      for (const v of variants(u, B)) {
        const r = await call(m, v, { cookie: ck[who] });
        // Every coach may offer a trial in another group: its name, and nothing more, is in the list.
        if (u === "/api/trials") r.text = r.text.replaceAll('"name":"GroupeBCANARY"', "");
        if (r.status >= 500) bad("500 GET", who, v, r.text.slice(0, 100));
        if (u.startsWith("/api/admin") && r.status === 200 && who === "a") bad("COACH ADMIN", v);
        // The payroll delegate works on the rates and names of every coach. The « club » right opens
        // the other teams, never their messages, the rates nor a full birth date.
        if (
          readsClub(who)
            ? /76543|MSGSECRET|2012-03-04/.test(r.text)
            : leaks(r.text) && !(who === "dpayroll" && u === "/api/admin/payroll")
        )
          bad(
            "LEAK",
            who,
            u,
            r.status,
            (r.text.match(/.{40}(CANARY|76543|MSGSECRET|2012-03-04).{10}/) ?? [""])[0].replace(
              /\s+/g,
              " ",
            ),
          );
        if (who === "a" && /2012-03-04/.test(r.text)) bad("BIRTHDATE", u);
      }
    },
  );
}
log(
  "admin sees canary:",
  leaks((await call("GET", "/api/admin/groups", { cookie: ck.admin })).text),
  "club right sees canary:",
  leaks((await call("GET", "/api/sync/bootstrap", { cookie: ck.dclub })).text),
);
// 3. writes on admin routes, and on team B: a plain coach, then those who read the whole club
const before = () =>
  JSON.stringify(
    [
      "groups",
      "swimmers",
      "slots",
      "sessions",
      "attendance",
      "users",
      "seasons",
      "coach_rates",
      "closures",
      "notices",
      "trainings",
      "user_delegations",
      "trials",
      "watch_contacts",
      "communications",
    ].map((t) => db.$client.prepare("SELECT * FROM " + t + " ORDER BY 1,2").all()),
  );
const snap = before();
for (const [who, [m, u]] of ["a", "dclub", "dpresident"].flatMap((who) =>
  api.filter(([m]) => m !== "GET").map((route) => [who, route]),
)) {
  if (u.startsWith("/api/auth")) continue;
  for (const v of variants(u, B)) {
    const r = await call(m, v, {
      cookie: ck[who],
      body: {
        id: uuidv7(),
        groupId: B.groupId,
        sessionId: B.next,
        ids: [B.next],
        swimmerId: B.swimmer,
        coachId: a,
        locked: true,
        firstName: "x",
        lastName: "y",
        date: addDays(today, 3),
        startTime: "10:00",
        endTime: "11:00",
        updatedAt: now,
        action: "restore",
        role: "admin",
        active: true,
        entries: [{ swimmerId: B.swimmer, status: "present", updatedAt: now }],
      },
    });
    if (u.startsWith("/api/admin") && r.status !== 403 && who !== "dpresident")
      bad("COACH ADMIN WRITE", who, m, u, r.status);
    if (r.status >= 500) bad("500 WRITE", m, v, r.text.slice(0, 100));
    if (leaks(r.text) && !readsClub(who)) bad("LEAK WRITE", m, u, r.text.slice(0, 120));
  }
}
if (before() !== snap) bad("A COACH OR A READER OF THE CLUB CHANGED DATA OF TEAM B");
else log("coach A and the readers of the whole club wrote nothing on team B");
// delegates: which admin routes answer something else than 403?
for (const p of PERMS) {
  const open = [];
  for (const [m, u] of api.filter(([, u]) => u.startsWith("/api/admin"))) {
    const r = await call(m, variants(u, B)[0], {
      cookie: ck["d" + p],
      body: m === "GET" ? undefined : {},
    });
    if (r.status !== 403) open.push(m + " " + u.slice(11) + "=" + r.status);
  }
  log("delegate", p, "->", open.join(", "));
}
if (before() !== snap) bad("DELEGATE CHANGED DATA");
// 4. CSRF
for (const [m, u] of api) {
  const v = variants(u, A)[0];
  if (m !== "GET")
    for (const o of [
      { csrf: false },
      { headers: { "sec-fetch-site": "cross-site" } },
      { headers: { "sec-fetch-site": "same-site" } },
    ]) {
      const r = await call(m, v, { cookie: ck.admin, body: {}, ...o });
      if (r.status !== 403) bad("CSRF", m, u, r.status, JSON.stringify(o));
    }
  else if (!PUBLIC.has(m + " " + u)) {
    const r = await call(m, v, { cookie: ck.admin, csrf: false });
    if (r.status !== 403) bad("GET WITHOUT HEADER", u, r.status);
  }
}
// 5. traversal and odd paths (raw socket: no client-side normalisation)
const rawReq = (line, extra = "") =>
  new Promise((ok) => {
    const c = net.connect(port, "127.0.0.1");
    let t = "";
    c.on("data", (d) => (t += d.toString("latin1")));
    c.on("close", () => ok(t));
    c.on("error", () => ok(t));
    c.setTimeout(3000, () => c.destroy());
    c.write(line + "\r\nHost: x\r\nConnection: close\r\nX-Requested-With: x\r\n" + extra + "\r\n");
  });
writeFileSync(join(dir, "secret.txt"), "TOPSECRET");
for (const p of [
  "/../package.json",
  "/..%2f..%2fapi/package.json",
  "/%2e%2e/%2e%2e/api/package.json",
  "/..%5c..%5capi%5cpackage.json",
  "/assets/..%2f..%2f..%2fapi%2fpackage.json",
  "//etc/passwd",
  "/%00",
  "/%ff",
  "/C:/Windows/win.ini",
  "/api%2fadmin%2fusers",
  "/API/admin/users",
  "/api//admin/users",
  "/api/admin/users/",
  "/api/./admin/users",
  "/index.html%00.js",
  "/file:///x",
]) {
  const r = await rawReq(`GET ${p} HTTP/1.1`);
  const st = r.slice(9, 12);
  if (/"dependencies"|\[fonts\]|TOPSECRET|passwordHash|root:/.test(r) || st[0] === "5")
    bad("TRAVERSAL", p, st, r.slice(-100));
  else log("path", p, st);
}
for (const l of [
  "GET http://evil.example/api/health HTTP/1.1",
  "TRACE / HTTP/1.1",
  "OPTIONS /api/admin/users HTTP/1.1",
  "FOO / HTTP/1.1",
])
  log("raw", l, (await rawReq(l)).slice(9, 12));
log(
  "smuggling TE+CL",
  (
    await rawReq(
      "POST /api/auth/login HTTP/1.1",
      "Content-Length: 5\r\nTransfer-Encoding: chunked\r\n",
    )
  ).slice(9, 12),
);
// 6. fuzz: admin, wrong types everywhere: never a 500
const FUZZ = [
  null,
  [],
  "x",
  0,
  {},
  { id: 1, ids: "x", name: {}, action: [], groupId: "' OR 1=1 --", seasonId: "' OR 1=1 --" },
  JSON.parse('{"__proto__":{"role":"admin"},"constructor":{"prototype":{"x":1}}}'),
  { ids: Array(5000).fill("x") },
  { username: "a\u0000b", displayName: "\u202e", role: "root" },
];
const SKIP = /auth\/(login|logout|change-password|sessions\/revoke)/;
await each(api, async ([m, u]) => {
  if (SKIP.test(u)) return;
  const bases = u.includes(":")
    ? ["'%20OR%201=1", "%00", "..%2f..%2fx", "a".repeat(90), uuidv7()].map((x) =>
        u.replace(/:\w+/g, x),
      )
    : [u];
  for (const v of bases) {
    if (m === "GET") {
      for (const q of [
        "",
        "?from=x&to=y",
        "?q=%27%22%25_%5C&page=-1&pageSize=1e9",
        "?groupId=a&groupId=b&seasonId[]=1",
        "?q=" + "a".repeat(3000),
        "?date=9999-99-99&month=x&period=__proto__&since=x",
      ]) {
        const r = await call(m, v + q, { cookie: ck.admin });
        if (r.status >= 500 || r.status === 0)
          bad("FUZZ GET", v.slice(0, 80) + q.slice(0, 40), r.status);
        if (/SQLITE|node_modules|at .*\.js:\d|ZodError/.test(r.text) && !u.includes("versions"))
          bad("INTERNALS", v, r.text.slice(0, 120));
      }
    } else
      for (const f of FUZZ) {
        const r = await call(m, v, { cookie: ck.admin, body: f });
        if (r.status >= 500 || r.status === 0)
          bad(
            "FUZZ",
            m,
            v.slice(0, 80),
            JSON.stringify(f)?.slice(0, 50),
            r.status,
            r.text.slice(0, 80),
          );
        if (/SQLITE|node_modules|at .*\.js:\d|ZodError/.test(r.text))
          bad("INTERNALS", m, v, r.text.slice(0, 120));
      }
  }
});
(({}).role === undefined ? log : bad)("prototype clean");
for (const [n, raw, h] of [
  ["bad json", "{", {}],
  ["deep json", "[".repeat(200000) + "]".repeat(200000), {}],
  ["2 MiB", JSON.stringify({ username: "a".repeat(2e6), password: "x" }), {}],
  ["xml", "<a/>", { "content-type": "text/xml" }],
  ["form", "username=a", { "content-type": "application/x-www-form-urlencoded" }],
])
  log(
    "body",
    n,
    (await call("POST", "/api/auth/login", { raw, headers: h, ip: "10.77.0." + n.length })).status,
  );
// 7. headers on every kind of answer
for (const p of [
  "/",
  "/api/nope",
  "/api/health",
  "/api/auth/me",
  "/push.js",
  "/manifest.webmanifest",
]) {
  const r = await call("GET", p);
  const miss = [
    "content-security-policy",
    "x-content-type-options",
    "x-frame-options",
    "referrer-policy",
    "strict-transport-security",
    "permissions-policy",
    "cross-origin-opener-policy",
  ].filter((h) => !r.headers[h]);
  if (miss.length || r.headers.server || r.headers["x-powered-by"]) bad("HEADERS", p, miss);
  log("headers", p, r.status, "cache=" + r.headers["cache-control"]);
}
// 8. sessions
{
  const c = await login("coacha");
  const ok1 = (await call("GET", "/api/auth/me", { cookie: c })).status;
  await call("POST", "/api/auth/logout", { cookie: c });
  log(
    "cookie replay after logout",
    ok1,
    "->",
    (await call("GET", "/api/auth/me", { cookie: c })).status,
  );
  log(
    "forged cookie",
    (await call("GET", "/api/auth/me", { cookie: C + "=" + "A".repeat(43) })).status,
    "wrong name",
    (await call("GET", "/api/auth/me", { cookie: c.replace("__Host-", "") })).status,
  );
  const r = await call("POST", "/api/auth/login", {
    body: { username: "coacha", password: PW },
    ip: "10.4.4.4",
    cookie: C + "=attackerfixed",
  });
  log(
    "fixation: new token",
    !(r.headers["set-cookie"] ?? []).join().includes("attackerfixed"),
    (r.headers["set-cookie"] ?? []).map((x) => x.replace(/=[^;]+/, "=…")).join(" | "),
  );
}
// 9. enumeration by timing and text
{
  const t = async (u) => {
    const x = [];
    let last;
    for (let i = 0; i < 14; i++) {
      const t0 = performance.now();
      last = await call("POST", "/api/auth/login", {
        body: { username: u, password: "faux-mot-de-passe-" + i },
        ip: "10.5." + (ipN++ & 255) + "." + i,
      });
      if (i < 5) x.push(performance.now() - t0);
    }
    x.sort((p, q) => p - q);
    return [x[2].toFixed(0) + "ms", last.status, last.text];
  };
  log("known  ", ...(await t("dnotices")));
  log("unknown", ...(await t("inconnu-x")));
}
// 10. a few networks hammer ONE account while the admin signs in
if (ceiling) bad("CEILING hid", ceiling, "answers: add accounts");
{
  const fail = (u, ip) =>
    call("POST", "/api/auth/login", { body: { username: u, password: "faux" }, ip });
  await Promise.all(
    [0, 1].map(async (k) => {
      for (let i = 0; i < 16; i++) await fail("dclosures", "10.7." + k + "." + i);
    }),
  );
  const T = 10000,
    end = Date.now() + T;
  let sent = 0;
  const jobs = [0, 1, 2, 3].map(async (k) => {
    let n = 0;
    while (Date.now() < end) {
      sent++;
      const r = await fail("dclosures", "10." + (20 + k) + "." + (n >> 10) + "." + (n++ >> 2));
      if (r.status === 429 && r.headers["retry-after"] === "2")
        await new Promise((r) => setTimeout(r, 20));
    }
  });
  let ok = 0,
    ko = 0,
    i = 0;
  while (Date.now() < end) {
    const r = await call("POST", "/api/auth/login", {
      body: { username: "admin", password: PW },
      ip: "10.8." + i++ + ".1",
    });
    if (r.status === 200) ok++;
    else ko++;
    await new Promise((r) => setTimeout(r, 200));
  }
  await Promise.all(jobs);
  (ko ? bad : log)("LOGIN DOS admin sign-ins ok", ok, "refused", ko, "attacker requests", sent);
}
// 10b. anonymous uploads on the restore route
{
  const rss0 = process.memoryUsage().rss;
  const size = 60 * 1024 * 1024;
  let peak = 0;
  const tm = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 50);
  const chunk = Buffer.alloc(1 << 20);
  const up = () =>
    new Promise((ok) => {
      const r = http.request(
        {
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "/api/admin/restore-pc",
          headers: {
            "x-forwarded-for": "10.50.0.1",
            "x-requested-with": "x",
            "content-type": "application/x-aquapresence",
            "content-length": size,
          },
        },
        (res) => {
          let t = "";
          res.on("data", (d) => (t += d));
          res.on("end", () => ok(res.statusCode + " " + t.slice(0, 60)));
        },
      );
      r.on("error", (e) => ok("err " + e.code));
      let n = 0;
      const go = () => {
        while (n < 60) {
          n++;
          if (!r.write(chunk)) return r.once("drain", go);
        }
        r.end();
      };
      go();
    });
  const res = await Promise.all(Array.from({ length: 8 }, up));
  clearInterval(tm);
  (peak - rss0 > 200 * 1048576 || res.some((x) => !/^(401|err)/.test(x)) ? bad : log)(
    "anonymous 8 x 60 MiB:",
    res.join(" | "),
    "memory +" + ((peak - rss0) / 1048576).toFixed(0) + " MiB",
  );
}
// 11. spoofed X-Forwarded-For chain, as DSM/nginx append
{
  const st = [];
  for (let i = 0; i < 7; i++)
    st.push(
      (
        await call("POST", "/api/auth/login", {
          body: { username: "droster", password: "faux" },
          ip: "1.2.3." + i + ", 203.0.113.9",
        })
      ).status,
    );
  log("XFF spoof", st.join(","));
}
// 12. bursts by one coach: the limit of each route, then the general ceiling per account
{
  const most = {
    "/api/exports": 10,
    "/api/stats": 100,
    "/api/search": 60,
    "/api/sync/bootstrap": 240,
    ["/api/sessions/" + A.past + "/sheet.pdf"]: 30,
    "/api/auth/me": 2000,
  };
  const spent = {};
  for (const [u, max] of Object.entries(most)) {
    const url = u + "?" + today7 + "&format=csv&q=a";
    const rs = await Promise.all(
      Array.from({ length: max + 20 }, () =>
        u === "/api/search"
          ? call("POST", u, { cookie: burstCookie, body: { q: "zz" } })
          : call("GET", url, { cookie: burstCookie }),
      ),
    );
    const n = {};
    rs.forEach((r) => (n[r.status] = (n[r.status] ?? 0) + 1));
    spent[u] = n;
    (n[200] > max || n[500] ? bad : log)("burst", u, JSON.stringify(n));
  }
  const total = Object.values(spent).reduce((t, n) => t + (n[200] ?? 0), 0);
  (total > 2000 ? bad : log)("accepted in one minute for one account:", total);
}
console.log(out.join("\n"));
agent.destroy();
app.server.closeAllConnections();
await app.close();
db.$client.close();
rmSync(dir, { recursive: true, force: true });
process.exitCode = found ? 1 : 0;
