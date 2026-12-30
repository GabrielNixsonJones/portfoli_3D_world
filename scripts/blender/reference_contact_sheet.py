from pathlib import Path
import cv2
from PIL import Image, ImageDraw

source = Path(r"C:\Users\Gabriel\Downloads\vidssave.com Kamisato Ayaka Attack Animation Showcase - Genshin Impact 1080P.mp4")
out = Path("output")
out.mkdir(exist_ok=True)

def metadata(path):
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise RuntimeError(f"Cannot open {path}")
    data = dict(width=int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)),
                height=int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)),
                fps=cap.get(cv2.CAP_PROP_FPS),
                frames=int(cap.get(cv2.CAP_PROP_FRAME_COUNT)))
    cap.release()
    return data

ref = metadata(source)
preview = metadata(out / "action_preview/preview.mp4")
cap = cv2.VideoCapture(str(source))
indices = [round(i*(ref["frames"]-1)/23) for i in range(24)]
tw, th = 360, 220
sheet = Image.new("RGB", (tw*4, th*6), "#181818")
draw = ImageDraw.Draw(sheet)
for k, frame in enumerate(indices):
    cap.set(cv2.CAP_PROP_POS_FRAMES, frame)
    ok, image = cap.read()
    if not ok:
        raise RuntimeError(f"Cannot decode frame {frame}")
    image = Image.fromarray(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    image.thumbnail((tw, th-22))
    x, y = (k%4)*tw, (k//4)*th
    sheet.paste(image, (x+(tw-image.width)//2, y+(th-22-image.height)//2))
    draw.text((x+8,y+th-19), f"Frame {frame} | {frame/ref['fps']:.2f}s", fill="white")
cap.release()
sheet.save(out / "reference_contact_sheet.png")
print("REFERENCE", ref)
print("PREVIEW", preview)
