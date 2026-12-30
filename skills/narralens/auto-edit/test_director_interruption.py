"""NL-029: interruption and retry regression for the director model paths.

Hermetic by construction. No model, no relay, no Windows bridge, no network, no
desktop: every provider is a scripted double and every pipe is a local os.pipe.

Every assertion here is a hard one. A turn that dies mid-response must not
leave a usable answer behind, must not silently reach another provider, and a
retry must commit exactly once.
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import codex_session as relay
import public_director as pd
import studio_director as dr


def line(**fields):
    """One newline-terminated reply, exactly as a provider would write it."""
    return json.dumps(fields, ensure_ascii=False).encode() + b'\n'


def run_bounded(func, limit=5.0):
    """Run func off the main thread so a regression cannot hang the suite."""
    box = {}

    def target():
        try:
            box['value'] = func()
        except BaseException as exc:  # the caller inspects it
            box['error'] = exc

    thread = threading.Thread(target=target, daemon=True)
    thread.start()
    thread.join(limit)
    return thread, box


class FakeIn:
    def __init__(self, error=None, hook=None):
        self.written = []
        self.closed = False
        self.error = error
        self.hook = hook

    def write(self, data):
        if self.error is not None:
            raise self.error
        self.written.append(data)
        if self.hook is not None:
            self.hook(data)

    def flush(self):
        pass

    def close(self):
        self.closed = True


class FakeOut:
    def __init__(self, fd):
        self._fd = fd
        self.closed = False

    def fileno(self):
        return self._fd

    def close(self):
        if not self.closed:
            self.closed = True
            os.close(self._fd)


class FakeAgent:
    """A scripted stand-in for the node inference pipe. Never a real process."""

    def __init__(self, payload=b'', alive=True, responder=None):
        self.rfd, self.wfd = os.pipe()
        self.stdout = FakeOut(self.rfd)
        self.killed = False
        self.waited = False
        self._alive = alive
        hook = None
        if responder is not None:
            hook = lambda data: self.emit(responder(json.loads(data)))
        self.stdin = FakeIn(hook=hook)
        if payload:
            os.write(self.wfd, payload)

    def emit(self, data):
        os.write(self.wfd, data)

    def respond(self, fn):
        """Answer each written request with fn(request) bytes; fn may write itself."""

        def hook(data):
            payload = fn(json.loads(data))
            if payload:
                self.emit(payload)

        self.stdin.hook = hook

    def end(self):
        """Close the write end so the reader observes EOF."""
        if self.wfd is not None:
            os.close(self.wfd)
            self.wfd = None

    def poll(self):
        return None if self._alive else 0

    def kill(self):
        self.killed = True
        self._alive = False

    def wait(self, timeout=None):
        self.waited = True
        return 0

    def close(self):
        self.end()
        if not self.stdout.closed:
            self.stdout.close()


class AgentCase(unittest.TestCase):
    def agent(self, payload=b'', alive=True, responder=None):
        agent = FakeAgent(payload, alive, responder)
        self.addCleanup(agent.close)
        return agent

    def refused(self, agent, timeout=1, nonce=None):
        with self.assertRaises(ValueError) as caught:
            dr.read_model_reply(agent, timeout, nonce)
        return str(caught.exception)


class LocalModelReply(AgentCase):
    """A turn that dies mid-response must not leave anything usable behind."""

    def test_valid_reply_is_returned_and_the_agent_is_kept_for_reuse(self):
        agent = self.agent(line(answer='完整', model='m'))
        result = dr.read_model_reply(agent, 1)
        self.assertEqual(result['answer'], '完整')
        self.assertFalse(agent.killed)
        self.assertFalse(agent.waited)

    def test_matching_turn_nonce_is_required_and_never_leaks(self):
        agent = self.agent(line(answer='完整', turnNonce='aaaa'))
        result = dr.read_model_reply(agent, 1, 'aaaa')
        self.assertEqual(result['answer'], '完整')
        self.assertNotIn('turnNonce', result)

    def test_reply_for_another_turn_is_refused(self):
        agent = self.agent(line(answer='完整', turnNonce='aaaa'))
        self.assertEqual(self.refused(agent, 1, 'bbbb'), 'no response')
        self.assertTrue(agent.killed)
        self.assertTrue(agent.waited)

    def test_stray_line_from_an_earlier_turn_is_not_delivered_to_the_next_turn(self):
        agent = self.agent(line(answer='第一轮', turnNonce='n1'))
        self.assertEqual(dr.read_model_reply(agent, 1, 'n1')['answer'], '第一轮')
        # A second line written after the accepted reply, still carrying the
        # earlier turn id, must never become the next turn's answer.
        agent.emit(line(answer='上一轮残留', turnNonce='n1'))
        self.assertEqual(self.refused(agent, 1, 'n2'), 'no response')
        self.assertTrue(agent.killed)

    def test_truncated_line_is_refused_and_the_agent_is_stopped(self):
        agent = self.agent('{"answer":"半句"'.encode())
        agent.end()
        self.assertEqual(self.refused(agent), 'no response')
        self.assertTrue(agent.killed)
        self.assertTrue(agent.waited)

    def test_two_lines_in_one_turn_are_refused(self):
        agent = self.agent(line(answer='第一轮') + line(answer='第二轮'))
        self.assertEqual(self.refused(agent), 'no response')
        self.assertTrue(agent.killed)

    def test_non_string_answer_is_refused(self):
        for payload in (b'{"answer":123}\n', '{"answer":["甲","乙"]}\n'.encode(), b'{"answer":null}\n',
                        b'{"answer":true}\n', b'[]\n'):
            agent = self.agent(payload)
            self.assertEqual(self.refused(agent), 'no response')
            self.assertTrue(agent.killed)

    def test_blank_answer_is_refused(self):
        agent = self.agent(line(answer='   '))
        self.assertEqual(self.refused(agent), 'no response')
        self.assertTrue(agent.killed)

    def test_error_reply_is_refused(self):
        agent = self.agent(line(answer='完整', error='model crashed'))
        self.assertEqual(self.refused(agent), 'no response')
        self.assertTrue(agent.killed)

    def test_unparsable_line_is_refused(self):
        agent = self.agent(b'not json at all\n')
        self.assertEqual(self.refused(agent), 'no response')
        self.assertTrue(agent.killed)

    def test_silence_is_bounded_and_stops_the_agent(self):
        agent = self.agent()
        thread, box = run_bounded(lambda: dr.read_model_reply(agent, 0.2))
        self.assertFalse(thread.is_alive(), 'a silent model must not block the turn forever')
        self.assertIsInstance(box.get('error'), ValueError)
        self.assertEqual(str(box['error']), 'timeout')
        self.assertTrue(agent.killed)
        self.assertTrue(agent.waited)

    def test_startup_timeout_discloses_only_known_phases(self):
        for phase in ('wait', 'load', 'context', 'inference', 'unexpected detail'):
            with self.subTest(phase=phase):
                agent = self.agent()
                agent.studio_phase = phase
                expected = 'timeout ' + phase if phase in ('wait', 'load', 'context') else 'timeout'
                self.assertEqual(self.refused(agent, timeout=0.01), expected)
                self.assertTrue(agent.killed and agent.waited)

    def test_partial_line_is_bounded_by_the_deadline(self):
        # Bytes are available but the line never terminates: the whole read,
        # not only the first byte, has to respect the deadline.
        agent = self.agent('{"answer":"半句"'.encode())
        thread, box = run_bounded(lambda: dr.read_model_reply(agent, 0.3))
        self.assertFalse(thread.is_alive(), 'a half-written line must not block the turn forever')
        self.assertIsInstance(box.get('error'), ValueError)
        self.assertEqual(str(box['error']), 'timeout')
        self.assertTrue(agent.killed)

    def test_late_resource_refusal_is_reported_not_swallowed(self):
        # Node repeats resource admission after imports, so a turn can die on
        # VRAM or memory long after the Python pre-check passed.
        for code, reason in ((75, 'gpu busy'), (76, 'memory busy'), (1, 'no response')):
            agent = MagicMock(spec=dr.sp.Popen)
            rfd, wfd = os.pipe()
            os.close(wfd)
            self.addCleanup(os.close, rfd)
            agent.stdout = FakeOut(rfd)
            agent.poll.return_value = 0
            agent.wait.return_value = code
            with self.assertRaisesRegex(ValueError, reason):
                dr.read_model_reply(agent, 1)


class LocalAsk(AgentCase):
    def setUp(self):
        self.data = dict(id='t', mode='knowledge', brief='第一行\n第二行', dialog=[], plan=[])
        self.addCleanup(dr.ACTIVE.clear)

    def ask(self, agent, text='写三句大纲', scope='scope'):
        previous = dr.PROCESS
        dr.PROCESS = agent
        self.addCleanup(setattr, dr, 'PROCESS', previous)
        with patch.object(dr, 'prepare_model', return_value=False):
            return dr.ask(self.data, text, scope)

    @staticmethod
    def echo(answer='完整', **extra):
        return lambda request: line(answer=answer, turnNonce=request['turnNonce'], **extra)

    def test_question_is_sent_verbatim_and_the_active_entry_is_released(self):
        agent = self.agent(responder=self.echo(model='m'))
        result = self.ask(agent)
        sent = json.loads(agent.stdin.written[0])
        self.assertEqual(sent['text'], '写三句大纲')
        self.assertEqual(sent['scope'], 'scope')
        self.assertEqual(sent['mode'], 'knowledge')
        self.assertTrue(sent['turnNonce'])
        self.assertEqual(result['answer'], '完整')
        self.assertIs(result['cold'], False)
        self.assertIn('wall_ms', result)
        self.assertNotIn('turnNonce', result)
        self.assertEqual(dr.ACTIVE, {})

    def test_cancel_wins_over_complete_reply_and_allows_retry(self):
        agent = self.agent()
        agent.terminate = MagicMock()
        def race(request):
            self.assertEqual(dr.model_progress('t'), {'phase': 'boot'})
            self.assertIn('中断', dr.cancel('t')['message'])
            return self.echo()(request)
        agent.respond(race)
        with self.assertRaisesRegex(ValueError, 'model cancelled'):
            self.ask(agent)
        agent.terminate.assert_called_once()
        self.assertTrue(agent.killed and agent.waited)
        self.assertEqual(dr.ACTIVE, {})
        self.assertEqual(self.ask(self.agent(responder=self.echo()))['answer'], '完整')

    def test_cancel_during_cold_start_never_sends_prompt(self):
        agent = self.agent()
        def start():
            dr.cancel('t')
            return True
        with patch.object(dr, 'PROCESS', agent), patch.object(dr, 'prepare_model', side_effect=start):
            with self.assertRaisesRegex(ValueError, 'model cancelled'):
                dr.ask(self.data, '测试', [])
        self.assertFalse(agent.stdin.written)
        self.assertTrue(agent.killed and agent.waited)
        self.assertEqual(dr.ACTIVE, {})

    def test_cancel_waiting_project_leaves_owner_untouched(self):
        agent = self.agent()
        agent.terminate = MagicMock()
        entered = threading.Event()
        class Gate:
            def __enter__(self):
                entered.set()
                dr.cancel('t')
            def __exit__(self, *args):
                return False
        with patch.object(dr, 'MODEL', Gate()), patch.object(dr, 'PROCESS', agent), patch.object(dr, 'prepare_model') as prepare:
            with self.assertRaisesRegex(ValueError, 'model cancelled'):
                dr.ask(self.data, '排队', [])
            prepare.assert_not_called()
        self.assertTrue(entered.is_set())
        agent.terminate.assert_not_called()
        self.assertFalse(agent.killed)
        self.assertEqual(dr.ACTIVE, {})

    def test_every_turn_carries_a_fresh_nonce(self):
        agent = self.agent(responder=self.echo())
        self.ask(agent, text='第一问')
        self.ask(agent, text='第二问')
        first, second = (json.loads(raw) for raw in agent.stdin.written)
        self.assertNotEqual(first['turnNonce'], second['turnNonce'])

    def test_reply_to_an_earlier_turn_cannot_answer_a_later_one(self):
        # The agent answers the first question twice; the second copy must not
        # be accepted as the answer to the next question.
        seen = []

        def responder(request):
            seen.append(request['turnNonce'])
            if len(seen) == 1:
                return line(answer='第一答', turnNonce=request['turnNonce'])
            return line(answer='第一答', turnNonce=seen[0])

        agent = self.agent(responder=responder)
        self.assertEqual(self.ask(agent, text='第一问')['answer'], '第一答')
        with self.assertRaisesRegex(ValueError, 'no response'):
            self.ask(agent, text='第二问')
        self.assertEqual(dr.ACTIVE, {})

    def test_failed_turn_releases_the_active_entry(self):
        agent = self.agent()

        def truncated(request):
            agent.emit('{"answer":"半句"'.encode())
            agent.end()
            return b''

        agent.respond(truncated)
        with self.assertRaisesRegex(ValueError, 'no response'):
            self.ask(agent)
        self.assertEqual(dr.ACTIVE, {})
        self.assertTrue(agent.killed)

    def test_broken_pipe_is_reported_as_no_response(self):
        agent = self.agent()
        agent.stdin = FakeIn(error=BrokenPipeError())
        with self.assertRaisesRegex(ValueError, 'no response'):
            self.ask(agent)
        self.assertEqual(dr.ACTIVE, {})


class ModelRestart(unittest.TestCase):
    """A retry after a killed turn must not reuse a dead pipe, and must not
    spawn a second agent while a live one is still serving."""

    def setUp(self):
        self.previous = dr.PROCESS
        self.addCleanup(setattr, dr, 'PROCESS', self.previous)
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        model = Path(holder.name) / 'model.gguf'
        model.write_bytes(b'fixture')
        self.env = dict(NARRALENS_GGUF=str(model))

    def prepare(self):
        with patch.object(dr, 'model_env', return_value=dict(self.env)), \
                patch.object(dr.review_pressure, 'sample', return_value=None), \
                patch.object(dr.review_pressure, 'decision', return_value='ok'), \
                patch.object(dr.sp, 'Popen') as launch, \
                patch.object(dr.threading, 'Thread'):
            started = dr.prepare_model()
        return started, launch

    def test_live_agent_is_reused_and_never_respawned(self):
        agent = FakeAgent()
        self.addCleanup(agent.close)
        dr.PROCESS = agent
        started, launch = self.prepare()
        self.assertIs(started, False)
        launch.assert_not_called()
        self.assertIs(dr.PROCESS, agent)
        self.assertFalse(agent.stdin.closed)

    def test_dead_agent_is_replaced_with_a_fresh_pipe(self):
        agent = FakeAgent(alive=False)
        self.addCleanup(agent.close)
        dr.PROCESS = agent
        started, launch = self.prepare()
        self.assertIs(started, True)
        self.assertEqual(launch.call_count, 1)
        self.assertEqual(launch.call_args.args[0], ['node', 'agent.mjs'])
        self.assertEqual(launch.call_args.kwargs['cwd'], dr.HERE / 'director')
        self.assertTrue(agent.stdin.closed)
        self.assertTrue(agent.stdout.closed)
        self.assertIs(dr.PROCESS, launch.return_value)


class LocalTurn(unittest.TestCase):
    """A local turn that fails must change nothing and must never reach a
    public provider; a retry must commit exactly once."""

    def setUp(self):
        self.d = dict(id='t', mode='knowledge', brief='第一行\n第二行', plan=[], dialog=[],
                      history=[], revision='r0')
        self.x = dict(text='写三句大纲')
        self.public_calls = []

        def forbidden(*args, **kwargs):
            self.public_calls.append(args)
            raise AssertionError('a local turn must never reach a public provider')

        stub = types.ModuleType('public_director')
        stub.public_turn = forbidden
        modules = patch.dict(sys.modules, {'public_director': stub})
        modules.start()
        self.addCleanup(modules.stop)

    def turn(self, ask):
        with patch.object(dr, 'references', return_value=[]), \
                patch.object(dr, 'decisions', return_value=(set(), set())), \
                patch.object(dr, 'scoped_evidence', return_value='scope'), \
                patch.object(dr, 'ask', side_effect=ask):
            return dr.chat(None, self.d, self.x)

    def test_failed_turn_changes_nothing_and_never_switches_provider(self):
        with self.assertRaisesRegex(ValueError, 'timeout'):
            self.turn(ValueError('timeout'))
        self.assertEqual(self.d['plan'], [])
        self.assertEqual(self.d['dialog'], [])
        self.assertEqual(self.d['history'], [])
        self.assertEqual(self.d['revision'], 'r0')
        self.assertEqual(self.public_calls, [])

    def test_retry_after_a_failure_commits_exactly_once(self):
        with self.assertRaisesRegex(ValueError, 'no response'):
            self.turn(ValueError('no response'))
        self.assertEqual(self.d['plan'], [])
        self.assertEqual(self.d['dialog'], [])
        result = self.turn(lambda *_: dict(answer='甲\n乙', model='m', grounding={}))
        self.assertEqual(result['message'], '本机模型')
        self.assertEqual([row['label'] for row in self.d['plan']], ['甲', '乙'])
        self.assertEqual(len(self.d['dialog']), 1)
        self.assertEqual(len(self.d['history']), 1)
        self.assertEqual(self.d['plan'][0]['evidence'], dr.evidence(self.d))
        self.assertEqual(self.public_calls, [])

    def test_grounding_fallback_never_reaches_the_plan(self):
        result = self.turn(lambda *_: dict(answer='甲\n乙', model='m', grounding=dict(fallback=True)))
        self.assertIn('未修改分镜', result['message'])
        self.assertEqual(self.d['plan'], [])
        self.assertEqual(self.d['history'], [])
        self.assertEqual(len(self.d['dialog']), 1)

    def test_draft_from_turn_refuses_a_fallback_turn(self):
        self.d['dialog'] = [dict(user='写三句大纲', answer='甲\n乙',
                                  engine=dict(model='m', grounding=dict(fallback=True)),
                                  plan=[dict(id='idea0', label='甲', start=0, end=4, mute=True,
                                             evidence=dr.evidence(self.d))])]
        with self.assertRaisesRegex(ValueError, 'stale'):
            dr.draft_from_turn(None, self.d, self.x, 1)
        self.assertEqual(self.d['plan'], [])

    def test_draft_from_turn_refuses_a_turn_without_a_model_or_a_plan(self):
        self.d['dialog'] = [dict(user='写三句大纲', answer='甲\n乙', engine=dict(model='m'))]
        with self.assertRaisesRegex(ValueError, 'stale'):
            dr.draft_from_turn(None, self.d, self.x, 1)
        self.assertEqual(self.d['plan'], [])


class PublicRetry(unittest.TestCase):
    def setUp(self):
        self.x = dict(text='建议', publicPrompt='建议', approvedPublic=True, provider='minimax',
                      requestId='test-request-0001', refs=[], anchor=None)
        self.d = dict(id='t', brief='PRIVATE', dialog=[], plan=[])
        self.active = {}

    def test_timeout_keeps_the_project_untouched_and_a_retry_commits_once(self):
        raw = line(delta='答') + json.dumps(dict(done=True, model='demo')).encode()
        with patch.object(pd.subprocess, 'check_output', return_value='bridge'), \
                patch.object(pd.subprocess, 'Popen') as launch:
            proc = launch.return_value
            proc.returncode = 0
            proc.communicate.side_effect = subprocess.TimeoutExpired('powershell.exe', 60)
            with self.assertRaisesRegex(ValueError, 'provider timeout'):
                pd.public_turn(self.d, self.x, self.active)
            self.assertEqual(self.d['dialog'], [])
            self.assertEqual(self.active, {})
            proc.kill.assert_called_once()
            proc.communicate.side_effect = None
            proc.communicate.return_value = (raw, None)
            pd.public_turn(self.d, self.x, self.active)
            calls = launch.call_count
            pd.public_turn(self.d, self.x, self.active)
            self.assertEqual(launch.call_count, calls)
            self.assertEqual([turn['answer'] for turn in self.d['dialog']], ['答'])

    def test_public_turn_never_calls_the_local_model(self):
        with patch.object(dr, 'ask', side_effect=AssertionError('local model used')) as local, \
                patch.object(pd, 'ask_public', return_value=dict(answer='答', provider='minimax', model='demo')):
            dr.propose(None, self.d, self.x)
        local.assert_not_called()
        self.assertEqual(len(self.d['dialog']), 1)
        self.assertEqual(self.d['dialog'][0]['engine']['provider'], 'minimax')

    def test_codex_provider_never_launches_the_windows_bridge(self):
        with patch.object(pd.subprocess, 'Popen') as launch, \
                patch.object(pd.subprocess, 'check_output') as wslpath, \
                patch('codex_session.ask',
                      return_value=dict(answer='答', provider='codex', model='Codex')) as attended:
            pd.public_turn(self.d, dict(self.x, provider='codex'), self.active)
        launch.assert_not_called()
        wslpath.assert_not_called()
        self.assertEqual(attended.call_count, 1)
        self.assertEqual(self.d['dialog'][0]['engine']['provider'], 'codex')

    def test_bridge_is_refused_for_the_codex_provider(self):
        with self.assertRaisesRegex(ValueError, 'codex unavailable'):
            pd.ask_public(dict(provider='codex'), {}, 'key')


class FakeConn:
    """A scripted socket double. No filesystem socket and no real connection."""

    def __init__(self, script=None, send_error=None):
        self.script = script
        self.send_error = send_error
        self.sent = []
        self.timeout = None
        self.path = None

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def settimeout(self, value):
        self.timeout = value

    def connect(self, path):
        self.path = path

    def sendall(self, data):
        if self.send_error is not None:
            raise self.send_error
        self.sent.append(data)

    def recv(self, size):
        if self.script is None:
            return b''
        return self.script(self)


def reply_to(conn, **fields):
    """A reply that echoes the nonce this connection actually sent."""
    sent = json.loads(conn.sent[0])
    return json.dumps(dict(fields, nonce=sent['nonce']), ensure_ascii=False).encode() + b'\n'


class CodexClient(unittest.TestCase):
    def ask(self, conn, active=None):
        active = {} if active is None else active
        socket_double = types.SimpleNamespace(
            socket=lambda *args, **kwargs: conn,
            AF_UNIX=relay.socket.AF_UNIX,
            SHUT_RDWR=relay.socket.SHUT_RDWR)
        with patch.object(relay, 'socket', socket_double), \
                patch.object(relay, 'endpoint', return_value='/tmp/narralens-test.sock'):
            return relay.ask(dict(prompt='公开'), active, 'key')

    def test_valid_reply_is_returned_over_the_attended_transport(self):
        conn = FakeConn(script=lambda c: reply_to(c, answer='答'))
        active = {}
        result = self.ask(conn, active)
        self.assertEqual(result['answer'], '答')
        self.assertEqual(result['provider'], 'codex')
        self.assertEqual(result['transport'], 'attended')
        self.assertEqual(conn.timeout, 150)
        self.assertEqual(active, {})
        sent = json.loads(conn.sent[0])
        self.assertEqual(sent['prompt'], '公开')
        self.assertTrue(sent['nonce'])
        self.assertTrue(sent['scope'])

    def test_nonce_mismatch_is_refused(self):
        conn = FakeConn(script=lambda c: line(nonce='0000', answer='答'))
        active = {}
        with self.assertRaisesRegex(ValueError, 'codex unavailable'):
            self.ask(conn, active)
        self.assertEqual(active, {})

    def test_truncated_reply_is_refused(self):
        chunks = ['{"nonce":"x","answer":"半'.encode(), b'']
        conn = FakeConn(script=lambda c: chunks.pop(0) if chunks else b'')
        with self.assertRaisesRegex(ValueError, 'codex unavailable'):
            self.ask(conn)

    def test_answer_must_be_a_bounded_string(self):
        for fields in (dict(answer=''), dict(answer='   '), dict(answer=123), dict(answer=None),
                       dict(answer='x' * 4001), dict()):
            conn = FakeConn(script=lambda c, fields=fields: reply_to(c, **fields))
            with self.assertRaisesRegex(ValueError, 'codex unavailable'):
                self.ask(conn)


class CodexRelay(unittest.TestCase):
    """A damaged turn must be rejected without taking the attended relay down."""

    def serve(self, conn, stdin_line, bound=None):
        with patch('sys.stdin') as stream, patch('builtins.print'), \
                patch('select.select', return_value=([stream], [], [])):
            stream.readline.return_value = stdin_line
            return relay.serve_turn(conn, bound)

    def test_malformed_client_line_is_rejected_without_crashing(self):
        conn = FakeConn(script=lambda c: '{"prompt":"公开"\n'.encode())
        self.assertIsNone(self.serve(conn, '"回答"\n'))

    def test_request_without_scope_or_nonce_is_rejected(self):
        conn = FakeConn(script=lambda c: '{"prompt":"公开"}\n'.encode())
        self.assertIsNone(self.serve(conn, '"回答"\n'))

    def test_request_with_a_blank_scope_is_rejected(self):
        conn = FakeConn(script=lambda c: line(prompt='公开', scope='', nonce='n1'))
        self.assertIsNone(self.serve(conn, '"回答"\n'))

    def test_operator_half_line_is_rejected_without_crashing(self):
        conn = FakeConn(script=lambda c: line(prompt='公开', scope='a', nonce='n1'))
        self.assertIsNone(self.serve(conn, '{"answer": "半'))

    def test_client_that_vanishes_before_the_answer_does_not_crash_the_relay(self):
        conn = FakeConn(script=lambda c: line(prompt='公开', scope='a', nonce='n1'),
                        send_error=BrokenPipeError())
        self.assertIsNone(self.serve(conn, '"回答"\n'))

    def test_valid_turn_still_binds_the_session_and_answers(self):
        conn = FakeConn(script=lambda c: line(prompt='公开', scope='a', nonce='n1'))
        self.assertEqual(self.serve(conn, '"回答"\n'), 'a')
        self.assertEqual(json.loads(conn.sent[0]), dict(nonce='n1', answer='回答'))


if __name__ == '__main__':
    unittest.main()
