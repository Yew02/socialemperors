import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.exporters.commonshape.Matrix;
import com.jpexs.decompiler.flash.tags.DefineSpriteTag;
import com.jpexs.decompiler.flash.tags.base.BoundedTag;
import com.jpexs.decompiler.flash.tags.base.CharacterTag;
import com.jpexs.decompiler.flash.tags.base.DrawableTag;
import com.jpexs.decompiler.flash.timeline.DepthState;
import com.jpexs.decompiler.flash.timeline.Frame;
import com.jpexs.decompiler.flash.timeline.Timeline;
import com.jpexs.decompiler.flash.types.ColorTransform;
import com.jpexs.decompiler.flash.types.RECT;
import com.jpexs.decompiler.flash.types.filters.FILTER;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import javax.imageio.ImageIO;

/**
 * Takes the animations of a unit apart: one picture for each part (wing, head, sword...) and for every frame the list of
 * parts with their position and color. Parts with filters (glow, blur) and masks are drawn in advance.
 *
 * usage: RigSwf <out dir> <max states> <scale> <file.swf>...
 * writes <out>/<name>/<image>.png and <out>/<name>/rig.txt:
 *   fps <n>
 *   image <id> <x> <y> <pixels per unit>          position of the picture relative to the origin of the part
 *   frame <state>                                 followed by its parts, from back to front
 *   part <image> <a> <b> <c> <d> <x> <y> <blend mode> <multiply r g b a> <add r g b a>
 */
public class RigSwf {
	static final int MAX = 1020;	// largest picture that fits on a texture page

	static class Color {
		double[] mul = {1, 1, 1, 1}, add = {0, 0, 0, 0};
		Color with(ColorTransform t) {
			if (t == null) return this;
			double[] m = {t.getRedMulti() / 256.0, t.getGreenMulti() / 256.0, t.getBlueMulti() / 256.0, t.getAlphaMulti() / 256.0};
			double[] a = {t.getRedAdd() / 255.0, t.getGreenAdd() / 255.0, t.getBlueAdd() / 255.0, t.getAlphaAdd() / 255.0};
			Color c = new Color();
			for (int i = 0; i < 4; i++) { c.mul[i] = mul[i] * m[i]; c.add[i] = mul[i] * a[i] + add[i]; }
			return c;
		}
	}

	/** Something that becomes one picture: a character on its own, or a layer with its filters. */
	static class Picture {
		int id;
		DepthState layer;	// character, frame and filters to draw
		int time;
		double scaleX = 1, scaleY = 1;	// filters do not grow with the part, so it has to be drawn at its size
		double largest = 0;	// biggest size it is shown at
		boolean baked;
		double x, y, zoom;
		boolean empty;
	}
	static class Part { Picture picture; Matrix matrix; Color color; int blend; }

	final SWF swf;
	final double scale;
	final Map<String, Picture> pictures = new LinkedHashMap<>();
	final Set<String> notes = new TreeSet<>();

	RigSwf(SWF swf, double scale) { this.swf = swf; this.scale = scale; }

	static double lengthOf(double a, double b) { return Math.sqrt(a * a + b * b); }

	Picture picture(String key, DepthState layer, int time) {
		return pictures.computeIfAbsent(key, k -> {
			Picture p = new Picture();
			p.id = pictures.size();
			p.layer = layer;
			p.time = time;
			return p;
		});
	}

	void add(List<Part> out, Picture picture, Matrix matrix, Color color, int blend) {
		if (color.mul[3] <= 0.004 && color.add[3] <= 0) return;
		Part part = new Part();
		part.picture = picture; part.matrix = matrix; part.color = color; part.blend = blend;
		picture.largest = Math.max(picture.largest, Math.max(lengthOf(matrix.scaleX, matrix.rotateSkew0), lengthOf(matrix.rotateSkew1, matrix.scaleY)));
		out.add(part);
	}

