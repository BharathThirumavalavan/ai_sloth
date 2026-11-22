#!/usr/bin/env python3
"""Runs one command on a terminal of its own and passes bytes both ways, so the window can show a real terminal:
standard input goes to the command, its screen comes out on standard output, and a line "<columns> <rows>" on file
descriptor 3 sets the terminal's size.   term.py <command> [arguments...]"""
import fcntl
import os
import pty
import select
import struct
import sys
import termios


def main(argv):
    if len(argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    pid, fd = pty.fork()
    if pid == 0:
        os.environ.setdefault("TERM", "xterm-256color")
        os.execvp(argv[1], argv[1:])
    watch, sizes, size_fd = [fd, 0], b"", None
    if fd != 3:  # with no size pipe given, the terminal itself may have taken number 3
        try:
            os.fstat(3)
            watch.append(3)
            size_fd = 3
        except OSError:
            pass
    while True:
        ready, _, _ = select.select(watch, [], [])
        try:
            if fd in ready:
                data = os.read(fd, 65536)
                if not data:
                    break
                os.write(1, data)
            if 0 in ready:
                data = os.read(0, 65536)
                if not data:
                    break  # the window closed: the command's terminal goes with it
                os.write(fd, data)
            if size_fd in ready:
                data = os.read(size_fd, 4096)
                if not data:
                    watch.remove(size_fd)
                    size_fd = None
                sizes += data
                *lines, sizes = sizes.split(b"\n")
                for line in lines[-1:]:
                    cols, rows = (int(x) for x in line.split())
                    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", max(2, rows), max(2, cols), 0, 0))
        except (OSError, ValueError):
            break
    try:
        os.kill(pid, 15)
    except OSError:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
