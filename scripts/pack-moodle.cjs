// The relay pins its own legacy campus-cli. Ship just the read-only Moodle adapter.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dependencies } = require('../package.json');
const destination = path.resolve(process.argv[2] || '.');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-moodle-'));
try {
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
    name: 'campus-moodle', version: '0.1.0', private: true, main: 'providers/moodle/index.js', types: 'providers/moodle/index.d.ts',
    dependencies: { undici: dependencies.undici, "ipaddr.js": dependencies["ipaddr.js"], parse5: dependencies.parse5, zod: dependencies.zod },
  }));
  for (const name of ['providers/moodle/index', 'providers/moodle/pages', 'providers/moodle/connection', 'providers/blackboard/universities', 'security/public-network']) {
    for (const suffix of ['.js', '.d.ts']) {
      const file = name + suffix;
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.copyFileSync(path.join(__dirname, '../dist', file), path.join(dir, file));
    }
  }
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', destination], { cwd: dir, stdio: 'inherit' });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