	void walk(Timeline tl, int frame, int time, Matrix parent, Color parentColor, int parentBlend, List<Part> out) {
		for (DepthState layer : tl.getFrame(frame).layers.values()) {
			CharacterTag character = layer.getCharacter();
			if (character == null || !layer.isVisible) continue;
			if (!(character instanceof DrawableTag)) { notes.add("skipped " + character.getClass().getSimpleName()); continue; }
			if (layer.clipDepth > -1) { notes.add("mask not applied"); continue; }
			Matrix matrix = parent.concatenate(new Matrix(layer.matrix));
			int blend = layer.blendMode > 1 && layer.blendMode != 2 ? layer.blendMode : parentBlend;
			if (blend > 1 && blend != 3 && blend != 4 && blend != 8) notes.add("blend mode " + blend + " drawn as normal");
			int t = time + layer.time, count = Math.max(1, ((DrawableTag) character).getNumFrames());
			int id = character.getCharacterId();

			boolean filtered = false;
			if (layer.filters != null) for (FILTER f : layer.filters) filtered |= f.enabled;
			if (filtered) {
				double sx = step(lengthOf(matrix.scaleX, matrix.rotateSkew0)), sy = step(lengthOf(matrix.rotateSkew1, matrix.scaleY));
				ColorTransform c = layer.colorTransForm;
				String color = c == null ? "" : c.getRedMulti() + "," + c.getGreenMulti() + "," + c.getBlueMulti() + "," + c.getAlphaMulti() + "," + c.getRedAdd() + "," + c.getGreenAdd() + "," + c.getBlueAdd() + "," + c.getAlphaAdd();
				StringBuilder filters = new StringBuilder();
				for (FILTER f : layer.filters) filters.append(describe(f));
				boolean still = count == 1 && isStill(character, new HashSet<>());
				Picture p = picture("f" + id + "/" + (still ? 0 : t) + "/" + layer.ratio + "/" + sx + "/" + sy + "/" + color + filters, layer, still ? 0 : t);
				p.baked = true; p.scaleX = sx; p.scaleY = sy;
				add(out, p, matrix.concatenate(Matrix.getScaleInstance(1 / sx, 1 / sy)), parentColor, blend);
			} else if (character instanceof DefineSpriteTag && masked(((DefineSpriteTag) character).getTimeline().getFrame(t % count))) {
				double sx = step(lengthOf(matrix.scaleX, matrix.rotateSkew0)), sy = step(lengthOf(matrix.rotateSkew1, matrix.scaleY));
				Picture p = picture("m" + id + "/" + t + "/" + sx + "/" + sy, plain(layer), t);
				p.baked = true; p.scaleX = sx; p.scaleY = sy;
				add(out, p, matrix.concatenate(Matrix.getScaleInstance(1 / sx, 1 / sy)), parentColor.with(layer.colorTransForm), blend);
			} else if (character instanceof DefineSpriteTag) {
				walk(((DefineSpriteTag) character).getTimeline(), t % count, t - t % count, matrix, parentColor.with(layer.colorTransForm), blend, out);
			} else {
				add(out, picture("s" + id + "/" + layer.ratio, layer, 0), matrix, parentColor.with(layer.colorTransForm), blend);
			}
		}
	}

	static boolean masked(Frame frame) {
		for (DepthState d : frame.layers.values()) if (d.clipDepth > -1) return true;
		return false;
	}

	/** The layer without its own color, that is applied when the picture is shown. */
	static DepthState plain(DepthState layer) {
		DepthState copy = new DepthState(layer, layer.frame, layer.placeFrame, false);
		copy.colorTransForm = null;
		return copy;
	}

	/** Rounds to steps of 5%, or a part that grows would need a new picture for every frame. */
	static double step(double v) { return Math.max(0.02, Math.exp(Math.round(Math.log(Math.max(v, 0.02)) / 0.05) * 0.05)); }

	static boolean isStill(CharacterTag c, Set<Integer> seen) {
		if (!(c instanceof DefineSpriteTag) || !seen.add(c.getCharacterId())) return true;
		Timeline t = ((DefineSpriteTag) c).getTimeline();
		if (t.getFrameCount() != 1) return false;
		for (DepthState d : t.getFrame(0).layers.values()) if (d.getCharacter() != null && !isStill(d.getCharacter(), seen)) return false;
		return true;
	}

	static String describe(FILTER f) {
		StringBuilder s = new StringBuilder(f.getClass().getSimpleName());
		for (java.lang.reflect.Field x : f.getClass().getFields()) {
			if (java.lang.reflect.Modifier.isStatic(x.getModifiers())) continue;
			try { s.append(' ').append(x.get(f)); } catch (IllegalAccessException e) { }
		}
		return s.toString();
	}

