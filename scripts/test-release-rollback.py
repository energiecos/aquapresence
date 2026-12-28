"""Offline local rehearsal from verified release archives. Runs exclusively in a temporary directory."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import sqlite3
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
fixtures = runpy.run_path(str(ROOT / "scripts/test-release-migrations.py"))
sample, unchanged, columns = (fixtures[k] for k in ('sample', 'unchanged', 'columns'))
LATEST = json.loads((ROOT / "apps/api/package.json").read_text())["version"]
OLD = "2.2.0"


def command(directory, *args):
    env = dict(os.environ)
    for k in ("WEB_PUSH_ENABLED","APP_ORIGIN","TRUSTED_PROXY","REQUIRE_PRIVILEGED_MFA","MFA_KEY_FILE","DATABASE_PATH", "DATA_DIR", "ADMIN_INITIAL_PASSWORD", "ADMIN_INITIAL_PASSWORD_FILE", "RECOVERY_SOURCE", "BACKUP_TARGETS", "NODE_ENV", "WEB_DIR"):
        env.pop(k, None)
    result = subprocess.run(args, cwd=directory, env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, encoding="utf-8", errors="replace")
    if result.returncode:
        raise RuntimeError(result.stdout[-2700:])


def app(directory, script):
    test = directory / "rehearsal.mjs"
    test.write_text('''
import assert from "node:assert/strict";
import {migrateDb,openDb} from "./apps/api/dist/db/index.js";
import {buildApp} from "./apps/api/dist/app.js";
import {runManual} from "./apps/api/dist/services/backup.js";
import {restoreRecovery} from "./apps/api/dist/services/recovery.js";
import {resolve} from "node:path";
import {readdirSync,readFileSync} from "node:fs";
const version=JSON.parse(readFileSync("./apps/api/package.json")).version;
process.env.NODE_ENV="production";
process.env.DATA_DIR=resolve("../test-data");
const open=(name)=>openDb(resolve("..",name,"aquapresence.db"));
async function check(db){
  const server=buildApp(db,resolve("apps/web/dist"));
  const home=await server.inject({method:"GET",url:"/"});
  assert.equal(home.statusCode,200);
  assert.match(home.body,/id="root"/);
  const health=await server.inject({method:"GET",url:"/api/health"});
  if(version==="2.2.0") assert.equal(health.json().version,version);
  else assert.deepEqual(health.json(),{status:"ok"});
  assert.equal((await server.inject({method:"GET",url:"/api/stats"})).statusCode,401);
  assert.equal(db.$client.pragma("integrity_check",{simple:true}),"ok");
  assert.deepEqual(db.$client.pragma("foreign_key_check"),[]);
  await server.close();
}
''' + script, encoding="utf-8")
    command(directory, 'node', '--conditions=compiled', test.name)


def build(root, version):
    path = ROOT / "livraison" / f"AquaPresence-{version}.zip"
    assert hashlib.sha256(path.read_bytes()).hexdigest() == Path(str(path)+".sha256").read_text().split()[0]
    target = root / version
    with zipfile.ZipFile(path) as archive:
        assert all((target / x).resolve().is_relative_to(target) for x in archive.namelist())
        archive.extractall(target)
    pnpm = shutil.which("pnpm.cmd" if os.name == "nt" else "pnpm")
    if not pnpm:
        raise FileNotFoundError("pnpm")
    command(target, pnpm, "install", "--offline", "--frozen-lockfile")
    command(target, pnpm, "build")
    command(target, pnpm, "check:production")
    print(version, "offline build and fresh installation OK", flush=True)
    return target


def main():
    with tempfile.TemporaryDirectory(prefix="aq-rollback-") as tmp:
        root = Path(tmp).resolve()
        old = build(root, OLD)
        new = build(root, LATEST)
        app(old, 'const db=open("test-data"); migrateDb(db); db.$client.close();')
        with sqlite3.connect(root / "test-data/aquapresence.db") as db:
            sample(db)
            tables = columns(db, [t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '%drizzle%' AND name NOT LIKE 'sqlite_%'")])
            baseline = unchanged(db, tables)
        db.close()
        app(old, '''
import {planInput} from "./packages/shared/dist/planner.js";
import {randomUUID} from "node:crypto";
import {writeFileSync} from "node:fs";
const openHours=[{day:1,start:"17:00",end:"20:00"}];
const criteria=planInput.parse({
  seasonId:randomUUID(), from:"2027-01-01", to:"2027-06-30", location:"Bassin école",
  capacity:30, open:openHours, coaches:[{id:randomUUID(),available:openHours}],
  teams:[{id:randomUUID(),count:1,duration:60,minAge:10,maxAge:12,size:15,level:"Débutant",latest:"19:30"}],
});
writeFileSync("../planning.json",JSON.stringify(criteria));
const db=open("test-data");
await check(db);
await runManual(db,new Date(),process.env.DATA_DIR);
db.$client.close();
const base=resolve("../test-data/backups");
const name=readdirSync(base).find(n=>n.startsWith("complet_manuel_"));
assert.ok(name);
assert.equal(await restoreRecovery(resolve(base,name),resolve("../rollback")),version);
''')
        app(new, '''
import {planInput} from "./packages/shared/dist/planner.js";
const imported=JSON.parse(readFileSync("../planning.json","utf8"));
assert.deepEqual(planInput.parse(imported), imported);
const db=open("test-data");
migrateDb(db);
migrateDb(db);
await check(db);
assert.ok(db.$client.prepare("SELECT count(*) FROM report_jobs").get());
db.$client.close();
''')
        app(old, '''
const db=open("rollback");
migrateDb(db);
await check(db);
assert.equal(db.$client.prepare("SELECT 1 FROM sqlite_master WHERE name='report_jobs'").get(),undefined);
db.$client.close();
''')
        for name in ("test-data","rollback"):
            db = sqlite3.connect((root / name / "aquapresence.db").as_uri()+"?mode=ro",uri=True)
            try:
                assert unchanged(db,tables) == baseline
            finally:
                db.close()
        print(f"{OLD} -> {LATEST} -> {OLD} OK. Restored separately. 9 groups, 200 records, 400 marks, MFA, rates and planning JSON preserved.")


if __name__ == "__main__":
    main()

