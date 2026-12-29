const os = require('node:os');
const { spawn } = require('node:child_process');
const systems = require('./systems');

const CHECK_PY = `import json, sys
src = sys.stdin.buffer.read().decode("utf-8", "replace")
if sys.argv[1] == "python":
    import ast
    try:
        ast.parse(src)
    except SyntaxError as e:
        print(json.dumps([e.lineno, e.offset, e.end_lineno, e.end_offset, e.msg]))
else:
    try:
        import yaml
    except ImportError:
        sys.exit(3)
    try:
        for _ in yaml.compose_all(src, Loader=yaml.SafeLoader):
            pass
    except yaml.MarkedYAMLError as e:
        m = e.problem_mark or e.context_mark
        print(json.dumps([m.line + 1 if m else 1, m.column + 1 if m else 1, None, None, e.problem or e.context]))
`;
function piped(file, args, text, env) {
  return new Promise((resolve) => {
    const p = spawn(file, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...systems.systemVars(), ...env }, cwd: os.tmpdir() }), out = [], err = [];
    const stop = setTimeout(() => p.kill('SIGKILL'), 2000);
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', () => { clearTimeout(stop); resolve(null); });
    p.on('close', (code, signal) => { clearTimeout(stop); resolve(signal ? null : { code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }); });
    p.stdin.on('error', () => {});
    p.stdin.end(text);
  });
}
async function pyCheck(python, kind, text) {
  const r = await piped(python, ['-I', '-c', CHECK_PY, kind], text, { PATH: process.env.PATH });
  if (r?.code === 3) return { markers: [], skipped: 'YAML is not checked: the app\'s python has no PyYAML.' };
  try {
    const [line, col, endLine, endCol, message] = JSON.parse(r.out);
    return { markers: [{ line, col, endLine, endCol, message, source: kind }] };
  } catch { return { markers: [] }; }
}
function v8Error(err) {
  const at = /^\[stdin\]:(\d+)\n.*\n( *)(\^*)/m.exec(err), said = /^SyntaxError: (.*)$/m.exec(err);
  return at && said && { line: +at[1], col: at[2].length + 1, endLine: +at[1], endCol: at[3] ? at[2].length + 1 + at[3].length : null, message: said[1], source: 'javascript' };
}

module.exports = (python) => ({
  python: (text) => pyCheck(python, 'python', text),
  yaml: (text) => pyCheck(python, 'yaml', text),
  shell: async (text) => {
    const bash = systems.bashProgram();
    if (!bash) return { markers: [], skipped: 'Shell files are not checked: Git for Windows is not installed.' };
    const r = await piped(bash, ['--norc', '--noprofile', '-n'], text, { PATH: process.env.PATH, LC_ALL: 'C' });
    const m = /^(?:\S.*?)?bash(?:\.exe)?: line (\d+): (.*)$/m.exec(r?.err || '');
    if (!m) return { markers: [] };
    const opened = / command on line (\d+)$/.exec(m[2]);
    return { markers: [{ line: +(opened?.[1] || m[1]), message: m[2], source: 'bash -n' }] };
  },
  javascript: async (text) => {
    const errs = [];
    for (const type of ['module', 'commonjs']) {
      const r = await piped(process.execPath, ['--check', `--input-type=${type}`], text, { ELECTRON_RUN_AS_NODE: '1' });
      if (!r || r.code === 0) return { markers: [] };
      errs.push(v8Error(systems.WINDOWS ? r.err.replaceAll('\r\n', '\n') : r.err));
    }
    const far = errs.filter(Boolean).sort((a, b) => b.line - a.line || b.col - a.col)[0];
    return { markers: far ? [far] : [] };
  },
});
