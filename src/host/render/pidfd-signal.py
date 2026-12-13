#!/usr/bin/env python3
"""Send one signal to one process this Host pinned, through a process descriptor.

Why this exists
---------------
A process number is not an identity. Between the moment a Host reads `/proc/<pid>/stat`
and the moment it calls `kill`, the process that number named may have ended and the
number may already belong to somebody else. Reading the identity again right before the
signal narrows that window; it does not close it, and a Host that only re-reads is still
sending to a NUMBER.

A process descriptor closes it. `pidfd_open` returns a handle to one specific process,
and `pidfd_send_signal` delivers to that handle and to nothing else - no later reuse of
the number can redirect it.

How the handle is proven to be the pinned process
-------------------------------------------------
The handle is opened FIRST and the identity is read SECOND:

    fd  = pidfd_open(pid)          # the handle now names SOME process
    now = start_ticks(/proc/pid)   # read after the open

If the number had already been recycled when the handle was opened, the handle names the
stranger and the read shows the stranger's start time - a mismatch, and nothing is sent.
If the pinned process was alive when the handle was opened, the handle names it, and any
recycling afterwards cannot move the handle: the send still goes to the pinned process,
or fails because that process is gone. A match therefore proves the handle is the pinned
process, and only then is anything sent.

Exit codes
----------
    0  the signal was delivered through the handle
    3  no such process (the handle could not be opened)
    4  refused: the identity read after the open is not the pinned one
    5  the signal could not be delivered
    6  this kernel does not offer process descriptors
    2  the arguments are not usable

Nothing else is signalled. There is no group form here on purpose.
"""

import ctypes
import ctypes.util
import os
import signal
import sys

EXIT_SENT = 0
EXIT_BAD_ARGUMENTS = 2
EXIT_NO_PROCESS = 3
EXIT_NOT_PINNED = 4
EXIT_NOT_DELIVERED = 5
EXIT_UNSUPPORTED = 6


def _start_ticks(pid):
    """Field 22 of /proc/<pid>/stat: the start time of that process, in clock ticks.

    The command name is parenthesised and may itself contain spaces and parentheses, so
    the fields are counted from the LAST closing parenthesis.
    """
    with open("/proc/%d/stat" % pid, "rb") as handle:
        raw = handle.read()
    end = raw.rfind(b")")
    if end < 0:
        raise ValueError("unreadable stat")
    fields = raw[end + 1:].split()
    # After the command name, field 3 is the state; field 22 is index 19 of the rest.
    if len(fields) < 20:
        raise ValueError("short stat")
    return int(fields[19])


def main(argv):
    if len(argv) != 4:
        sys.stderr.write("usage: pidfd-signal.py <pid> <start_ticks> <signal>\n")
        return EXIT_BAD_ARGUMENTS
    try:
        pid = int(argv[1])
        start_ticks = int(argv[2])
    except ValueError:
        sys.stderr.write("the pid and the pinned start time must be integers\n")
        return EXIT_BAD_ARGUMENTS
    if pid < 1 or start_ticks < 0:
        sys.stderr.write("the pid and the pinned start time must be positive\n")
        return EXIT_BAD_ARGUMENTS
    try:
        signum = int(getattr(signal, argv[3]))
    except (AttributeError, ValueError):
        try:
            signum = int(argv[3])
        except ValueError:
            sys.stderr.write("the signal must be a name or a number\n")
            return EXIT_BAD_ARGUMENTS

    libc_name = ctypes.util.find_library("c") or "libc.so.6"
    libc = ctypes.CDLL(libc_name, use_errno=True)
    if not hasattr(libc, "pidfd_open") or not hasattr(libc, "pidfd_send_signal"):
        sys.stderr.write("this kernel/libc does not offer process descriptors\n")
        return EXIT_UNSUPPORTED

    # 1. The handle is opened FIRST.
    fd = libc.pidfd_open(ctypes.c_int(pid), ctypes.c_uint(0))
    if fd < 0:
        errno = ctypes.get_errno()
        if errno == errno_ESRCH:
            return EXIT_NO_PROCESS
        sys.stderr.write("pidfd_open failed: %s\n" % os.strerror(errno))
        return EXIT_NO_PROCESS
    try:
        # 2. The identity is read SECOND, and only a match authorises the send.
        try:
            observed = _start_ticks(pid)
        except (OSError, ValueError):
            return EXIT_NO_PROCESS
        if observed != start_ticks:
            sys.stderr.write("the process behind this number is not the pinned one\n")
            return EXIT_NOT_PINNED
        # 3. The delivery goes through the handle, never through the number.
        info = ctypes.c_void_p(None)
        sent = libc.pidfd_send_signal(ctypes.c_int(fd), ctypes.c_int(signum), info, ctypes.c_uint(0))
        if sent != 0:
            sys.stderr.write("pidfd_send_signal failed: %s\n" % os.strerror(ctypes.get_errno()))
            return EXIT_NOT_DELIVERED
        return EXIT_SENT
    finally:
        os.close(fd)


errno_ESRCH = 3

if __name__ == "__main__":
    sys.exit(main(sys.argv))
