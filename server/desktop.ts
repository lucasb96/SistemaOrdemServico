/**
 * Programa instalado no Windows: instalação, atalhos e desinstalação.
 * Bancada.exe é a janela (build/programa/Bancada.cs) e servidor.exe é este código. O instalador é o próprio servidor.exe, que leva a janela dentro.
 */
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getAssetKeys, getRawAsset, isSea } from 'node:sea';
import type { Context } from 'hono';
import pkg from '../package.json' with { type: 'json' };

export const packaged = isSea();
const local = process.env.LOCALAPPDATA ?? '';
const installDir = join(local, 'Programs', 'Bancada');
const installedExe = join(installDir, 'Bancada.exe');
const installedServer = join(installDir, 'servidor.exe');
const WINDOW = 'programa/';
/** Fora da pasta do programa, para atualizar ou desinstalar sem tocar nos dados. */
export const dataDir = packaged ? join(local, 'Bancada') : 'data';
/** Junto do programa. Desinstalar não apaga esta pasta. */
export const installedBackups = join(installDir, 'backups');
export const isInstalled = () => process.execPath.toLowerCase() === installedServer.toLowerCase();
export const openProgram = () => spawn(installedExe, [], { cwd: installDir, detached: true, stdio: 'ignore' }).unref();

const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', woff2: 'font/woff2' };
/** Entrega a interface que vai embutida no executável. */
export function embeddedFiles() {
  const keys = new Set(getAssetKeys().filter((key) => !key.startsWith(WINDOW)));
  return (c: Context) => {
    const path = c.req.path.slice(1);
    const key = keys.has(path) ? path : 'index.html';
    return c.body(getRawAsset(key) as ArrayBuffer, 200, {
      'Content-Type': TYPES[key.split('.').at(-1)!] ?? 'application/octet-stream',
      'Cache-Control': key.startsWith('assets/') ? 'max-age=31536000, immutable' : 'no-cache',
    });
  };
}

/** O programa instalado não tem janela de texto, então as mensagens vão para um arquivo. */
export function logToFile() {
  mkdirSync(dataDir, { recursive: true });
  const file = join(dataDir, 'bancada.log');
  if (existsSync(file) && statSync(file).size > 1_000_000) renameSync(file, `${file}.anterior`);
  const write = (...parts: unknown[]) =>
    appendFileSync(file, `${new Date().toISOString()} ${parts.map((p) => (p instanceof Error ? p.stack : String(p))).join(' ')}\n`);
  console.log = write;
  console.error = write;
}

