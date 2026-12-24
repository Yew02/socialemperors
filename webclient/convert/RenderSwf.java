import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.configuration.Configuration;
import com.jpexs.decompiler.flash.exporters.commonshape.Matrix;
import com.jpexs.decompiler.flash.tags.DefineSpriteTag;
import com.jpexs.decompiler.flash.tags.base.CharacterTag;
import com.jpexs.decompiler.flash.timeline.DepthState;
import com.jpexs.decompiler.flash.timeline.Frame;
import com.jpexs.decompiler.flash.timeline.Timeline;
import com.jpexs.decompiler.flash.types.ColorTransform;
import com.jpexs.decompiler.flash.types.RECT;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import javax.imageio.ImageIO;

/**
 * Renders the animations of building / unit SWFs to cropped PNG frames, using the JPEXS (FFDec) library.
 *
 * Every SWF holds one sprite with the same name as the file. Each frame of it is one state:
 *   units:     animation * 5 + direction (0 = up ... 4 = down), animations: idle, walk, attack, die...
 *   buildings: orientation
 * and the state itself is a nested sprite. For units it is a loop. For buildings its frames are variants (seasons of a
 * tree, workers on a farm): the game stops it at the first one, and only what is inside of that keeps moving.
 *
 * usage: RenderSwf <out dir> <max states> <keep 1 of n frames> <scale> <unit|building> <file.swf>...
 * writes <out>/<name>/<state>_<n>.png and <out>/<name>/frames.txt (state n x y w h, relative to the origin)
 */
public class RenderSwf {
	/** Length of the animation of a state: the longest sprite directly inside it. */
	static int length(SWF swf, Frame frame) {
		int n = 1;
		for (DepthState ds : frame.layers.values()) {
			CharacterTag c = ds.getCharacter();
			if (c instanceof DefineSpriteTag) {
				Timeline t = ((DefineSpriteTag) c).getTimeline();
				int len = t.getFrameCount();
				// a wrapper with a single frame: use what is inside
				if (len == 1 && t.getFrame(0) != null) len = length(swf, t.getFrame(0));
				n = Math.max(n, len);
			}
		}
		return n;
	}

	public static void main(String[] a) throws Exception {
		Path out = Paths.get(a[0]);
		int maxStates = Integer.parseInt(a[1]), step = Integer.parseInt(a[2]);
		double scale = Double.parseDouble(a[3]);
		for (int i = 5; i < a.length; i++) {
			String name = Paths.get(a[i]).getFileName().toString().replaceFirst("\\.swf$", "");
			try { render(out.resolve(name), name, a[i], maxStates, step, scale, a[4].equals("building")); }
			catch (Throwable e) { System.out.println("ERROR " + name + " " + e); e.printStackTrace(); }
		}
		System.exit(0);
	}

	static void render(Path dir, String name, String file, int maxStates, int step, double scale, boolean building) throws Exception {
		long t0 = System.currentTimeMillis();
		SWF swf;
		try (InputStream in = new BufferedInputStream(new FileInputStream(file))) { swf = new SWF(in, false); }
		CharacterTag main = swf.getCharacterByClass(name);
		if (!(main instanceof DefineSpriteTag)) throw new IOException("no sprite with class " + name);
		Timeline tl = ((DefineSpriteTag) main).getTimeline();
		RECT r = tl.getDisplayRectWithFilters();
		Files.createDirectories(dir);
		int total = 0;
		try (PrintWriter meta = new PrintWriter(dir.resolve("frames.txt").toFile())) {
			meta.println("fps " + swf.frameRate + " step " + step);
			int states = Math.min(tl.getFrameCount(), maxStates);
			for (int s = 0; s < states; s++) {
				Timeline drawn = tl;
				Matrix matrix = new Matrix();
				int number = s, len = length(swf, tl.getFrame(s));
				if (building) {
					Collection<DepthState> layers = tl.getFrame(s).layers.values();
					DepthState first = layers.isEmpty() ? null : layers.iterator().next();
					if (layers.size() == 1 && first.getCharacter() instanceof DefineSpriteTag) {
						drawn = ((DefineSpriteTag) first.getCharacter()).getTimeline();
						matrix = new Matrix(first.matrix);
						number = 0;
						len = length(swf, drawn.getFrame(0));
					} else {
						len = 1;
						if (layers.size() > 1) System.out.println("NOTE " + name + " state " + s + " has " + layers.size() + " layers, not animated");
					}
				}
				for (int t = 0, n = 0; t < len; t += step, n++) {
					BufferedImage img = SWF.frameToImageGet(drawn, number, t, null, 0, r, matrix, new ColorTransform(),
						null, scale, true, 1).getBufferedImage();
					int w = img.getWidth(), h = img.getHeight(), x0 = w, y0 = h, x1 = -1, y1 = -1;
					int[] px = img.getRGB(0, 0, w, h, null, 0, w);
					for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if ((px[y * w + x] >>> 24) > 2) {
						if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
					}
					if (x1 < 0) { meta.println(s + " " + n + " 0 0 0 0"); continue; }
					ImageIO.write(img.getSubimage(x0, y0, x1 - x0 + 1, y1 - y0 + 1), "png", dir.resolve(s + "_" + n + ".png").toFile());
					meta.println(s + " " + n + " " + (x0 + (int) Math.floor(r.Xmin * scale / 20)) + " " + (y0 + (int) Math.floor(r.Ymin * scale / 20)) + " " + (x1 - x0 + 1) + " " + (y1 - y0 + 1));
					total++;
				}
			}
		}
		System.out.printf("%s states=%d/%d frames=%d rect=%dx%d %.1fs%n", name, Math.min(tl.getFrameCount(), maxStates),
			tl.getFrameCount(), total, r.getWidth() / 20, r.getHeight() / 20, (System.currentTimeMillis() - t0) / 1000.0);
	}
}
