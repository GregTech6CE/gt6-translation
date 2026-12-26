/**
 * `extract` 命令组：无头提取 GregTech 6（1.7.10）纯净英文 `GregTech.lang` 语料。
 *
 * 复用 `tools/gt6-lang-extractor/java/gt6langdumper/GT6LangDumperMod.java`，在纯无头 Forge 1.7.10
 * Dedicated Server（`-Djava.awt.headless=true` + `nogui`）中加载目标 GT6 JAR，于 `FMLLoadCompleteEvent`
 * 精确落盘并退出。所有缓存、服务端运行目录与临时编译产物均落在 `.cache/gt6-extractor/`，不入库。
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join, relative, resolve, sep } from 'node:path';
import { parseLegacyLang } from '@gt6tg/core';
import { legacyRoot, pathExists, repoRelative, resolveInsideRepo } from '../paths';

const OFFICIAL_SERVER_URL =
  'https://launcher.mojang.com/v1/objects/952438ac4e01b4d115c5fc38f891710c4941df29/server.jar';
const OFFICIAL_SERVER_SHA1 = '952438ac4e01b4d115c5fc38f891710c4941df29';

const FORGE_COORD = 'net.minecraftforge:forge:1.7.10-10.13.4.1614-1.7.10';
const DUMPER_SOURCE_REL = 'tools/gt6-lang-extractor/java/gt6langdumper/GT6LangDumperMod.java';
const CACHE_ROOT_REL = '.cache/gt6-extractor';
const DEFAULT_OUT_REL = 'packages/node/dist/gt6-extract/en/GregTech.lang';

export interface ServerLibrarySpec {
  coordinate: string;
  urls: readonly string[];
}

const MOJANG_LIBS = 'https://libraries.minecraft.net/';
const FORGE_MAVEN = 'https://maven.minecraftforge.net/';
const MAVEN_CENTRAL = 'https://repo1.maven.org/maven2/';

function mavenRelPath(coordinate: string): string {
  const parts = coordinate.split(':');
  const group = parts[0]!;
  const artifact = parts[1]!;
  const version = parts[2]!;
  const classifier = parts[3] ? `-${parts[3]}` : '';
  return `${group.replaceAll('.', '/')}/${artifact}/${version}/${artifact}-${version}${classifier}.jar`;
}

/** 构造一条服务端依赖描述（支持多仓库镜像回退）。 */
export function makeLibrarySpec(coordinate: string, repos: readonly string[]): ServerLibrarySpec {
  const rel = mavenRelPath(coordinate);
  return {
    coordinate,
    urls: repos.map((base) => `${base}${rel}`),
  };
}

