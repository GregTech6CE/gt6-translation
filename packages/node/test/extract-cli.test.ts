import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  FORGE_1_7_10_SERVER_LIBS,
  assertExtractOutputWritable,
  inferGt6VersionFromJarName,
  mavenCoordinateToRelativePath,
  parseDumperSummary,
  parseExtractGt6Args,
  runExtract,
} from '../src/cli/extract';
import { repoRoot } from '../src/paths';

describe('extract gt6 cli', () => {
  it('解析必填 --jar 与可选参数，默认输出到 packages/node/dist', () => {
    const cwd = join(repoRoot, 'packages/node');
    const opts = parseExtractGt6Args(['--jar', 'gt6.jar', '--no-expand-ores', '--timeout', '90'], cwd);
    assert.equal(opts.jarPath, resolve(cwd, 'gt6.jar'));
    assert.equal(opts.outPath, resolve(repoRoot, 'packages/node/dist/gt6-extract/en/GregTech.lang'));
    assert.equal(opts.expandOres, false);
    assert.equal(opts.timeoutMs, 90_000);
  });

  it('缺少 --jar 或试图写入 packages/legacy 时抛错拦截', () => {
    assert.throws(() => parseExtractGt6Args([]), /--jar/);
    assert.throws(
      () => assertExtractOutputWritable(resolve(repoRoot, 'packages/legacy/workplace/en/GregTech.lang')),
      /packages\/legacy/,
    );
    assert.throws(
      () =>
        parseExtractGt6Args(
          ['--jar', 'gt6.jar', '--out', '../legacy/workplace/en/GregTech.lang'],
          join(repoRoot, 'packages/node'),
        ),
      /packages\/legacy/,
    );
  });

  it('从 JAR 文件名提取版本号并转换 Maven 坐标路径', () => {
    assert.equal(inferGt6VersionFromJarName('gregtech_1.7.10-6.17.07.jar'), '6.17.07');
    assert.equal(inferGt6VersionFromJarName('gregtech_1.7.10-6.17.06.jar'), '6.17.06');
    assert.equal(inferGt6VersionFromJarName('custom.jar'), 'unknown');
    assert.equal(
      mavenCoordinateToRelativePath('net.minecraftforge:forge:1.7.10-10.13.4.1614-1.7.10'),
      'net/minecraftforge/forge/1.7.10-10.13.4.1614-1.7.10/forge-1.7.10-10.13.4.1614-1.7.10.jar',
    );
    assert.equal(
      mavenCoordinateToRelativePath('com.example:lib:1.0:universal'),
      'com/example/lib/1.0/lib-1.0-universal.jar',
    );
  });

  it('服务端依赖清单包含 Guava 17 与 Forge 1.7.10 且排除客户端 LWJGL/音频库', () => {
    const coords = FORGE_1_7_10_SERVER_LIBS.map((s) => s.coordinate);
    assert.ok(coords.includes('com.google.guava:guava:17.0'));
    assert.ok(coords.includes('net.minecraftforge:forge:1.7.10-10.13.4.1614-1.7.10'));
    assert.equal(
      coords.some((c) => /lwjgl|paulscode|twitch|soundsystem/i.test(c)),
      false,
    );
  });

  it('准确解析无头服务端 stdout 中的 GT6LangDumper 汇总行', () => {
    const log = [
      '[04:44:50] [Server thread/INFO]: Starting minecraft server',
      '[04:44:50] [Server thread/INFO] [STDOUT]: [gt6langdumper.GT6LangDumperMod:onLoadComplete:86]: [GT6LangDumper] SUCCESS total=125079 materials=2215 prefixes=468 expandedOrePrefixes=36 expandedOreKeys=22536 file=C:\\tmp\\GregTech.lang',
    ].join('\n');
    const summary = parseDumperSummary(log);
    assert.deepEqual(summary, {
      total: 125079,
      materials: 2215,
      prefixes: 468,
      expandedOrePrefixes: 36,
      expandedOreKeys: 22536,
      file: 'C:\\tmp\\GregTech.lang',
    });
    assert.equal(parseDumperSummary('no summary here'), undefined);
  });

  it('runExtract --help 返回 0', async () => {
    assert.equal(await runExtract(['--help']), 0);
    assert.equal(await runExtract(['gt6', '--help']), 0);
  });
});
