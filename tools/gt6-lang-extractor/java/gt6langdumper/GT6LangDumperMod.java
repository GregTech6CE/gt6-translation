package gt6langdumper;

import cpw.mods.fml.common.FMLCommonHandler;
import cpw.mods.fml.common.Mod;
import cpw.mods.fml.common.event.FMLConstructionEvent;
import cpw.mods.fml.common.event.FMLLoadCompleteEvent;
import gregapi.data.MT;
import gregapi.data.TD;
import gregapi.lang.LanguageHandler;
import gregapi.oredict.OreDictMaterial;
import gregapi.oredict.OreDictPrefix;
import java.io.File;
import net.minecraftforge.common.config.Configuration;

@Mod(
        modid = "gt6langdumper",
        name = "GT6 Headless Lang Dumper",
        version = "1.0.0",
        acceptableRemoteVersions = "*",
        dependencies = "required-after:gregapi_post;after:gregtech")
public class GT6LangDumperMod {

    private File outFile;

    @Mod.EventHandler
    public void onConstruct(FMLConstructionEvent event) {
        String outPath = System.getProperty("gt6.lang.out", "GregTech.lang");
        this.outFile = new File(outPath);
        if (this.outFile.exists() && !this.outFile.delete()) {
            throw new IllegalStateException("Cannot delete existing output file: " + this.outFile);
        }
        // Pre-bind sLangFile on dedicated server so all LH.add(...) and LanguageHandler.langfile(...)
        // calls (including written.book.*) record directly with exact client Configuration semantics.
        LanguageHandler.sLangFile = new Configuration(this.outFile);
        LanguageHandler.sUseFile = LanguageHandler.sLangFile
                .get("EnableLangFile", "UseThisFileAsLanguageFile", false)
                .getBoolean(false);
    }

    @Mod.EventHandler
    public void onLoadComplete(FMLLoadCompleteEvent event) {
        try {
            // 1. Mirror GT_API_Proxy_Client: gt.material.* and oredict.prefix.*
            int matCount = 0;
            for (OreDictMaterial mat : OreDictMaterial.MATERIAL_MAP.values()) {
                if (mat != null && mat.mNameInternal != null && mat.mNameLocal != null) {
                    LanguageHandler.add("gt.material." + mat.mNameInternal, mat.mNameLocal);
                    matCount++;
                }
            }

            boolean expandOres = !"false".equalsIgnoreCase(System.getProperty("gt6.lang.expandOres", "true"));
            int prefixCount = 0;
            int expandedOrePrefixes = 0;
            int expandedOreKeys = 0;
            for (OreDictPrefix prefix : OreDictPrefix.VALUES) {
                if (prefix == null || prefix.mNameInternal == null) continue;
                if (prefix.mNameLocal != null) {
                    LanguageHandler.add("oredict.prefix." + prefix.mNameInternal, prefix.mNameLocal);
                    prefixCount++;
                }

                // 2. Expand mod-gated GT6-native hosted ore block prefixes (BLOCK_BASED + STANDARD_ORE)
                //    whose PrefixBlock was skipped because optional host mods are not installed.
                //    Use size() < 50 instead of isEmpty() because GT_API_Post registers 1 compat target
                //    (e.g. Moonstone on OP.oreMoon) even when the full PrefixBlock is skipped.
                if (expandOres
                        && prefix.contains(TD.Prefix.BLOCK_BASED)
                        && prefix.contains(TD.Prefix.STANDARD_ORE)
                        && prefix.mRegisteredItems.size() < 50) {
                    expandedOrePrefixes++;
                    LanguageHandler.add(
                            "oredict." + prefix.dat(MT.Empty).toString(),
                            LanguageHandler.getLocalName(prefix, MT.Empty));
                    expandedOreKeys++;
                    for (OreDictMaterial mat : OreDictMaterial.MATERIAL_ARRAY) {
                        if (mat != null && prefix.isGeneratingItem(mat)) {
                            LanguageHandler.add(
                                    "oredict." + prefix.dat(mat).toString(),
                                    LanguageHandler.getLocalName(prefix, mat));
                            expandedOreKeys++;
                        }
                    }
                }
            }

            LanguageHandler.save();
            int total = LanguageHandler.sLangFile.getCategory("languagefile").size();

            System.out.println(
                    "[GT6LangDumper] SUCCESS total=" + total
                            + " materials=" + matCount
                            + " prefixes=" + prefixCount
                            + " expandedOrePrefixes=" + expandedOrePrefixes
                            + " expandedOreKeys=" + expandedOreKeys
                            + " file=" + this.outFile.getAbsolutePath());
            FMLCommonHandler.instance().exitJava(0, true);
        } catch (Throwable t) {
            System.err.println("[GT6LangDumper] FAILED:");
            t.printStackTrace(System.err);
            FMLCommonHandler.instance().exitJava(1, true);
        }
    }
}