/** Forge 1.7.10-10.13.4.1614 无头服务端最小依赖集（已排除客户端专用 LWJGL/音频/Twitch 库）。 */
export const FORGE_1_7_10_SERVER_LIBS: readonly ServerLibrarySpec[] = [
  makeLibrarySpec('com.mojang:netty:1.8.8', [MOJANG_LIBS]),
  makeLibrarySpec('org.apache.commons:commons-compress:1.8.1', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('org.apache.httpcomponents:httpclient:4.3.3', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('commons-logging:commons-logging:1.1.3', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('org.apache.httpcomponents:httpcore:4.3.2', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('java3d:vecmath:1.3.1', [MOJANG_LIBS]),
  makeLibrarySpec('net.sf.trove4j:trove4j:3.0.3', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('com.ibm.icu:icu4j-core-mojang:51.2', [MOJANG_LIBS]),
  makeLibrarySpec('net.sf.jopt-simple:jopt-simple:4.5', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('io.netty:netty-all:4.0.10.Final', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('com.google.guava:guava:17.0', [MAVEN_CENTRAL, MOJANG_LIBS]),
  makeLibrarySpec('org.apache.commons:commons-lang3:3.3.2', [MAVEN_CENTRAL, MOJANG_LIBS]),
  makeLibrarySpec('commons-io:commons-io:2.4', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('commons-codec:commons-codec:1.9', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('net.java.jutils:jutils:1.0.0', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('com.google.code.gson:gson:2.2.4', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('com.mojang:authlib:1.5.21', [MOJANG_LIBS]),
  makeLibrarySpec('org.apache.logging.log4j:log4j-api:2.0-beta9', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec('org.apache.logging.log4j:log4j-core:2.0-beta9', [MOJANG_LIBS, MAVEN_CENTRAL]),
  makeLibrarySpec(FORGE_COORD, [FORGE_MAVEN]),
  makeLibrarySpec('net.minecraft:launchwrapper:1.12', [MOJANG_LIBS, FORGE_MAVEN]),
  makeLibrarySpec('org.ow2.asm:asm-all:5.0.3', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('com.typesafe.akka:akka-actor_2.11:2.3.3', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('com.typesafe:config:1.2.1', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang:scala-actors-migration_2.11:1.1.0', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang:scala-compiler:2.11.1', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang.plugins:scala-continuations-library_2.11:1.0.2', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang.plugins:scala-continuations-plugin_2.11.1:1.0.2', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang:scala-library:2.11.1', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang:scala-parser-combinators_2.11:1.0.1', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang:scala-reflect:2.11.1', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang:scala-swing_2.11:1.0.1', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('org.scala-lang:scala-xml_2.11:1.0.2', [FORGE_MAVEN, MAVEN_CENTRAL]),
  makeLibrarySpec('lzma:lzma:0.0.1', [MOJANG_LIBS, FORGE_MAVEN]),
];

export interface ExtractGt6Options {
  jarPath: string;
  outPath: string;
  manifestPath?: string;
  mcDir?: string;
  java8Path?: string;
  javacPath?: string;
  expandOres: boolean;
  timeoutMs: number;
}

export interface DumperSummary {
  total: number;
  materials: number;
  prefixes: number;
  expandedOrePrefixes: number;
  expandedOreKeys: number;
  file: string;
}

export interface ExtractManifest {
  gt6Version: string;
  jarName: string;
  jarSha256: string;
  expandOres: boolean;
  totalKeys: number;
  materials: number;
  prefixes: number;
  expandedOrePrefixes: number;
  expandedOreKeys: number;
  extractedAt: string;
}

function readOption(args: readonly string[], name: string): string | undefined {
  const prefix = `${name}=`;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === name) return args[index + 1];
    if (arg.startsWith(prefix)) return arg.slice(prefix.length);
  }
  return undefined;
}

function isInsideDir(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !relative(parent, child).startsWith('/'));
}

/** 校验提取产物写盘路径：严禁写入只读的 `packages/legacy`。 */
export function assertExtractOutputWritable(targetPath: string): void {
  const absolute = resolve(targetPath);
  if (isInsideDir(legacyRoot, absolute)) {
    throw new Error(`禁止将提取产物写入只读目录 packages/legacy：${repoRelative(absolute)}`);
  }
}

/** 解析 `extract gt6` 命令行参数（路径相对调用方 `cwd`，默认输出到 `packages/node/dist/gt6-extract/en/GregTech.lang`）。 */
export function parseExtractGt6Args(args: readonly string[], cwd: string = process.cwd()): ExtractGt6Options {
  const jarOpt = readOption(args, '--jar');
  if (!jarOpt) {
    throw new Error('缺少必填参数 --jar <path/to/gregtech_1.7.10-*.jar>');
  }
  const outOpt = readOption(args, '--out');
  const manifestOpt = readOption(args, '--manifest');
  const mcDirOpt = readOption(args, '--mc-dir');
  const java8Opt = readOption(args, '--java8');
  const javacOpt = readOption(args, '--javac');
  const timeoutOpt = readOption(args, '--timeout');

  const outPath = outOpt ? resolve(cwd, outOpt) : resolveInsideRepo(DEFAULT_OUT_REL);
  assertExtractOutputWritable(outPath);

  const manifestPath = manifestOpt ? resolve(cwd, manifestOpt) : undefined;
  if (manifestPath !== undefined) {
    assertExtractOutputWritable(manifestPath);
  }

  const timeoutSec = timeoutOpt ? Number.parseInt(timeoutOpt, 10) : 120;
  if (!Number.isFinite(timeoutSec) || timeoutSec < 15) {
    throw new Error(`无效的 --timeout 值：${timeoutOpt}`);
  }

  return {
    jarPath: resolve(cwd, jarOpt),
    outPath,
    ...(manifestPath !== undefined ? { manifestPath } : {}),
    ...(mcDirOpt !== undefined ? { mcDir: resolve(cwd, mcDirOpt) } : {}),
    ...(java8Opt !== undefined ? { java8Path: resolve(cwd, java8Opt) } : {}),
    ...(javacOpt !== undefined ? { javacPath: resolve(cwd, javacOpt) } : {}),
    expandOres: !args.includes('--no-expand-ores'),
    timeoutMs: timeoutSec * 1000,
  };
}

/** 从 GT6 JAR 文件名推断版本号（如 `gregtech_1.7.10-6.17.07.jar` -> `6.17.07`）。 */
export function inferGt6VersionFromJarName(jarName: string): string {
  const stem = jarName.replace(/\.jar$/i, '');
  const match = stem.match(/6\.\d+\.\d+[a-z0-9._-]*/i);
  return match ? match[0] : 'unknown';
}

/** 从无头服务端 stdout 日志中解析 `[GT6LangDumper] SUCCESS ...` 汇总行。 */
export function parseDumperSummary(logText: string): DumperSummary | undefined {
  for (const line of logText.split(/\r?\n/)) {
    const marker = '[GT6LangDumper] SUCCESS ';
    const idx = line.indexOf(marker);
    if (idx < 0) continue;
    const body = line.slice(idx + marker.length);
    const match = body.match(
      /total=(\d+)\s+materials=(\d+)\s+prefixes=(\d+)\s+expandedOrePrefixes=(\d+)\s+expandedOreKeys=(\d+)\s+file=(.+)$/,
    );
    if (!match) continue;
    return {
      total: Number.parseInt(match[1]!, 10),
      materials: Number.parseInt(match[2]!, 10),
      prefixes: Number.parseInt(match[3]!, 10),
      expandedOrePrefixes: Number.parseInt(match[4]!, 10),
      expandedOreKeys: Number.parseInt(match[5]!, 10),
      file: match[6]!.trim(),
    };
  }
  return undefined;
}

/** 将 Maven 坐标转为标准相对仓库路径（POSIX 斜杠）。 */
export function mavenCoordinateToRelativePath(coordinate: string): string {
  return mavenRelPath(coordinate);
}

function defaultMinecraftDir(): string {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming');
    return join(appData, '.minecraft');
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'minecraft');
  }
  return join(homedir(), '.minecraft');
}

function exeName(base: string): string {
  return process.platform === 'win32' ? `${base}.exe` : base;
}

function scanJavaDirs(roots: readonly string[], dirFilter: (name: string) => boolean, binary: string): string[] {
  const found: string[] = [];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    try {
      for (const entry of readdirSync(root)) {
        if (!dirFilter(entry)) continue;
        const candidate = join(root, entry, 'bin', exeName(binary));
        if (existsSync(candidate)) found.push(candidate);
      }
    } catch {
      // 忽略无权限目录
    }
  }
  return found;
}

/** 自动探测本机 Java 8 可执行文件（优先 `--java8` > `JAVA8_HOME` > 常见安装目录）。 */
export function resolveJava8Binary(explicit?: string): string {
  if (explicit) {
    if (!existsSync(explicit)) throw new Error(`指定的 --java8 不存在：${explicit}`);
    return explicit;
  }
  if (process.env.JAVA8_HOME) {
    const fromEnv = join(process.env.JAVA8_HOME, 'bin', exeName('java'));
    if (existsSync(fromEnv)) return fromEnv;
  }
  const roots =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Java',
          'C:\\Program Files\\Eclipse Adoptium',
          'C:\\Program Files\\AdoptOpenJDK',
          join(homedir(), '.gradle', 'jdks'),
        ]
      : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines'];
  const candidates = scanJavaDirs(
    roots,
    (name) => /(?:^|[-_])(?:jre|jdk|java|temurin|zulu|corretto)?[-_]?1?\.?8(?:[._u-]|$)/i.test(name),
    'java',
  );
  if (candidates.length > 0) return candidates[0]!;
  throw new Error('未检测到 Java 8 运行时；请安装 Java 8 并通过 --java8 或 JAVA8_HOME 指定');
}

/** 自动探测本机 `javac`（优先 `--javac` > `JAVA_HOME` > 常见 JDK 目录 > PATH）。 */
export function resolveJavacBinary(explicit?: string): string {
  if (explicit) {
    if (!existsSync(explicit)) throw new Error(`指定的 --javac 不存在：${explicit}`);
    return explicit;
  }
  if (process.env.JAVA_HOME) {
    const fromEnv = join(process.env.JAVA_HOME, 'bin', exeName('javac'));
    if (existsSync(fromEnv)) return fromEnv;
  }
  const roots =
    process.platform === 'win32'
      ? ['C:\\Program Files\\Java', 'C:\\Program Files\\Eclipse Adoptium', join(homedir(), '.gradle', 'jdks')]
      : ['/usr/lib/jvm'];
  const candidates = scanJavaDirs(roots, () => true, 'javac');
  if (candidates.length > 0) return candidates[0]!;
  return exeName('javac');
}

async function shaFile(filePath: string, algorithm: 'sha1' | 'sha256'): Promise<string> {
  const buf = await readFile(filePath);
  return createHash(algorithm).update(buf).digest('hex');
}

async function downloadFile(url: string, dest: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} (${url})`);
  }
  const arrayBuf = await res.arrayBuffer();
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, Buffer.from(arrayBuf));
}

async function ensureOfficialServerJar(cacheDir: string): Promise<string> {
  const serverJar = join(cacheDir, 'server-cache', 'minecraft_server.1.7.10.jar');
  if (existsSync(serverJar)) {
    const got = await shaFile(serverJar, 'sha1');
    if (got === OFFICIAL_SERVER_SHA1) return serverJar;
  }
  console.log('[extract] 下载官方 minecraft_server.1.7.10.jar...');
  await downloadFile(OFFICIAL_SERVER_URL, serverJar);
  const got = await shaFile(serverJar, 'sha1');
  if (got !== OFFICIAL_SERVER_SHA1) {
    await rm(serverJar, { force: true });
    throw new Error(`minecraft_server.1.7.10.jar SHA-1 校验失败：期望 ${OFFICIAL_SERVER_SHA1}，实际 ${got}`);
  }
  return serverJar;
}

async function ensureServerLibraries(
  cacheDir: string,
  mcDir: string,
): Promise<{ classpath: string[]; forgeJar: string }> {
  const localLibsRoot = join(mcDir, 'libraries');
  const cacheLibsRoot = join(cacheDir, 'libraries');
  const classpath: string[] = [];
  let forgeJar: string | undefined;

  for (const spec of FORGE_1_7_10_SERVER_LIBS) {
    const rel = mavenRelPath(spec.coordinate);
    const localPath = join(localLibsRoot, rel);
    const cachedPath = join(cacheLibsRoot, rel);
    let resolved: string | undefined;
    if (existsSync(localPath)) {
      resolved = localPath;
    } else if (existsSync(cachedPath)) {
      resolved = cachedPath;
    } else {
      let lastError: unknown;
      for (const url of spec.urls) {
        try {
          console.log(`[extract] 下载依赖 ${spec.coordinate}...`);
          await downloadFile(url, cachedPath);
          resolved = cachedPath;
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!resolved) {
        throw new Error(`无法下载 Forge 1.7.10 依赖 ${spec.coordinate}：${String(lastError)}`);
      }
    }
    classpath.push(resolved);
    if (spec.coordinate === FORGE_COORD) {
      forgeJar = resolved;
    }
  }
  if (!forgeJar) {
    throw new Error(`未解析到 Forge 1.7.10 JAR：${FORGE_COORD}`);
  }
  return { classpath, forgeJar };
}

async function execChecked(
  binary: string,
  args: readonly string[],
  options: { cwd?: string; timeoutMs?: number } = {},
): Promise<{ code: number; output: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(binary, args, {
      cwd: options.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));

    let timedOut = false;
    const timer =
      options.timeoutMs !== undefined
        ? setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
          }, options.timeoutMs)
        : undefined;

    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      rejectPromise(err);
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      const output = Buffer.concat(chunks).toString('utf8');
      if (timedOut) {
        rejectPromise(new Error(`子进程超时（${options.timeoutMs} ms）：${binary}\n${output.slice(-2000)}`));
        return;
      }
      resolvePromise({ code: code ?? 1, output });
    });
  });
}

async function compileDumperMod(
  javacBinary: string,
  cacheDir: string,
  forgeJar: string,
  gt6Jar: string,
  serverClasspath: readonly string[],
): Promise<string> {
  const dumperSrc = resolveInsideRepo(DUMPER_SOURCE_REL);
  if (!(await pathExists(dumperSrc))) {
    throw new Error(`找不到导出小 Mod 源码：${dumperSrc}`);
  }

  const stubSrcDir = join(cacheDir, 'compile-stubs', 'net', 'minecraft', 'item');
  const stubFile = join(stubSrcDir, 'ItemStack.java');
  const stubClasses = join(cacheDir, 'compile-stub-classes');
  const dumperClasses = join(cacheDir, 'dumper-classes');
  const dumperJar = join(cacheDir, 'gt6-lang-dumper.jar');

  await rm(stubClasses, { recursive: true, force: true });
  await rm(dumperClasses, { recursive: true, force: true });
  await mkdir(stubSrcDir, { recursive: true });
  await mkdir(stubClasses, { recursive: true });
  await mkdir(dumperClasses, { recursive: true });

  await writeFile(stubFile, 'package net.minecraft.item; public class ItemStack {}\n', 'utf8');
  const stubRes = await execChecked(javacBinary, ['--release', '8', '-d', stubClasses, stubFile]);
  if (stubRes.code !== 0) {
    throw new Error(`编译 ItemStack stub 失败：\n${stubRes.output}`);
  }

  const compileCp = [forgeJar, gt6Jar, stubClasses, ...serverClasspath].join(delimiter);
  const modRes = await execChecked(javacBinary, [
    '--release',
    '8',
    '-encoding',
    'UTF-8',
    '-cp',
    compileCp,
    '-d',
    dumperClasses,
    dumperSrc,
  ]);
  if (modRes.code !== 0) {
    throw new Error(`编译 GT6LangDumperMod.java 失败：\n${modRes.output}`);
  }

  const jarBinary = join(dirname(javacBinary), exeName('jar'));
  const resolvedJarTool = existsSync(jarBinary) ? jarBinary : exeName('jar');
  const jarRes = await execChecked(resolvedJarTool, ['cf', dumperJar, '-C', dumperClasses, '.']);
  if (jarRes.code !== 0) {
    throw new Error(`打包 gt6-lang-dumper.jar 失败：\n${jarRes.output}`);
  }
  return dumperJar;
}

function printExtractUsage(): void {
  console.log(`用法：gt6tg extract gt6 --jar <path/to/gregtech.jar> [options]

选项：
  --jar <path>        必填，目标 GregTech 6（1.7.10）发行 JAR 路径
  --out <path>        输出 en/GregTech.lang 路径（默认 ${DEFAULT_OUT_REL}）
  --manifest <path>   可选，同时输出提取元数据 manifest.json
  --mc-dir <path>     本地 .minecraft 目录，用于优先复用 Forge/Minecraft 依赖库
  --java8 <path>      显式指定 Java 8 可执行文件路径（默认读 JAVA8_HOME 或自动探测）
  --javac <path>      显式指定 javac 路径（默认读 JAVA_HOME 或自动探测）
  --no-expand-ores    跳过被外部 Mod 门控的原生矿石母岩展开
  --timeout <sec>     无头服务端超时秒数（默认 120）`);
}

async function runExtractGt6(args: readonly string[]): Promise<number> {
  if (args.includes('--help') || args.includes('-h')) {
    printExtractUsage();
    return 0;
  }

  const opts = parseExtractGt6Args(args);
  if (!(await pathExists(opts.jarPath))) {
    console.error(`[extract] 找不到 GT6 JAR：${opts.jarPath}`);
    return 1;
  }

  const java8 = resolveJava8Binary(opts.java8Path);
  const javac = resolveJavacBinary(opts.javacPath);
  const mcDir = opts.mcDir ?? defaultMinecraftDir();
  const cacheDir = resolveInsideRepo(CACHE_ROOT_REL);
  await mkdir(cacheDir, { recursive: true });

  const serverJar = await ensureOfficialServerJar(cacheDir);
  const { classpath: libClasspath, forgeJar } = await ensureServerLibraries(cacheDir, mcDir);
  const serverClasspath = [...libClasspath, serverJar];

  console.log(`[extract] 编译 GT6LangDumperMod.java（javac: ${javac}）...`);
  const dumperJar = await compileDumperMod(javac, cacheDir, forgeJar, opts.jarPath, serverClasspath);

  const runDir = join(cacheDir, 'run');
  const modsDir = join(runDir, 'mods');
  const tempLangOut = join(cacheDir, 'GregTech.headless.lang');
  const logFile = join(cacheDir, 'headless-server.log');
  await rm(runDir, { recursive: true, force: true });
  await rm(tempLangOut, { force: true });
  await mkdir(modsDir, { recursive: true });

  await copyFile(opts.jarPath, join(modsDir, basename(opts.jarPath)));
  await copyFile(dumperJar, join(modsDir, basename(dumperJar)));
  await copyFile(serverJar, join(runDir, 'minecraft_server.1.7.10.jar'));
  await writeFile(join(runDir, 'eula.txt'), 'eula=true\n', 'utf8');

  console.log(`[extract] 启动无头 Forge 1.7.10 服务端（java8: ${java8}，expandOres: ${opts.expandOres}）...`);
  const started = performance.now();
  const res = await execChecked(
    java8,
    [
      '-Djava.awt.headless=true',
      '-Xmx2G',
      '-Xms512M',
      `-Dgt6.lang.out=${tempLangOut}`,
      `-Dgt6.lang.expandOres=${opts.expandOres ? 'true' : 'false'}`,
      '-cp',
      serverClasspath.join(delimiter),
      'net.minecraft.launchwrapper.Launch',
      '--tweakClass',
      'cpw.mods.fml.common.launcher.FMLServerTweaker',
      'nogui',
    ],
    { cwd: runDir, timeoutMs: opts.timeoutMs },
  );
  const elapsedSec = ((performance.now() - started) / 1000).toFixed(1);
  await writeFile(logFile, res.output, 'utf8');

  const summary = parseDumperSummary(res.output);
  if (res.code !== 0 || summary === undefined || !(await pathExists(tempLangOut))) {
    console.error(`[extract] 无头提取失败（exit=${res.code}，耗时 ${elapsedSec}s），日志：${logFile}`);
    console.error(res.output.split(/\r?\n/).slice(-30).join('\n'));
    return 1;
  }

  // 统一 LF 换行并通过 @gt6tg/core parseLegacyLang 校验零重复键
  const rawLang = await readFile(tempLangOut, 'utf8');
  const normalizedLang = rawLang.replace(/\r\n/g, '\n');
  const parsed = parseLegacyLang(normalizedLang);
  if (parsed.duplicates.length > 0) {
    console.error(`[extract] 导出语料存在重复键：${parsed.duplicates.length} 条`);
    return 1;
  }

  await mkdir(dirname(opts.outPath), { recursive: true });
  await writeFile(opts.outPath, normalizedLang, 'utf8');

  console.log(
    `[extract] 完成（${elapsedSec}s）：总键 ${parsed.map.size}（材料 ${summary.materials}、前缀 ${summary.prefixes}、` +
      `展开母岩前缀 ${summary.expandedOrePrefixes} / +${summary.expandedOreKeys} 键）→ ${opts.outPath}`,
  );

  if (opts.manifestPath !== undefined) {
    const jarName = basename(opts.jarPath);
    const manifest: ExtractManifest = {
      gt6Version: inferGt6VersionFromJarName(jarName),
      jarName,
      jarSha256: await shaFile(opts.jarPath, 'sha256'),
      expandOres: opts.expandOres,
      totalKeys: parsed.map.size,
      materials: summary.materials,
      prefixes: summary.prefixes,
      expandedOrePrefixes: summary.expandedOrePrefixes,
      expandedOreKeys: summary.expandedOreKeys,
      extractedAt: new Date().toISOString(),
    };
    await mkdir(dirname(opts.manifestPath), { recursive: true });
    await writeFile(opts.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    console.log(`[extract] 写入清单 → ${opts.manifestPath}`);
  }

  return 0;
}

/** `extract` 命令总入口。 */
export async function runExtract(args: string[]): Promise<number> {
  const sub = args[0] ?? 'help';
  const rest = args.slice(1);
  switch (sub) {
    case 'gt6':
      return runExtractGt6(rest);
    case 'help':
    case '--help':
    case '-h':
      printExtractUsage();
      return 0;
    default:
      console.error(`[extract] 未知子命令：${sub}`);
      printExtractUsage();
      return 2;
  }
}
