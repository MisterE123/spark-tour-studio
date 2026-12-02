"""Build an animation and a neutral residual image from native replay PNGs."""

import argparse
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont


PANEL = (424, 444)
GAP = 12
BACKGROUND = "#14171b"
TEXT = "#f2f4f5"
MUTED = "#b9c4ce"


def font(size):
    path = Path("C:/Windows/Fonts/segoeui.ttf")
    return ImageFont.truetype(str(path), size) if path.exists() else ImageFont.load_default(size)


def frame_image(root, frame, value, eye):
    with Image.open(root / "native" / f"motion-f{frame}-{value}-eye{eye}.png") as image:
        image.load()
        if image.getchannel("A").getextrema() != (255, 255):
            raise ValueError("Expected an opaque native reference target")
        return image.convert("RGB")


def panel(image, size):
    image = image.copy()
    image.thumbnail(size, Image.Resampling.LANCZOS)
    return image


def frame_title(pose):
    return f"Frame {pose['frame']}  /  +{pose['timeMs'] / 1000:.2f} s"


def canvas(width, height):
    image = Image.new("RGB", (width, height), BACKGROUND)
    return image, ImageDraw.Draw(image)


def triptych(eyes, pose, values, eye, size):
    width, height = size
    image, draw = canvas(len(values) * (width + GAP) + GAP, height + 93)
    label = "Left" if eye == 0 else "Right"
    draw.text((GAP, 9), f"North Graveyard  ·  Recorded Quest poses  ·  {label} eye", font=font(23), fill=TEXT)
    draw.text((GAP, 39), frame_title(pose), font=font(17), fill=MUTED)
    for i, (value, pixels) in enumerate(zip(values, eyes)):
        x = GAP + i * (width + GAP)
        title = "Full detail" if value == "off" else f"{value}%  ·  Selection held at first pose"
        draw.text((x, 66), title, font=font(16), fill=TEXT)
        image.paste(panel(pixels, size), (x, 86))
    return image


def residual(reference, variant):
    rgb = ImageChops.difference(reference, variant)
    r, g, b = rgb.split()
    peak = ImageChops.lighter(ImageChops.lighter(r, g), b)
    return peak.point(lambda value: min(255, round(255 * value / 64))).convert("RGB")


def difference_sheet(rows, cutoffs, poses, index, eye, size):
    width, height = size
    row_height = height + 58
    image, draw = canvas((width + GAP) * len(poses) + GAP, 72 + row_height * len(cutoffs))
    label = "left" if eye == 0 else "right"
    draw.text((GAP, 9), f"Peak RGB difference  ·  {label} eye", font=font(22), fill=TEXT)
    draw.text((GAP, 38), "Black = identical   |   White = 64/255 or more   |   Common scale across all samples", font=font(15), fill=MUTED)
    for row, value in enumerate(cutoffs):
        y = 66 + row * row_height
        for col, pose in enumerate(poses):
            frame = pose["frame"]
            x = GAP + col * (width + GAP)
            draw.text((x, y), f"{value}%  /  {frame_title(pose)}", font=font(14), fill=TEXT)
            diff = residual(rows[(frame, "off")], rows[(frame, value)])
            image.paste(panel(diff, size), (x, y + 20))
            metrics = index[(frame, value)]["eyes"][eye]
            pct = 100 * metrics["over8Fraction"]
            draw.text((x, y + height + 24), f"{pct:.3f}% over 8/255  ·  Max {metrics['max']}/255", font=font(14), fill=MUTED)
    return image


def durations(poses):
    gaps = [round((b["timeMs"] - a["timeMs"]) / 10) * 10 for a, b in zip(poses, poses[1:])]
    return gaps + [gaps[-1]]


def shared_palette(frames):
    width, height = frames[0].size
    sample = Image.new("RGB", (width, height * len(frames)))
    for i, frame in enumerate(frames):
        sample.paste(frame, (0, i * height))
    palette = sample.quantize(colors=256)
    return [frame.quantize(palette=palette, dither=Image.Dither.NONE) for frame in frames]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    parser.add_argument("--eye", type=int, choices=[0, 1], default=0)
    args = parser.parse_args()
    report = json.loads((args.results / "replay.json").read_text(encoding="utf-8"))
    poses = report["motion"]["poses"]
    cutoffs = report["cutoffs"]
    values = ["off", *cutoffs]
    captures = {(row["pose"], row["value"]): row for row in report["captures"]}
    frames = {}
    for pose in poses:
        for value in values:
            key = (pose["frame"], value)
            if key not in captures:
                raise ValueError(f"Missing measured image {key}")
            frames[key] = frame_image(args.results, *key, args.eye)
    strips = [triptych([frames[pose["frame"], value] for value in values], pose, values, args.eye, PANEL) for pose in poses]
    tag = "left" if args.eye == 0 else "right"
    basis = f"north-motion-{tag}"
    milliseconds = durations(poses)
    strips[0].save(args.results / f"{basis}.webp", save_all=True, append_images=strips[1:],
                   lossless=True, duration=milliseconds, loop=0, method=4)
    gif = shared_palette(strips)
    gif[0].save(args.results / f"{basis}.gif", save_all=True, append_images=gif[1:],
                duration=milliseconds, loop=0, optimize=False, disposal=2)
    difference_sheet(frames, cutoffs, poses, captures, args.eye, (328, 344)).save(
        args.results / f"{basis}-differences.png"
    )
    for suffix in ("webp", "gif"):
        with Image.open(args.results / f"{basis}.{suffix}") as output:
            if output.n_frames != len(poses):
                raise ValueError(f"Animation lost a recorded sample in {suffix}")
    print(f"{len(poses)} recorded samples, holds {milliseconds} ms, {strips[0].size}, {basis}")


if __name__ == "__main__":
    main()
