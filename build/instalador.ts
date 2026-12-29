/** Gera release/Bancada-Instalador.exe: o Node com o servidor, a interface e a janela do programa embutidos. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';
import { build } from 'vite';
import pkg from '../package.json' with { type: 'json' };

if (process.platform !== 'win32') throw new Error('O instalador só pode ser gerado no Windows.');
const temp = 'release/temp';
const output = 'release/Bancada-Instalador.exe';
rmSync(temp, { recursive: true, force: true });
mkdirSync(temp, { recursive: true });

// 1. Servidor em um arquivo só, com as bibliotecas.
await build({
  configFile: false, logLevel: 'warn', publicDir: false, ssr: { noExternal: true },
  build: { ssr: 'server/index.ts', outDir: temp, target: 'node24', rollupOptions: { output: { format: 'cjs', entryFileNames: 'server.cjs', codeSplitting: false } } },
});

// 2. Node com ícone, nome e sem janela de texto.
const exe = NtExecutable.from(readFileSync(process.execPath), { ignoreCert: true });
exe.newHeader.optionalHeader.subsystem = 2; // 2 = programa com janelas, 3 = console
const resources = NtExecutableResource.from(exe);
const lang = 1046; // português do Brasil
const icons = Data.IconFile.from(readFileSync('build/icone.ico')).icons.map((i) => i.data);
for (const group of Resource.IconGroupEntry.fromEntries(resources.entries)) resources.removeResourceEntry(14, group.id);
Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, lang, icons);
resources.entries = resources.entries.filter((entry) => entry.type !== 16); // informações de versão do Node
const info = Resource.VersionInfo.createEmpty();
info.lang = lang;
const [major = 0, minor = 0, patch = 0] = pkg.version.split('.').map(Number);
info.setFileVersion(major, minor, patch, 0, lang);
info.setProductVersion(major, minor, patch, 0, lang);
info.setStringValues({ lang, codepage: 1200 }, {
  ProductName: 'Bancada', FileDescription: 'Bancada - Servidor e instalador', CompanyName: 'Bancada', OriginalFilename: 'servidor.exe', InternalName: 'servidor',
});
info.outputToResourceEntries(resources.entries);
resources.outputResource(exe);
writeFileSync(join(temp, 'base.exe'), Buffer.from(exe.generate()));

// 3. Janela do programa, com o compilador que já vem no Windows.
const webview = readdirSync('build/webview2').filter((f) => f.endsWith('.dll'));
writeFileSync(join(temp, 'versao.cs'), `using System.Reflection;
[assembly: AssemblyTitle("Bancada - Ordens de servi\\u00e7o")] [assembly: AssemblyProduct("Bancada")] [assembly: AssemblyCompany("Bancada")]
[assembly: AssemblyVersion("${pkg.version}.0")] [assembly: AssemblyFileVersion("${pkg.version}.0")]`);
execFileSync(join(process.env.SystemRoot!, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), [
  '/nologo', '/target:winexe', '/platform:x64', '/optimize', '/warnaserror', '/codepage:65001', '/win32icon:build\\icone.ico', '/win32manifest:build\\programa\\app.manifest',
  ...webview.filter((f) => f.startsWith('Microsoft')).map((f) => `/reference:build\\webview2\\${f}`), '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
  `/out:${temp.replace('/', '\\')}\\Bancada.exe`, 'build\\programa\\Bancada.cs', `${temp.replace('/', '\\')}\\versao.cs`,
], { stdio: 'inherit' });

// 4. Junta tudo.
const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) => f.isFile())
  .map((f) => join(f.parentPath, f.name).replaceAll('\\', '/'));
writeFileSync(join(temp, 'sea.json'), JSON.stringify({
  main: `${temp}/server.cjs`, executable: `${temp}/base.exe`, output,
  disableExperimentalSEAWarning: true, execArgvExtension: 'none',
  assets: Object.fromEntries([...files.map((f) => [f.slice('dist/'.length), f]),
    ['programa/Bancada.exe', `${temp}/Bancada.exe`], ...webview.map((f) => [`programa/${f}`, `build/webview2/${f}`])]),
}));
execFileSync(process.execPath, ['--build-sea', `${temp}/sea.json`], { stdio: 'inherit' });
rmSync(temp, { recursive: true, force: true });
console.log(`Pronto: ${output}`);
