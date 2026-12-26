# GT6 1.7.10 无头英文语料提取器

本目录存放用于从任意 GregTech 6（1.7.10）发行 JAR 无头导出纯净 `en/GregTech.lang` 的极简 Forge 1.7.10 辅助 Mod 源码（[GT6LangDumperMod.java](java/gt6langdumper/GT6LangDumperMod.java)）。

## 原理

1. 启动纯无头 Forge 1.7.10 服务端（`-Djava.awt.headless=true` + `nogui`，仅加载目标 GT6 JAR 与本导出小 Mod，不弹窗、不依赖显卡/OpenGL）。
2. 在 `FMLConstructionEvent` 预绑定 `LanguageHandler.sLangFile`，使启动期间所有 `LH.add(...)` 与 `LanguageHandler.langfile(...)`（含全部 `written.book.*` 书页）按与客户端完全一致的 Forge `Configuration` 语义写入。
3. 在 `FMLLoadCompleteEvent`（`required-after:gregapi_post;after:gregtech`）补齐 `gt.material.*`、`oredict.prefix.*`，并调用 GT6 自身的 `LanguageHandler.getLocalName(prefix, mat)` 展开所有被外部 Mod 门控的原生矿石母岩（`BLOCK_BASED + STANDARD_ORE`），随后写盘并立即以退出码 `0` 退出。

## 环境要求

- **Java 8 运行时**（供 Forge 1.7.10 服务端启动；支持通过 `--java8` 或环境变量 `JAVA8_HOME` 指定）
- **`javac` + `jar`**（任意支持 `--release 8` 的 JDK 9–25 或 JDK 8；支持通过 `--javac` 或 `JAVA_HOME` 指定）

所有运行时依赖（官方 `minecraft_server.1.7.10.jar`、Forge 1.7.10 服务端库、临时编译的 `gt6-lang-dumper.jar` 与临时服务端工作目录）均缓存于仓库忽略目录 `.cache/gt6-extractor/`，优先复用本地 `.minecraft/libraries/`，**不向 Git 提交任何二进制 JAR**。

## 使用方法

在仓库根目录或 `packages/node` 下执行：

```bash
# 输出到默认产物目录 packages/node/dist/gt6-extract/en/GregTech.lang
npm --prefix packages/node run extract:gt6 -- --jar <path/to/gregtech_1.7.10-6.17.07.jar>

# 指定输出路径并同步写出 manifest.json
npm --prefix packages/node run extract:gt6 -- \
  --jar <path/to/gregtech_1.7.10-6.17.07.jar> \
  --out packages/node/dist/gt6-1.7.10/en/GregTech.lang \
  --manifest packages/node/dist/gt6-1.7.10/manifest.json
```

常用可选参数：

- `--mc-dir <path>`：指定本地 `.minecraft` 目录以复用已下载的 Forge/Minecraft 依赖库；
- `--java8 <path>` / `--javac <path>`：显式指定 Java 8 可执行文件与 `javac` 路径；
- `--no-expand-ores`：跳过被外部 Mod 门控的原生矿石母岩展开，仅保留裸 GT6 本体注册项。
