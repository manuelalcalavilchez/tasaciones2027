"""Prueba de custodia. Solo en un equipo local de ensayo y una base nueva."""
from pathlib import Path
import os, subprocess, uuid, secrets, tempfile, sys, time, shutil
ROOT=Path(__file__).resolve().parent.parent
os.chdir(ROOT)
DB='ensayo_testigos_6b1e'
IMAGE='postgis/postgis:17-3.7@sha256:c4c424f996dad4a871e94ec161c8cebe9721e7654d5cef36a3d2b0b94be5d30a'
def expand(path):
    return '\n'.join(expand(line[3:]) if line.startswith('\\i ') else line
                      for line in Path(path).read_text(encoding='utf8').splitlines())+'\n'
sql=expand('scripts/ensayo-permisos.sql').encode()
env={k:v for k,v in os.environ.items() if not k.startswith(('PG','DOCKER_'))}
env['PGCLIENTENCODING']='UTF8'
def run(*args,**opts):
    return subprocess.run(args,env=env,check=True,**opts)
if sys.argv[1:]==['native']:
    with tempfile.TemporaryDirectory() as temp:
        data=Path(temp)/'cluster'
        password=Path(temp)/'key'
        user='prueba_'+uuid.uuid4().hex
        password.write_text(secrets.token_hex(32))
        run('initdb','-D',data,'-U',user,'-A','scram-sha-256','--pwfile='+str(password),'--no-locale','-E','UTF8',stdout=subprocess.DEVNULL)
        env['PGPASSWORD']=password.read_text()
        password.unlink()
        run('pg_ctl','-D',data,'-l',Path(temp)/'pg.log','-o','-h 127.0.0.1 -p 55987','-w','start')
        try:
            opts=['-h','127.0.0.1','-p','55987','-U',user]
            run('createdb',*opts,DB)
            run('psql','-X','-q',*opts,'-d',DB,input=sql)
        finally:
            run('pg_ctl','-D',data,'-m','fast','-w','stop')
elif sys.argv[1:]==['linux-docker-laboratorio']:
    # Exige un daemon dedicado, sin contenedores, sin Swarm y con socket local.
    if sys.platform!='linux': sys.exit('Solo Linux de laboratorio')
    docker=['docker','--host=unix:///var/run/docker.sock']
    def value(*a):
        return run(*docker,*a,stdout=subprocess.PIPE).stdout.decode().strip()
    if value('info','--format','{{.Swarm.LocalNodeState}} {{.Containers}}')!='inactive 0':
        sys.exit('Se requiere un daemon vacío y sin Swarm')
    root=value('info','--format','{{.DockerRootDir}}')
    if shutil.disk_usage(root).free<3*1024**3 or os.cpu_count()<2:
        sys.exit('Recursos insuficientes')
    if int(Path('/proc/meminfo').read_text().split('MemAvailable:')[1].split()[0])<2*1024**2:
        sys.exit('RAM insuficiente')
    run(*docker,'pull',IMAGE)
    cid=value('run','-d','--rm','--network=none','--cpus=1','--memory=768m','--pids-limit=128',
              '--tmpfs','/var/lib/postgresql/data:rw,size=384m','--tmpfs','/var/run/postgresql:rw,size=8m',
              '-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','POSTGRES_DB='+DB,IMAGE,
              'postgres','-c','listen_addresses=')
    try:
        for _ in range(90):
            if value('exec',cid,'cat','/proc/1/comm')=='postgres':
                if subprocess.run([*docker,'exec',cid,'pg_isready','-q','-U','postgres','-d',DB],env=env).returncode==0:break
            time.sleep(1)
        else:sys.exit('PostgreSQL no está listo')
        run(*docker,'exec','-i',cid,'psql','-X','-q','-U','postgres','-d',DB,input=sql)
    finally:
        run(*docker,'stop',cid)
else:
    sys.exit('Elegir native o linux-docker-laboratorio')
