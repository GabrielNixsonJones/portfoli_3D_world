from pathlib import Path
from PIL import Image, ImageDraw
import cv2

out = Path("output/action_preview")
files = sorted((out / "frames").glob("*.png"))
indices = [round(i*(len(files)-1)/11) for i in range(12)]
tile = 320
sheet = Image.new("RGB", (tile*4, (tile+28)*3), "#222222")
draw = ImageDraw.Draw(sheet)
for k, i in enumerate(indices):
    x, y = (k%4)*tile, (k//4)*(tile+28)
    sheet.paste(Image.open(files[i]).convert("RGB").resize((tile,tile)), (x,y))
    draw.text((x+8,y+tile+5), f"Frame {i} | {i/24:.2f}s", fill="white")
sheet.save(out / "contact_sheet.png")
first = cv2.imread(str(files[0]))
h,w = first.shape[:2]
writer = cv2.VideoWriter(str(out / "preview.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), 24, (w,h))
if not writer.isOpened():
    raise RuntimeError("Video encoder unavailable")
for f in files:
    writer.write(cv2.imread(str(f)))
writer.release()