	/** Draws a picture, returns null if there is nothing to see. */
	BufferedImage draw(Picture p) {
		CharacterTag character = p.layer.getCharacter();
		RECT r = ((BoundedTag) character).getRectWithStrokes();
		double growX = 4, growY = 4;
		if (p.baked && p.layer.filters != null) for (FILTER f : p.layer.filters) { growX += Math.ceil(f.getDeltaX()); growY += Math.ceil(f.getDeltaY()); }
		p.zoom = p.baked ? scale : Math.max(0.02, p.largest * scale);
		double width = (r.Xmax - r.Xmin) / 20.0 * p.scaleX + growX * 2, height = (r.Ymax - r.Ymin) / 20.0 * p.scaleY + growY * 2;
		if (!p.baked) { growX = growY = 2 / p.zoom; width = (r.Xmax - r.Xmin) / 20.0 + growX * 2; height = (r.Ymax - r.Ymin) / 20.0 + growY * 2; }
		p.zoom = Math.min(p.zoom, MAX / Math.max(width, height));
		RECT rect = new RECT((int) Math.floor(r.Xmin * p.scaleX - growX * 20), (int) Math.ceil(r.Xmax * p.scaleX + growX * 20),
			(int) Math.floor(r.Ymin * p.scaleY - growY * 20), (int) Math.ceil(r.Ymax * p.scaleY + growY * 20));

		// a timeline with only this layer
		Timeline tl = new DefineSpriteTag(swf).getTimeline();
		Frame frame = new Frame(tl, tl.getFrameCount());
		DepthState layer = new DepthState(p.layer, frame, frame, false);
		layer.matrix = Matrix.getScaleInstance(p.scaleX, p.scaleY).toMATRIX();
		layer.time = 0;
		layer.blendMode = 0;
		if (!p.baked) { layer.filters = new ArrayList<>(); layer.colorTransForm = null; }
		frame.layers.put(1, layer);
		tl.addFrame(frame);
		BufferedImage img = SWF.frameToImageGet(tl, tl.getFrameCount() - 1, p.time, null, 0, rect, new Matrix(), new ColorTransform(), null, p.zoom, true, 1).getBufferedImage();

		int w = img.getWidth(), h = img.getHeight(), x0 = w, y0 = h, x1 = -1, y1 = -1;
		int[] px = img.getRGB(0, 0, w, h, null, 0, w);
		for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if ((px[y * w + x] >>> 24) > 1) {
			if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
		}
		if (x1 < 0) return null;
		// one clear pixel around it keeps the edge smooth when it is rotated
		x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(w - 1, x1 + 1); y1 = Math.min(h - 1, y1 + 1);
		p.x = rect.Xmin / 20.0 + x0 / p.zoom;
		p.y = rect.Ymin / 20.0 + y0 / p.zoom;
		return img.getSubimage(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
	}

	static void convert(Path dir, String name, String file, int maxStates, double scale) throws Exception {
		SWF swf;
		try (InputStream in = new BufferedInputStream(new FileInputStream(file))) { swf = new SWF(in, false); }
		Timeline tl = ((DefineSpriteTag) swf.getCharacterByClass(name)).getTimeline();
		RigSwf rig = new RigSwf(swf, scale);
		Files.createDirectories(dir);
		List<List<Part>> frames = new ArrayList<>();
		List<Integer> states = new ArrayList<>();
		for (int s = 0; s < Math.min(tl.getFrameCount(), maxStates); s++) {
			int length = RenderSwf.length(swf, tl.getFrame(s));
			for (int t = 0; t < length; t++) {
				List<Part> parts = new ArrayList<>();
				rig.walk(tl, s, t, new Matrix(), new Color(), 0, parts);
				frames.add(parts);
				states.add(s);
			}
		}
		try (PrintWriter out = new PrintWriter(new BufferedWriter(new FileWriter(dir.resolve("rig.txt").toFile())))) {
			out.println("fps " + swf.frameRate);
			for (Picture p : rig.pictures.values()) {
				BufferedImage img = rig.draw(p);
				if (img == null) { p.empty = true; continue; }
				ImageIO.write(img, "png", dir.resolve(p.id + ".png").toFile());
				out.println("image " + p.id + " " + p.x + " " + p.y + " " + p.zoom);
			}
			int parts = 0;
			for (int i = 0; i < frames.size(); i++) {
				out.println("frame " + states.get(i));
				for (Part p : frames.get(i)) {
					if (p.picture.empty) continue;
					parts++;
					Matrix m = p.matrix;
					out.printf(Locale.ROOT, "part %d %.6f %.6f %.6f %.6f %.3f %.3f %d", p.picture.id, m.scaleX, m.rotateSkew0, m.rotateSkew1, m.scaleY, m.translateX / 20, m.translateY / 20, p.blend);
					for (double v : p.color.mul) out.printf(Locale.ROOT, " %.4f", v);
					for (double v : p.color.add) out.printf(Locale.ROOT, " %.4f", v);
					out.println();
				}
			}
			long baked = rig.pictures.values().stream().filter(p -> p.baked).count();
			for (String note : rig.notes) System.out.println("NOTE " + name + ": " + note);
			System.out.printf("%s frames=%d parts/frame=%.1f pictures=%d baked=%d%n", name, frames.size(), (double) parts / frames.size(), rig.pictures.size(), baked);
		}
	}

	public static void main(String[] a) throws Exception {
		for (int i = 3; i < a.length; i++) {
			String name = Paths.get(a[i]).getFileName().toString().replaceFirst("\\.swf$", "");
			try { convert(Paths.get(a[0]).resolve(name), name, a[i], Integer.parseInt(a[1]), Double.parseDouble(a[2])); }
			catch (Throwable e) { System.out.println("ERROR " + name + " " + e); e.printStackTrace(); }
		}
		System.exit(0);
	}
}
