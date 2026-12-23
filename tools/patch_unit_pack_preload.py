"""
Removes the useless unit preloading from the "open unit pack" window of the 1.4.07 client.

PopupOpenPack.preloadUnits() loads and decodes every unit of the pack at the same moment, but the result is thrown
away: loadUnit() loads and decodes each unit again when it is shown. A single dragon can take 50 - 270 MB once
decoded, so opening 8 packs froze the game for seconds. This replaces the function with an empty one.

usage: python tools/patch_unit_pack_preload.py assets/flash/SocialEmpires1.4.07sec_fixed.swf
"""
import sys
import zlib

# bytecode of PopupOpenPack.preloadUnits()
ORIGINAL = bytes.fromhex(
	"d03020100d0000c304c6c202a00802ae080393d08006d6208032d75d074a07008007d524006304d066dc16100d0000b1c30375a2c204c492036204d3826305104b0000096205620423100e00009204c203c5c203959404080290c78006d66062663cd266ff8c01465f018032d75dbf03d1d366ab0225d90225900324ff60026689032724002a2624024abf030b2932050411aeffff0805080447"
)
# getlocal0, pushscope, nop..., returnvoid (same size, so nothing else in the file has to move)
PATCHED = ORIGINAL[:2] + b"\x02" * (len(ORIGINAL) - 3) + b"\x47"

def patch(swf):
	if swf[:3] != b"CWS":
		raise ValueError("not a zlib compressed SWF")
	body = zlib.decompress(swf[8:])
	if body.count(PATCHED) == 1 and ORIGINAL not in body:
		return swf	# already patched
	if body.count(ORIGINAL) != 1:
		raise ValueError("function not found, is this the right client version?")
	return swf[:8] + zlib.compress(body.replace(ORIGINAL, PATCHED), 9)

if __name__ == "__main__":
	path = sys.argv[1]
	with open(path, "rb") as f:
		old = f.read()
	new = patch(old)
	if new == old:
		print("already patched")
	else:
		with open(path, "wb") as f:
			f.write(new)
		print("patched", path)
