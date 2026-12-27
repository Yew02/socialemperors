import com.jpexs.decompiler.flash.*;
import com.jpexs.decompiler.flash.exporters.modes.*;
import com.jpexs.decompiler.flash.exporters.settings.*;
import java.io.*;
/** ExportScripts <swf> <folder>: the ActionScript source of all classes. */
public class ExportScripts {
	public static void main(String[] a) throws Exception {
		SWF swf = new SWF(new BufferedInputStream(new FileInputStream(a[0])), true);
		ScriptExportSettings s = new ScriptExportSettings(ScriptExportMode.AS, false, false, false, false);
		swf.exportActionScript(new AbortRetryIgnoreHandler() {
			public int handle(Throwable t) { System.err.println(t); return IGNORE; }
			public AbortRetryIgnoreHandler getNewInstance() { return this; }
		}, a[1], s, true, null);
	}
}
