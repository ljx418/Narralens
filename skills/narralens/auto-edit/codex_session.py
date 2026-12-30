"""Attended local relay. One explicit public approval per turn. Never spawn an agent."""
import json
import os
from pathlib import Path
import secrets
import hmac
import select

_SESSION_KEY = secrets.token_bytes(32)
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
    while len(message)<65536:
        chunk=conn.recv(4096)
        if not chunk:break
        message.extend(chunk)
        if len(message)>65536:break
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
            scope=hmac.new(_SESSION_KEY,key.encode(),'sha256').hexdigest()
            conn.sendall((json.dumps(dict(prompt=request['prompt'],history=request.get("history",[]),nonce=nonce,scope=scope),ensure_ascii=False)+'\n').encode())
            result=read_line(conn)
            text=result['answer']
            if result['nonce']!=nonce or not isinstance(text,str) or not 0<len(text.strip())<=4000:
                raise ValueError()
            return dict(answer=text.strip(),provider='codex',model='Codex · 本机会话接力',
                        transport='attended',wall_ms=round((time.monotonic()-started)*1000))
        except (ValueError,TypeError,KeyError,OSError,RecursionError):
            raise ValueError('codex unavailable') from None
        finally:active.pop(key,None)


def serve_turn(conn, bound):
    # Reject a damaged turn without printing its contents or accepting a late
    # operator response as the next work's answer. Close this session on loss.
    try:
        return _serve_turn(conn,bound)
    except (ValueError,TypeError,KeyError,OSError,RecursionError):
        return None


def _serve_turn(conn, bound):
    conn.settimeout(5)
    item=read_line(conn)
    if (not isinstance(item,dict) or not isinstance(item.get('scope'),str) or not item['scope']
            or not isinstance(item.get('nonce'),(str,int)) or item['nonce']==''
            or not isinstance(item.get('prompt'),str) or not item['prompt'].strip()
            or not isinstance(item.get('history',[]),list)):
        return None
    scope=item['scope']
    if bound and scope!=bound:
        # Don't expose a different work to a session with prior context.
        print('其他作品请另起独立接力',flush=True)
        return bound
    print(json.dumps(dict(publicPrompt=item['prompt'],approvedHistory=item.get('history',[])),ensure_ascii=False),flush=True)
    # A late response must never be consumed by the next request.
    ready,_,_=select.select([sys.stdin,conn],[],[],140)
    if conn in ready or sys.stdin not in ready:
        return None
    line=sys.stdin.readline(32000)
    if not line.endswith('\n'):return None
    answer=json.loads(line)
    if not isinstance(answer,str) or not 0<len(answer.strip())<=4000:
        raise ValueError('answer')
    conn.sendall((json.dumps(dict(nonce=item['nonce'],answer=answer))+'\n').encode())
    return scope


def attend(continuous=False):
    path=endpoint()
    with socket.socket(socket.AF_UNIX) as listener:
        listener.bind(str(path))
        try:
            listener.listen(1)
            listener.settimeout(300)
            bound=None
            while True:
                print('等待客户端公开提问，每轮单独确认',flush=True)
                try:
                    conn,_=listener.accept()
                except socket.timeout:
                    break
                with conn:
                    bound=serve_turn(conn,bound)
                if not continuous or not bound:
                    break
        finally:path.unlink(missing_ok=True)


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--continuous',action='store_true',help='只接续同一作品，空闲五分钟断开')
    attend(parser.parse_args().continuous)
