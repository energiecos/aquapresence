"""Check the cumulative release archives using synthetic records in memory only."""
import hashlib
import json
import sqlite3
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1] / 'livraison'
PREFIX = 'apps/api/src/db/migrations/'


def migrations(version):
    path = ROOT / f'AquaPresence-{version}.zip'
    assert hashlib.sha256(path.read_bytes()).hexdigest() == Path(str(path) + '.sha256').read_text().split()[0]
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        entries = json.loads(archive.read(PREFIX + 'meta/_journal.json'))['entries']
        return [archive.read(PREFIX + row['tag'] + '.sql').decode() for row in entries]


def sample(db):
    db.execute("INSERT INTO users (id,username,display_name,password_hash,role,created_at,updated_at) VALUES ('a','test','Test','disabled','admin','t','t')")
    db.execute("INSERT INTO admin_mfa VALUES ('a','dummy',17,'[]')")
    db.execute("INSERT INTO coach_rates VALUES ('r','a','2025-01-01','2026-12-31','08:00','19:00',2000)")
    db.executemany("INSERT INTO groups (id,name,color,created_at,updated_at,coach_ids) VALUES (?,?,'#008899','t','t','[\"a\"]')",
                   [(str(i), f'Groupe {i}') for i in range(9)])
    db.executemany("INSERT INTO swimmers (id,group_id,first_name,last_name,created_at,updated_at) VALUES (?,?,?,?,'t','t')",
                   [(str(i), str(i % 9), 'Camille', f'Nom {max(i,1)}') for i in range(200)])
    for year, state in [('2025','closed'),('2026','active')]:
        db.execute("INSERT INTO seasons (id,label,start_date,end_date,status) VALUES (?,?,?,?,?)",
                   (year, year, year+'-01-01', year+'-12-31', state))
        for i in range(9):
            event = year + str(i)
            db.execute("INSERT INTO sessions (id,group_id,season_id,date,start_time,end_time,coach_id,created_by,created_at,updated_at) VALUES (?,?,?,?,'10:00','11:00','a','a','t','t')",
                       (event, str(i), year, year+'-03-05'))
            db.executemany("INSERT INTO attendance (session_id,swimmer_id,status,updated_at,updated_by) VALUES (?,?,'present','t','a')",
                           [(event,str(j)) for j in range(i,200,9)])
    db.commit()


def columns(db, tables):
    """Columns known before the upgrade: a later version may add some, never touch these."""
    return {t: ', '.join(f'"{c[1]}"' for c in db.execute(f'PRAGMA table_info("{t}")')) for t in tables}


def unchanged(db, tables):
    return {t: db.execute(f'SELECT {cols} FROM "{t}" ORDER BY rowid').fetchall() for t, cols in tables.items()}


def main():
    versions = ['2.2.0', '2.3.0', '2.4.0', '2.5.0', '2.6.0', '2.7.0', '2.8.0', '2.9.0', '2.10.0', '2.11.0', '2.12.0', '2.13.0', '2.14.0', '2.15.0', '2.16.0', '2.17.0', '2.18.0', '2.19.0', '2.20.0', '2.20.1', '2.20.2', '2.20.3', '2.20.4', '2.21.0', '2.22.0', '2.23.0', '2.24.0', '2.25.0', '2.26.0', '2.26.1', '2.27.0', '2.28.0', '2.29.0', '2.30.0', '2.31.0', '2.32.0', '2.33.0', '2.34.0', '2.35.0', '2.36.0', '2.37.0', '2.38.0', '2.39.0', '2.40.0', '2.41.0', '2.42.0']
    chain = list(map(migrations, versions))
    initial, latest = chain[0], chain[-1]
    assert all(b[:len(a)] == a for a,b in zip(chain,chain[1:]))
    db = sqlite3.connect(':memory:')
    db.execute('PRAGMA foreign_keys=ON')
    for script in initial:
        db.executescript(script)
    sample(db)
    tables = columns(db, [t for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type='table'")])
    baseline = unchanged(db, tables)
    assert len(baseline['attendance']) == 400
    for script in latest[len(initial):]:
        db.executescript(script)
        assert not db.execute('PRAGMA foreign_key_check').fetchall()
        assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
        assert unchanged(db, tables) == baseline
    print(' -> '.join(versions), 'OK. 9 groups, 200 records, 2 seasons, 18 sessions, 400 marks, MFA and rates preserved.')


if __name__ == '__main__':
    main()

