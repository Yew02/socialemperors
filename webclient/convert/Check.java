import com.jpexs.decompiler.flash.SWF;
import com.jpexs.decompiler.flash.exporters.commonshape.Matrix;
import com.jpexs.decompiler.flash.timeline.Timeline;
import com.jpexs.decompiler.flash.types.ColorTransform;
import com.jpexs.decompiler.flash.types.RECT;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.nio.file.Path;
import java.util.*;
import javax.imageio.ImageIO;

/** Puts the parts of a unit together like the client does (see the shader in js/rig.js) and compares it with the whole picture. */
class Check {
	static final float[] GROUND = {0x7f / 255f, 0xae / 255f, 0x45 / 255f};
	static final int DIFFERENT = 40;	// of 255, after blurring: edges that are moved by less than a pixel do not count

	static double compare(Timeline tl, int state, int time, List<RigSwf.Part> parts, double scale, Path pictures) throws IOException {
		RECT r = tl.getDisplayRectWithFilters();
		BufferedImage img = SWF.frameToImageGet(tl, state, time, null, 0, r, new Matrix(), new ColorTransform(), null, scale, true, 1).getBufferedImage();
		int w = img.getWidth(), h = img.getHeight();
		int[] px = img.getRGB(0, 0, w, h, null, 0, w);
		float[][] whole = new float[3][w * h], rig = new float[3][w * h];
		for (int i = 0; i < px.length; i++) {
			float a = (px[i] >>> 24) / 255f;
			for (int c = 0; c < 3; c++) {
				whole[c][i] = (px[i] >> 16 - 8 * c & 255) / 255f * a + GROUND[c] * (1 - a);
				rig[c][i] = GROUND[c];
			}
		}
		for (RigSwf.Part p : parts) if (!p.picture.empty) draw(rig, w, h, p, r.Xmin / 20.0, r.Ymin / 20.0, scale, ImageIO.read(pictures.resolve(p.picture.id + ".png").toFile()));
		for (int c = 0; c < 3; c++) { whole[c] = blur(whole[c], w, h); rig[c] = blur(rig[c], w, h); }
		int covered = 0, different = 0;
		for (int i = 0; i < px.length; i++) {
			double seen = 0, d = 0;
			for (int c = 0; c < 3; c++) {
				seen = Math.max(seen, Math.max(Math.abs(whole[c][i] - GROUND[c]), Math.abs(rig[c][i] - GROUND[c])));
				d = Math.max(d, Math.abs(whole[c][i] - rig[c][i]));
			}
			if (seen > 0.02) covered++;
			if (d > DIFFERENT / 255.0) different++;
		}
		return covered == 0 ? 0 : Math.round(10000.0 * different / covered) / 100.0;
	}

	static void draw(float[][] out, int w, int h, RigSwf.Part p, double left, double top, double scale, BufferedImage img) {
		int iw = img.getWidth(), ih = img.getHeight();
		int[] px = img.getRGB(0, 0, iw, ih, null, 0, iw);
		Matrix m = p.matrix;
		double zoom = p.picture.zoom;
		// picture pixel -> output pixel
		double a = m.scaleX / zoom * scale, b = m.rotateSkew0 / zoom * scale, c = m.rotateSkew1 / zoom * scale, d = m.scaleY / zoom * scale;
		double e = (m.scaleX * p.picture.x + m.rotateSkew1 * p.picture.y + m.translateX / 20 - left) * scale;
		double f = (m.rotateSkew0 * p.picture.x + m.scaleY * p.picture.y + m.translateY / 20 - top) * scale;
		double det = a * d - b * c;
		if (Math.abs(det) < 1e-9) return;
		double x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
		for (int i = 0; i < 4; i++) {
			double cx = (i & 1) * iw, cy = (i >> 1) * ih, x = a * cx + c * cy + e, y = b * cx + d * cy + f;
			x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
		}
		int mode = Math.max(0, RigSwf.mode(p.blend));
		float[] s = new float[4], rgb = new float[3];
		for (int y = Math.max(0, (int) y0); y < Math.min(h, y1 + 1); y++) for (int x = Math.max(0, (int) x0); x < Math.min(w, x1 + 1); x++) {
			double qx = x + 0.5 - e, qy = y + 0.5 - f;
			double u = (d * qx - c * qy) / det - 0.5, v = (a * qy - b * qx) / det - 0.5;
			if (u < -1 || v < -1 || u > iw || v > ih) continue;
			sample(px, iw, ih, u, v, s);
			if (s[3] <= 0) continue;
			float alpha = clamp(s[3] * p.color.mul[3] + p.color.add[3]);
			for (int k = 0; k < 3; k++) rgb[k] = clamp(s[k] / s[3] * p.color.mul[k] + p.color.add[k]);
			float light = 0.299f * rgb[0] + 0.587f * rgb[1] + 0.114f * rgb[2], cover = alpha;
			if (mode == 1) cover = 0;
			else if (mode == 2) { cover = alpha * (1 - light); Arrays.fill(rgb, 0); }
			else if (mode == 3) cover = alpha * light;
			else if (mode >= 4 && light < 0.5f) { cover = alpha * (1 - 2 * light) * (mode == 4 ? 0.67f : 1); Arrays.fill(rgb, 0); }
			else if (mode >= 4) {
				float strength = mode == 4 ? 0.33f : 1;
				for (int k = 0; k < 3; k++) rgb[k] = clamp(2 * rgb[k] - 1) * strength;
				cover = mode == 4 ? 0 : alpha * (2 * light - 1);
			}
			int i = y * w + x;
			for (int k = 0; k < 3; k++) out[k][i] = clamp(rgb[k] * alpha + out[k][i] * (1 - cover));
		}
	}

	/** Bilinear, with premultiplied colors like on the GPU. */
	static void sample(int[] px, int w, int h, double u, double v, float[] out) {
		Arrays.fill(out, 0);
		int x = (int) Math.floor(u), y = (int) Math.floor(v);
		for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
			if (x + i < 0 || y + j < 0 || x + i >= w || y + j >= h) continue;
			float part = (float) ((i == 0 ? 1 - (u - x) : u - x) * (j == 0 ? 1 - (v - y) : v - y));
			int p = px[(y + j) * w + x + i];
			float a = (p >>> 24) / 255f * part;
			out[0] += (p >> 16 & 255) / 255f * a; out[1] += (p >> 8 & 255) / 255f * a; out[2] += (p & 255) / 255f * a; out[3] += a;
		}
	}

	static float[] blur(float[] in, int w, int h) {
		float[] out = in.clone();
		for (int y = 1; y < h - 1; y++) for (int x = 1; x < w - 1; x++) {
			float sum = 0;
			for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) sum += in[(y + j) * w + x + i];
			out[y * w + x] = sum / 9;
		}
		return out;
	}

	static float clamp(double v) { return (float) Math.max(0, Math.min(1, v)); }
}
