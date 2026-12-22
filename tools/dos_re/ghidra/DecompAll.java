// Decompile every function of the imported program into one text file (Ghidra headless post-script).
//
//   analyzeHeadless <projectDir> UW2 -import <copy of MAIN.EXE> -processor x86:LE:16:default \
//                  -scriptPath tools/dos_re/ghidra -postScript DecompAll.java <out.c>
//
// The output is post-processed by tools/dos_re/decomp.py (linear addresses -> MAIN.EXE file seg:off,
// DGROUP-relative data references -> DG[0x....]).
import ghidra.app.script.GhidraScript;
import ghidra.app.decompiler.DecompInterface;
import ghidra.app.decompiler.DecompileOptions;
import ghidra.app.decompiler.DecompileResults;
import ghidra.program.model.listing.Function;
import ghidra.program.model.listing.FunctionManager;
import ghidra.program.model.mem.MemoryBlock;
import java.io.BufferedWriter;
import java.io.FileWriter;
import java.io.PrintWriter;

public class DecompAll extends GhidraScript {
    @Override
    public void run() throws Exception {
        String outPath = getScriptArgs().length > 0 ? getScriptArgs()[0] : "/tmp/decomp.c";
        DecompInterface ifc = new DecompInterface();
        DecompileOptions opts = new DecompileOptions();
        ifc.setOptions(opts);
        ifc.openProgram(currentProgram);
        FunctionManager fm = currentProgram.getFunctionManager();
        PrintWriter pw = new PrintWriter(new BufferedWriter(new FileWriter(outPath)));
        pw.println("// image base " + currentProgram.getImageBase());
        for (MemoryBlock b : currentProgram.getMemory().getBlocks()) {
            pw.println("// block " + b.getName() + " " + b.getStart() + " .. " + b.getEnd() + (b.isExecute() ? " x" : "")
                    + (b.isInitialized() ? " data" : " uninit"));
        }
        int n = 0, failed = 0;
        for (Function f : fm.getFunctions(true)) {
            if (f.isThunk()) continue;
            pw.println("// ===== " + f.getEntryPoint() + " " + f.getName() + " (" + f.getBody().getNumAddresses() + " bytes)");
            DecompileResults res = ifc.decompileFunction(f, 120, monitor);
            if (res != null && res.decompileCompleted() && res.getDecompiledFunction() != null) {
                pw.println(res.getDecompiledFunction().getC());
            } else {
                failed++;
                pw.println("// decompile failed: " + (res != null ? res.getErrorMessage() : "null"));
            }
            n++;
        }
        pw.close();
        ifc.dispose();
        println("decompiled " + n + " functions (" + failed + " failed) to " + outPath);
    }
}
