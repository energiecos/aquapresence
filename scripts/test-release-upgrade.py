"""Rehearse PC1/PC2 restores and the MFA transition on synthetic data only."""
import argparse
from pathlib import Path
import runpy
import tempfile

tools = runpy.run_path(str(Path(__file__).with_name("test-release-rollback.py")))
build, command = tools["build"], tools["command"]

COMMON = r'''
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
process.env.NODE_ENV = "production";
process.env.DATA_DIR = resolve("../test-data");
const { buildApp } = await import("./apps/api/dist/app.js");
const { openDb, migrateDb } = await import("./apps/api/dist/db/index.js");
const { hashPassword } = await import("./apps/api/dist/services/auth.js");
const { totp } = await import("./apps/api/dist/services/mfa.js");
const { uuidv7 } = await import("./packages/shared/dist/index.js");
const db = openDb(resolve(process.env.DATA_DIR,"aquapresence.db"));
migrateDb(db);
const sql = db.$client;
const format = process.argv[2];
const password = "Essai-local-uniquement-218";
const passphrase = "Copie de recette locale uniquement";
const server = buildApp(db,resolve("apps/web/dist"));
const send = (url, payload, headers={}) => server.inject({
  method:"POST", url, headers:{"x-requested-with":"test",...headers}, payload
});
const cookieOf = (res) => {
  assert.equal(res.statusCode,200);
  const c = res.cookies[0];
  assert.ok(c.secure && c.httpOnly);
  return c.name+"="+c.value;
};
'''

OLD = r'''
const now = new Date().toISOString();
const insert = sql.prepare("INSERT INTO users(id,username,display_name,password_hash,role,must_change_password,active,created_at,updated_at) VALUES (?,?,?,?,?,0,1,?,?)");
const hash = await hashPassword(password);
const id = uuidv7();
insert.run(id,"recette","Recette",hash,"admin",now,now);
insert.run(uuidv7(),"ancien","Ancien",hash,"admin",now,now);
const cookie = cookieOf(await send("/api/auth/login",{username:"recette",password}));
const key = randomBytes(20);
sql.prepare("INSERT INTO admin_mfa(user_id,secret,last_step,recovery_hashes) VALUES(?,?,0,'[]')").run(id,key.toString("base64"));
writeFileSync("../fixture.bin",key);
if (format === "PC2") {
  const { protectFactors } = await import("./apps/api/dist/services/mfa.js");
  protectFactors(db);
  const original = sql.prepare("SELECT secret FROM admin_mfa").get().secret;
  assert.ok(original.startsWith("v1:"));
  writeFileSync("../sealed.txt", original);
}
const created = await send("/api/admin/seasons",{label:"Recette",startDate:"2026-09-01",endDate:"2027-08-31"},{cookie});
assert.ok([200,201].includes(created.statusCode));
const file = await send("/api/admin/backup-pc",{password,passphrase},{cookie});
assert.equal(file.statusCode,200);
assert.ok(file.rawPayload.toString("ascii",0,17).startsWith("AQUAPRESENCE-"+format));
writeFileSync("../fixture.aqua",file.rawPayload);
sql.prepare("UPDATE users SET role='coach',active=0 WHERE username='ancien'").run();
sql.prepare("UPDATE seasons SET label='Autre'").run();
'''

NEW = r'''
const { protectFactors } = await import("./apps/api/dist/services/mfa.js");
const key = readFileSync("../fixture.bin");
protectFactors(db);
const factor = () => sql.prepare("SELECT secret,last_step FROM admin_mfa").get();
const sealed = factor().secret;
if (format === "PC2") assert.equal(sealed,readFileSync("../sealed.txt","utf8"));
assert.ok(sealed.startsWith("v1:") && !sealed.includes(key.toString("base64")));
protectFactors(db);
assert.equal(factor().secret,sealed);
const body = {username:"recette",password};
assert.equal((await send("/api/auth/login",body)).json().mfaRequired,true);
const otp = totp(key,Math.floor(Date.now()/30000));
const cookie = cookieOf(await send("/api/auth/login",{...body,otp}));
assert.ok(cookie.startsWith("__Host-"));
const before = factor();
const old = readFileSync("../fixture.aqua");
const restore = (metadata) => send("/api/admin/restore-pc",Buffer.concat([
  Buffer.from(JSON.stringify({passphrase,...metadata})+"\n"),old
]),{cookie,"content-type":"application/x-aquapresence"});
const preview = await restore({action:"preview"});
assert.equal(preview.statusCode,200);
const restored = await restore({action:"restore",token:preview.json().token,confirm:"RESTAURER",password});
assert.equal(restored.statusCode,200);
assert.equal(sql.prepare("SELECT label FROM seasons").get().label,"Recette");
assert.deepEqual(sql.prepare("SELECT active,role FROM users WHERE username='ancien'").get(),{active:0,role:"coach"});
assert.deepEqual(factor(),before);
assert.equal(sql.prepare("SELECT count(*) n FROM auth_sessions").get().n,0);
assert.deepEqual(sql.pragma("foreign_key_check"),[]);
assert.equal(sql.pragma("integrity_check",{simple:true}),"ok");
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pc2", action="store_true", help="Use the 2.20.0 archive and an already protected MFA account")
    args = parser.parse_args()
    previous, copy_format = ("2.20.0", "PC2") if args.pc2 else ("2.18.0", "PC1")
    with tempfile.TemporaryDirectory(prefix="aq-upgrade-") as tmp:
        root = Path(tmp).resolve()
        for version, scenario in [(previous, OLD), (tools["LATEST"], NEW)]:
            project = build(root, version)
            script = project / "upgrade-test.mjs"
            script.write_text(COMMON + scenario + "\nawait server.close(); db.$client.close();\n", encoding="utf-8")
            command(project, "node", "--conditions=compiled", script.name, copy_format)
        print(f"{previous} -> {tools['LATEST']} OK. {copy_format} restored, MFA verified, session invalidated, old permissions not reinstated.")


if __name__ == "__main__":
    main()
