// Create a function at every call target found by tools/dos_re/exe_map.py (Ghidra headless pre-script),
// so that code reached only through jump tables or data tables is decompiled as well.
//
//   -preScript MakeFunctions.java out/ghidra/starts.txt      (lines "seg:off" in Ghidra's address space)
import ghidra.app.cmd.disassemble.DisassembleCommand;
import ghidra.app.cmd.function.CreateFunctionCmd;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.listing.Function;
import java.io.BufferedReader;
import java.io.FileReader;

public class MakeFunctions extends GhidraScript {
    @Override
    public void run() throws Exception {
        // DS never leaves DGROUP in this large-model program (observed): resolve every DS-relative
        // reference into the loader's own block of that segment (Ghidra segment = 0x1000 + file seg 0x3815).
        ghidra.program.model.lang.Register ds = currentProgram.getProgramContext().getRegister("DS");
        ghidra.program.model.address.AddressSpace sp = currentProgram.getAddressFactory().getDefaultAddressSpace();
        currentProgram.getProgramContext().setValue(ds, sp.getMinAddress(), sp.getMaxAddress(),
            java.math.BigInteger.valueOf(0x4815));
        String path = getScriptArgs()[0];
        int made = 0, present = 0, failed = 0;
        BufferedReader r = new BufferedReader(new FileReader(path));
        String line;
        while ((line = r.readLine()) != null) {
            line = line.trim();
            if (line.isEmpty()) continue;
            Address a = toAddr(line);
            if (a == null) { failed++; continue; }
            Function f = getFunctionContaining(a);
            if (f != null && f.getEntryPoint().equals(a)) { present++; continue; }
            if (getInstructionAt(a) == null) {
                new DisassembleCommand(a, null, true).applyTo(currentProgram, monitor);
            }
            if (getInstructionAt(a) != null && new CreateFunctionCmd(a).applyTo(currentProgram, monitor)) made++;
            else failed++;
        }
        r.close();
        println("functions created: " + made + ", already present: " + present + ", failed: " + failed);
    }
}
