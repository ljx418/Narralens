"""One approved public prompt per attended local Codex session. Never spawn an agent."""
import json
import os
from pathlib import Path
import secrets
import socket
import stat
import sys
import time


def endpoint():
    root=Path('/tmp')/('narralens-'+str(os.getuid()))
    root.mkdir(mode=0o700,exist_ok=True)
    st=root.lstat()
    if not stat.S_ISDIR(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode&0o077:
        raise ValueError('codex unavailable')
    return root/'director.sock'


def available():
    try:return endpoint().is_socket()
    except (OSError,ValueError):return False


def read_line(conn):
    message=bytearray()
    while len(message)<32768:
        chunk=conn.recv(4096)
        if not chunk:break
        message.extend(chunk)
        if message.endswith(b'\n'):return json.loads(message)
    raise ValueError('codex unavailable')


class Call:
    def __init__(self,conn):
        self.conn=conn

    def cancel(self):
        try:self.conn.shutdown(socket.SHUT_RDWR)
        except OSError:pass


def ask(request,active,key):
    started=time.monotonic()
    nonce=secrets.token_hex(16)
    with socket.socket(socket.AF_UNIX) as conn:
        conn.settimeout(150)
        try:
            conn.connect(str(endpoint()))
            active[key]=Call(conn)
            conn.sendall((json.dumps(dict(prompt=request['prompt'],nonce=nonce))+'\n').encode())
            result=read_line(conn)
            text=result['answer']
            if result['nonce']!=nonce or not isinstance(text,str) or not 0<len(text.strip())<=4000:
                raise ValueError()
            return dict(answer=text.strip(),provider='codex',model='Codex · 本机会话接力',
                        transport='attended',wall_ms=round((time.monotonic()-started)*1000))
        except (ValueError,TypeError,KeyError,OSError):
            raise ValueError('codex unavailable') from None
        finally:active.pop(key,None)


def attend():
    path=endpoint()
    with socket.socket(socket.AF_UNIX) as listener:
        listener.bind(str(path))
        try:
            listener.listen(1)
            listener.settimeout(300)
            print('等待客户端单次公开提问',flush=True)
            conn,_=listener.accept()
            with conn:
                conn.settimeout(5)
                item=read_line(conn)
                print(json.dumps(dict(publicPrompt=item['prompt']),ensure_ascii=False),flush=True)
                line=sys.stdin.readline(32000)
                answer=json.loads(line)
                if not isinstance(answer,str):raise ValueError('answer')
                conn.sendall((json.dumps(dict(nonce=item['nonce'],answer=answer))+'\n').encode())
        finally:path.unlink(missing_ok=True)


if __name__=='__main__':attend()