// Os valores vão por variáveis de ambiente, e não dentro do script, para caminhos com aspas ou acentos não quebrarem nada.
const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const psArgs = (script: string) => ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${script}`];
function powershell(script: string, env: Record<string, string>) {
  const result = spawnSync(POWERSHELL, psArgs(script), { env: { ...process.env, ...env }, windowsHide: true, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || String(result.error));
  return result.stdout.trim();
}
function dialog(text: string, buttons: 'OK' | 'YesNo' = 'OK') {
  if (process.argv.includes('--silencioso')) { console.log(text); return true; }
  return powershell(`Add-Type -AssemblyName System.Windows.Forms;
    [System.Windows.Forms.MessageBox]::Show((New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }), $env:B_TEXT, 'Bancada', $env:B_BUTTONS, 'Information')`,
  { B_TEXT: text, B_BUTTONS: buttons }) !== 'No';
}
export const showMessage = (text: string) => { dialog(text); };

const SHORTCUTS = "@([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) | ForEach-Object { Join-Path $_ 'Bancada.lnk' }";
const REGISTRY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Bancada';

const windowFiles = () => getAssetKeys().filter((key) => key.startsWith(WINDOW));

export function install(running: boolean) {
  const updating = existsSync(installedExe);
  if (!dialog(updating ? `Atualizar o Bancada para a versão ${pkg.version}? Os dados da loja são mantidos.` : 'Instalar o Bancada neste computador?', 'YesNo')) return;
  const busy = 'O Bancada está aberto. Feche a janela dele e abra o instalador de novo.';
  if (running) return showMessage(busy);
  mkdirSync(installDir, { recursive: true });
  const parts = windowFiles();
  const targets = [installedServer, ...parts.map((key) => join(installDir, key.slice(WINDOW.length)))];
  try {
    copyFileSync(process.execPath, `${installedServer}.novo`);
    for (const [i, key] of parts.entries()) writeFileSync(`${targets[i + 1]!}.novo`, Buffer.from(getRawAsset(key) as ArrayBuffer));
    for (const target of targets) renameSync(`${target}.novo`, target);
  } catch (error) {
    console.error('Falha ao copiar o programa:', error);
    for (const target of targets) rmSync(`${target}.novo`, { force: true });
    return showMessage(['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '') ? busy : `Não foi possível instalar: ${(error as Error).message}`);
  }
  // Até a versão 0.2 a janela era do Edge, com um perfil só do Bancada nesta pasta.
  try { rmSync(join(dataDir, 'janela'), { recursive: true, force: true }); } catch { /* sobra só espaço ocupado */ }
  powershell(`$shell = New-Object -ComObject WScript.Shell
    ${SHORTCUTS} | ForEach-Object {
      $link = $shell.CreateShortcut($_); $link.TargetPath = $env:B_EXE; $link.WorkingDirectory = $env:B_DIR
      $link.Description = 'Ordens de servico'; $link.Save()
    }
    New-Item -Path '${REGISTRY}' -Force | Out-Null
    $values = @{ DisplayName = 'Bancada'; DisplayVersion = $env:B_VERSION; Publisher = 'Bancada'; DisplayIcon = $env:B_EXE; InstallLocation = $env:B_DIR
      UninstallString = '"' + $env:B_SERVER + '" --desinstalar' }
    $values.GetEnumerator() | ForEach-Object { Set-ItemProperty -Path '${REGISTRY}' -Name $_.Key -Value $_.Value }
    @{ NoModify = 1; NoRepair = 1; EstimatedSize = [int]((Get-ChildItem -LiteralPath $env:B_DIR -File | Measure-Object Length -Sum).Sum / 1KB) }.GetEnumerator() |
      ForEach-Object { Set-ItemProperty -Path '${REGISTRY}' -Name $_.Key -Value $_.Value -Type DWord }`,
  { B_EXE: installedExe, B_SERVER: installedServer, B_DIR: installDir, B_VERSION: pkg.version });
  openProgram();
}

export function uninstall(running: boolean) {
  if (running) return showMessage('O Bancada está aberto. Feche a janela dele e tente de novo.');
  if (!dialog(`Desinstalar o Bancada? As ordens e as fotos continuam em ${dataDir}, e os backups em ${installedBackups}.`, 'YesNo')) return;
  // Um executável não apaga a si mesmo: o script espera este processo terminar.
  // Precisa nascer do Start-Process, porque o Windows encerra os filhos diretos junto com o programa.
  powershell(`Start-Process -FilePath $env:B_POWERSHELL -WindowStyle Hidden -ArgumentList '-NoProfile -NonInteractive -Command "& ([scriptblock]::Create($env:B_SCRIPT))"'`, {
    B_POWERSHELL: POWERSHELL, B_DIR: installDir,
    B_FILES: ['servidor.exe', ...windowFiles().map((key) => key.slice(WINDOW.length))].join('|'),
    B_SCRIPT: `Wait-Process -Id ${process.pid} -Timeout 30 -ErrorAction SilentlyContinue
      ${SHORTCUTS} | Where-Object { Test-Path -LiteralPath $_ } | ForEach-Object { Remove-Item -LiteralPath $_ }
      Remove-Item -Path '${REGISTRY}' -ErrorAction SilentlyContinue
      $env:B_FILES.Split('|') | ForEach-Object { Remove-Item -LiteralPath (Join-Path $env:B_DIR $_) -ErrorAction SilentlyContinue }
      if (-not (Get-ChildItem -LiteralPath $env:B_DIR -Force)) { Remove-Item -LiteralPath $env:B_DIR }`,
  });
}
