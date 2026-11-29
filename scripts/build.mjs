import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, cpSync } from 'node:fs';
import { join } from 'node:path';

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
function run(args) {
  execFileSync(npm, args, { stdio: 'inherit', shell: process.platform === 'win32' });
}

rmSync('dist/site', { recursive: true, force: true });
run(['run', 'build:angular']);

const angularOutput = 'dist/site/angular';
const browserOutput = join(angularOutput, 'browser');
if (existsSync(browserOutput)) {
  mkdirSync(angularOutput, { recursive: true });
  for (const entry of readdirSync(browserOutput)) {
    const source = join(browserOutput, entry);
    const destination = join(angularOutput, entry);
    rmSync(destination, { recursive: true, force: true });
    renameSync(source, destination);
  }
  rmSync(browserOutput, { recursive: true, force: true });
}

run(['run', 'build:mui']);
mkdirSync('dist/site', { recursive: true });
cpSync('site/index.html', 'dist/site/index.html');
cpSync('site/styles.css', 'dist/site/styles.css');
console.log('Built LocalVault chooser, Angular Material app, and MUI app in dist/site.');
