// Draws numbered marks into a copy of a picture, with what macOS brings. usage: osascript -l JavaScript mark.js <picture> <out.png> '[{"x":12.5,"y":40}]'
// x and y are per cent from the left and the top.
ObjC.import("AppKit");
function run([from, out, given]) {
  const rep = $.NSBitmapImageRep.imageRepWithContentsOfFile(from);
  if (rep.isNil()) throw new Error(`can't read ${from}`);
  const w = rep.pixelsWide, h = rep.pixelsHigh, r = Math.max(14, Math.min(w, h) / 28), rect = (x, y, a, b) => $.NSMakeRect(x, y, a, b);
  const copy = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, w, h, 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0);
  const context = $.NSGraphicsContext.graphicsContextWithBitmapImageRep(copy);
  $.NSGraphicsContext.setCurrentContext(context);
  rep.drawInRect(rect(0, 0, w, h));
  JSON.parse(given).forEach((spot, i) => {
    const x = (w * spot.x) / 100, y = h - (h * spot.y) / 100, ring = $.NSBezierPath.bezierPathWithOvalInRect(rect(x - r, y - r, 2 * r, 2 * r));
    // The ring goes around the spot, so what it means stays visible. Its number stands beside it, inside the picture.
    for (const [width, colour] of [[r / 3, $.NSColor.whiteColor], [r / 6, $.NSColor.redColor]]) { colour.setStroke; ring.lineWidth = width; ring.stroke; }
    const cx = x + 2.1 * r + r > w ? x - 2.1 * r : x + 2.1 * r, label = $(String(i + 1));
    $.NSColor.redColor.setFill; $.NSBezierPath.bezierPathWithOvalInRect(rect(cx - r, y - r, 2 * r, 2 * r)).fill;
    const look = $({}).mutableCopy; look.setObjectForKey($.NSFont.boldSystemFontOfSize(r * 1.2), $.NSFontAttributeName); look.setObjectForKey($.NSColor.whiteColor, $.NSForegroundColorAttributeName);
    const size = label.sizeWithAttributes(look);
    label.drawAtPointWithAttributes($.NSMakePoint(cx - size.width / 2, y - size.height / 2), look);
  });
  context.flushGraphics;
  if (!copy.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically(out, true)) throw new Error(`can't write ${out}`);
}
