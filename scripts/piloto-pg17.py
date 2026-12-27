"""Piloto con un clúster temporal. Requiere initdb y pg_ctl de PostgreSQL con PostGIS instalado."""
from pathlib import Path
import os, subprocess, uuid, secrets, shutil, tempfile
check=Path('.git/check').resolve()
assert check.is_dir()
env={**os.environ, 'PILOTO_CLUSTER':'ensayo_'+uuid.uuid4().hex,
     'PILOTO_CLAVE':secrets.token_hex(32), 'PYTHONUNBUFFERED':'1'}
env.pop('PGDATA',None)
env.pop('PGSERVICE',None)
env.pop('PGSERVICEFILE',None)
def run(*args):
    subprocess.run(args,check=True,env=env)
with tempfile.TemporaryDirectory(dir=check) as temp:
    data=Path(temp)/'cluster'
    password=Path(temp)/'key'
    password.write_text(env['PILOTO_CLAVE'])
    run('initdb','-D',data,'-U',env['PILOTO_CLUSTER'],'-A','scram-sha-256','--pwfile='+str(password),'--no-locale','-E','UTF8')
    password.unlink()
    run('pg_ctl','-D',data,'-l',Path(temp)/'pg.log','-o','-h 127.0.0.1 -p 55981','-w','start')
    try:
        shutil.copyfile('scripts/piloto-testigos.mjs',check/'piloto.mjs')
        run('node',check/'piloto.mjs')
    finally:
        run('pg_ctl','-D',data,'-m','fast','-w','stop')
