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
 * Animations that would look different or get larger that way consist of a single part: the whole picture.
 *
 * usage: RigSwf <out dir> <max states> <scale> <file.swf>...
 * writes <out>/<name>/<image>.png and <out>/<name>/rig.txt:
 *   fps <n>
 *   image <id> <x> <y> <pixels per unit> <baked>  position of the picture relative to the origin of the part
 *   frame <state>                                 followed by its parts, from back to front
 *   check <state> <percent>                       part of the unit that looks different when it is put together again
 *   part <image> <a> <b> <c> <d> <x> <y> <blend mode> <multiply r g b a> <add r g b a>
 */
public class RigSwf {
	static final int MAX = 1020;	// largest picture that fits on a texture page
	static final int DIRECTIONS = 5;	// states of an animation
	static final int WHOLE_STEP = 2;	// whole pictures are only made of every second frame
	static final double TOLERANCE = 3;	// percent that may look different before whole pictures are used
	static final long LARGE = 3_000_000;	// pixels (12 MB) an animation may always have in parts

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
		int width, height;
		BufferedImage image;	// only of whole frames
	}
	static class Part { Picture picture; Matrix matrix; Color color; int blend; }

	final SWF swf;
	final double scale;
	final Map<String, Picture> pictures = new LinkedHashMap<>();
	int extra;	// whole frames so far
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
			if (mode(blend) < 0) notes.add("blend mode " + blend + " drawn as normal");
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

	/** Number the client uses for a SWF blend mode, -1 if there is nothing like it. */
	static int mode(int blend) {
		switch (blend) {
			case 0: case 1: case 2: return 0;	// normal, layer
			case 8: return 1;	// add
			case 3: case 6: return 2;	// multiply, darken
			case 4: case 5: return 3;	// screen, lighten
			case 13: return 4;	// overlay
			case 14: return 5;	// hard light
			default: return -1;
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

	/** A whole frame as one picture, for animations that would not look right or need more memory in parts. */
	Picture whole(Timeline tl, int state, int time) {
		RECT r = tl.getDisplayRectWithFilters();
		Picture p = new Picture();
		p.zoom = scale;
		p.image = crop(p, SWF.frameToImageGet(tl, state, time, null, 0, r, new Matrix(), new ColorTransform(), null, scale, true, 1).getBufferedImage(), r);
		if (p.image == null) return null;
		p.width = p.image.getWidth(); p.height = p.image.getHeight();
		return p;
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

		return crop(p, img, rect);
	}

	/** Cuts off what is clear, returns null if there is nothing to see. */
	static BufferedImage crop(Picture p, BufferedImage img, RECT rect) {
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
		Timeline tl = RenderSwf.find(swf, name).getTimeline();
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
				p.width = img.getWidth(); p.height = img.getHeight();
				out.println("image " + p.id + " " + p.x + " " + p.y + " " + p.zoom + " " + (p.baked ? 1 : 0));
			}
			// first frame of every state
			TreeMap<Integer, Integer> starts = new TreeMap<>(), lengths = new TreeMap<>();
			for (int i = 0; i < frames.size(); i++) { starts.putIfAbsent(states.get(i), i); lengths.merge(states.get(i), 1, Integer::sum); }
			TreeMap<Integer, Double> checks = new TreeMap<>();
			Map<Integer, Long> wholeSize = new HashMap<>(), partSize = new HashMap<>();	// pixels of every animation
			for (int s : starts.keySet()) {
				int middle = lengths.get(s) / 2;
				checks.put(s, Check.compare(tl, s, middle, frames.get(starts.get(s) + middle), scale, dir));
				Picture p = rig.whole(tl, s, middle);
				if (p != null) wholeSize.merge(s / DIRECTIONS, (long) p.width * p.height * (lengths.get(s) / WHOLE_STEP + 1), Long::sum);
			}
			Map<Integer, Set<Picture>> used = new HashMap<>();
			for (int i = 0; i < frames.size(); i++) for (Part p : frames.get(i)) {
				if (!p.picture.empty && used.computeIfAbsent(states.get(i) / DIRECTIONS, k -> new HashSet<>()).add(p.picture)) partSize.merge(states.get(i) / DIRECTIONS, (long) p.picture.width * p.picture.height, Long::sum);
			}
			int whole = 0;
			for (int s : starts.keySet()) {
				long inParts = partSize.getOrDefault(s / DIRECTIONS, 0L);
				if (checks.get(s) <= TOLERANCE && (inParts < LARGE || inParts < wholeSize.getOrDefault(s / DIRECTIONS, 0L))) continue;
				whole++;
				checks.put(s, 0.0);
				List<Part> parts = null;
				for (int t = 0; t < lengths.get(s); t++) {
					if (t % WHOLE_STEP == 0) {
						parts = new ArrayList<>();
						Picture p = rig.whole(tl, s, t);
						if (p != null) {
							p.id = rig.pictures.size() + rig.extra++;
							ImageIO.write(p.image, "png", dir.resolve(p.id + ".png").toFile());
							p.image = null;
							out.println("image " + p.id + " " + p.x + " " + p.y + " " + p.zoom + " 1");
							rig.add(parts, p, new Matrix(), new Color(), 0);
						}
					}
					frames.set(starts.get(s) + t, parts);
				}
			}
			for (Map.Entry<Integer, Double> e : checks.entrySet()) out.println("check " + e.getKey() + " " + e.getValue());
			if (whole > 0) System.out.println("NOTE " + name + ": " + whole + " states are whole pictures");
			int parts = 0;
			for (int i = 0; i < frames.size(); i++) {
				out.println("frame " + states.get(i));
				for (Part p : frames.get(i)) {
					if (p.picture.empty) continue;
					parts++;
					Matrix m = p.matrix;
					out.printf(Locale.ROOT, "part %d %.6f %.6f %.6f %.6f %.3f %.3f %d", p.picture.id, m.scaleX, m.rotateSkew0, m.rotateSkew1, m.scaleY, m.translateX / 20, m.translateY / 20, Math.max(0, mode(p.blend)));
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
